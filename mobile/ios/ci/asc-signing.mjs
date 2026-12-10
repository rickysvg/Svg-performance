#!/usr/bin/env node
// App Store distribution signing for CI, without registered devices.
//
// Uses the App Store Connect API key to (create) an Apple Distribution
// certificate and an App Store provisioning profile for the app, and installs
// both on the runner. The certificate is created per run and revoked again by
// the "cleanup" command, so runs never pile up against Apple's certificate cap.
//
// Usage: node asc-signing.mjs create | cleanup
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, BUNDLE_ID, P12_PASSWORD,
//      RUNNER_TEMP, GITHUB_ENV, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT
// Nothing secret is printed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const need = (n) => {
  const v = process.env[n];
  if (!v) throw new Error(`${n} is not set`);
  return v;
};

function token() {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: need("ASC_KEY_ID"), typ: "JWT" });
  const body = b64({ iss: need("ASC_ISSUER_ID"), iat: now, exp: now + 900, aud: "appstoreconnect-v1" });
  const sig = crypto
    .sign("sha256", Buffer.from(`${head}.${body}`), {
      key: fs.readFileSync(need("ASC_KEY_PATH"), "utf8"),
      dsaEncoding: "ieee-p1363",
    })
    .toString("base64url");
  return `${head}.${body}.${sig}`;
}

async function api(p, method = "GET", body) {
  const res = await fetch("https://api.appstoreconnect.apple.com" + p, {
    method,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text.slice(0, 300) }; }
  if (!res.ok) {
    const errs = (json.errors || []).map((e) => `${e.code}: ${e.title} - ${e.detail}`).join("; ");
    throw new Error(`${method} ${p} -> HTTP ${res.status} ${errs || json.raw || ""}`);
  }
  return json;
}

const sh = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"] }).toString();
const exportEnv = (k, v) => fs.appendFileSync(need("GITHUB_ENV"), `${k}=${v}\n`);

async function create() {
  const tmp = need("RUNNER_TEMP");
  const bundleIdentifier = need("BUNDLE_ID");
  const run = `${process.env.GITHUB_RUN_ID || Date.now()}-${process.env.GITHUB_RUN_ATTEMPT || 1}`;

  const bundles = await api(`/v1/bundleIds?filter[identifier]=${encodeURIComponent(bundleIdentifier)}&limit=50`);
  const bundle = (bundles.data || []).find((b) => b.attributes.identifier === bundleIdentifier);
  if (!bundle) throw new Error(`Bundle ID ${bundleIdentifier} is not registered in the Apple developer account`);
  const caps = (await api(`/v1/bundleIds/${bundle.id}/bundleIdCapabilities`)).data.map((c) => c.attributes.capabilityType);
  console.log(`Bundle ID ${bundleIdentifier} found. Capabilities: ${caps.join(", ")}`);

  // Private key and CSR for a fresh Apple Distribution certificate.
  const keyPath = path.join(tmp, "dist.key");
  const csrPath = path.join(tmp, "dist.csr");
  sh("openssl", ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", csrPath, "-subj", "/CN=SVG Performance CI/O=SVG Performance/C=US"]);
  if (process.env.ASC_DRY_RUN) {
    console.log("Dry run: CSR created, stopping before any Apple-side change.");
    return;
  }

  let cert;
  try {
    cert = (await api("/v1/certificates", "POST", {
      data: { type: "certificates", attributes: { certificateType: "DISTRIBUTION", csrContent: fs.readFileSync(csrPath, "utf8") } },
    })).data;
  } catch (e) {
    const existing = (await api("/v1/certificates?limit=200")).data
      .filter((c) => /DISTRIBUTION/.test(c.attributes.certificateType))
      .map((c) => `${c.id} ${c.attributes.certificateType} expires ${c.attributes.expirationDate}`);
    console.log("Existing distribution certificates:", existing.length ? existing.join("; ") : "none");
    throw e;
  }
  exportEnv("SIGN_CERT_ID", cert.id);
  console.log(`Created Apple Distribution certificate ${cert.id} (revoked again in cleanup)`);

  const cerPath = path.join(tmp, "dist.cer");
  fs.writeFileSync(cerPath, Buffer.from(cert.attributes.certificateContent, "base64"));
  const pemPath = path.join(tmp, "dist.pem");
  sh("openssl", ["x509", "-inform", "DER", "-in", cerPath, "-out", pemPath]);
  const p12 = path.join(tmp, "dist.p12");
  const base = ["pkcs12", "-export", "-inkey", keyPath, "-in", pemPath, "-out", p12, "-passout", "env:P12_PASSWORD"];
  try {
    sh("openssl", [...base, "-certpbe", "PBE-SHA1-3DES", "-keypbe", "PBE-SHA1-3DES", "-macalg", "sha1"]);
  } catch {
    sh("openssl", base);
  }

  const profileName = `svgp-ci-${run}`;
  const profile = (await api("/v1/profiles", "POST", {
    data: {
      type: "profiles",
      attributes: { name: profileName, profileType: "IOS_APP_STORE" },
      relationships: {
        bundleId: { data: { type: "bundleIds", id: bundle.id } },
        certificates: { data: [{ type: "certificates", id: cert.id }] },
      },
    },
  })).data;
  exportEnv("SIGN_PROFILE_ID", profile.id);
  console.log(`Created App Store provisioning profile ${profile.id} named ${profileName}`);

  const content = Buffer.from(profile.attributes.profileContent, "base64");
  for (const dir of ["Library/MobileDevice/Provisioning Profiles", "Library/Developer/Xcode/UserData/Provisioning Profiles"]) {
    const d = path.join(os.homedir(), dir);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${profile.attributes.uuid}.mobileprovision`), content);
  }
  exportEnv("SIGN_PROFILE_NAME", profileName);
  exportEnv("SIGN_PROFILE_UUID", profile.attributes.uuid);
  console.log(`Installed profile ${profile.attributes.uuid}`);
}

async function cleanup() {
  const profileId = process.env.SIGN_PROFILE_ID;
  const certId = process.env.SIGN_CERT_ID;
  let failed = false;
  for (const [label, id, p] of [["profile", profileId, "/v1/profiles/"], ["certificate", certId, "/v1/certificates/"]]) {
    if (!id) continue;
    try {
      await api(p + id, "DELETE");
      console.log(`Removed ${label} ${id} from the Apple developer account`);
    } catch (e) {
      failed = true;
      console.log(`::warning::Could not remove ${label} ${id}: ${e.message}`);
    }
  }
  if (failed) process.exitCode = 0;
}

const cmd = process.argv[2];
try {
  if (cmd === "create") await create();
  else if (cmd === "cleanup") await cleanup();
  else throw new Error("usage: asc-signing.mjs create | cleanup");
} catch (e) {
  console.error(`::error::${e.message}`);
  process.exit(1);
}
