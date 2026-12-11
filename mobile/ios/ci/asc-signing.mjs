#!/usr/bin/env node
// App Store distribution signing for CI, without registered devices.
//
// IMPORTANT: never revoke the Apple Distribution certificate that signed a
// TestFlight build. iPhones check the signing certificate when the app opens,
// so revoking it makes every installed TestFlight build fail to launch (that is
// what happened to build 1.0 (104)). This script therefore never revokes a
// certificate and never deletes a provisioning profile.
//
// Signing identity, in order of preference:
//   1. IOS_DIST_P12_BASE64 + IOS_DIST_P12_PASSWORD (repo secrets): one long-lived
//      Apple Distribution certificate, reused by every run. Create it once with
//      "node asc-signing.mjs bootstrap <out-dir>" on a trusted machine and save
//      the two files it writes as those secrets.
//   2. Neither secret set: a new certificate is created for this run and left
//      active (Apple allows only a few distribution certificates per team, so
//      set up option 1 before running this often).
//
// The App Store profile is reused by name ("SVG Performance CI App Store") when
// it is active and contains the certificate; otherwise a new one is created.
//
// Usage: node asc-signing.mjs create | cleanup | bootstrap <out-dir>
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH, BUNDLE_ID, P12_PASSWORD,
//      RUNNER_TEMP, GITHUB_ENV, optional IOS_DIST_P12_BASE64, IOS_DIST_P12_PASSWORD
// Nothing secret is printed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const PROFILE_NAME = "SVG Performance CI App Store";

const need = (n) => {
  const v = process.env[n];
  if (!v) throw new Error(n + " is not set");
  return v;
};

function token() {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: need("ASC_KEY_ID"), typ: "JWT" });
  const body = b64({ iss: need("ASC_ISSUER_ID"), iat: now, exp: now + 900, aud: "appstoreconnect-v1" });
  const sig = crypto
    .sign("sha256", Buffer.from(head + "." + body), {
      key: fs.readFileSync(need("ASC_KEY_PATH"), "utf8"),
      dsaEncoding: "ieee-p1363",
    })
    .toString("base64url");
  return head + "." + body + "." + sig;
}

async function api(p, method = "GET", body) {
  const res = await fetch("https://api.appstoreconnect.apple.com" + p, {
    method,
    headers: { Authorization: "Bearer " + token(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text.slice(0, 300) }; }
  if (!res.ok) {
    const errs = (json.errors || []).map((e) => e.code + ": " + e.title + " - " + e.detail).join("; ");
    throw new Error(method + " " + p + " -> HTTP " + res.status + " " + (errs || json.raw || ""));
  }
  return json;
}

const sh = (cmd, args, env) =>
  execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: env ? { ...process.env, ...env } : process.env }).toString();
const exportEnv = (k, v) => fs.appendFileSync(need("GITHUB_ENV"), k + "=" + v + "\n");
const normSerial = (s) => String(s || "").replace(/^0+/, "").toUpperCase();

async function distributionCertificates() {
  return ((await api("/v1/certificates?limit=200")).data || []).filter((c) =>
    /DISTRIBUTION/.test(c.attributes.certificateType),
  );
}

// Creates a new Apple Distribution certificate. Writes <dir>/dist.key and <dir>/dist.pem.
async function newCertificate(dir) {
  const keyPath = path.join(dir, "dist.key");
  const csrPath = path.join(dir, "dist.csr");
  sh("openssl", ["req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", csrPath, "-subj", "/CN=SVG Performance CI/O=SVG Performance/C=US"]);
  fs.chmodSync(keyPath, 0o600);
  let cert;
  try {
    cert = (await api("/v1/certificates", "POST", {
      data: { type: "certificates", attributes: { certificateType: "DISTRIBUTION", csrContent: fs.readFileSync(csrPath, "utf8") } },
    })).data;
  } catch (e) {
    const existing = (await distributionCertificates()).map(
      (c) => c.id + " " + c.attributes.certificateType + " expires " + c.attributes.expirationDate,
    );
    console.log("Existing distribution certificates:", existing.length ? existing.join("; ") : "none");
    console.log("Do not revoke a certificate that signed a TestFlight build that testers still use.");
    throw e;
  }
  const cerPath = path.join(dir, "dist.cer");
  fs.writeFileSync(cerPath, Buffer.from(cert.attributes.certificateContent, "base64"));
  sh("openssl", ["x509", "-inform", "DER", "-in", cerPath, "-out", path.join(dir, "dist.pem")]);
  return cert;
}

function writeP12(dir, passwordEnv) {
  const p12 = path.join(dir, "dist.p12");
  const base = ["pkcs12", "-export", "-inkey", path.join(dir, "dist.key"), "-in", path.join(dir, "dist.pem"), "-out", p12, "-passout", "env:" + passwordEnv];
  try {
    sh("openssl", [...base, "-certpbe", "PBE-SHA1-3DES", "-keypbe", "PBE-SHA1-3DES", "-macalg", "sha1"]);
  } catch {
    sh("openssl", base);
  }
  fs.chmodSync(p12, 0o600);
  return p12;
}

// Finds the App Store Connect certificate that matches the stored p12.
async function certificateFromSecret(tmp) {
  const p12 = path.join(tmp, "dist.p12");
  fs.writeFileSync(p12, Buffer.from(need("IOS_DIST_P12_BASE64"), "base64"), { mode: 0o600 });
  const env = { SECRET_P12_PASSWORD: need("IOS_DIST_P12_PASSWORD") };
  let pem;
  try {
    pem = sh("openssl", ["pkcs12", "-in", p12, "-nokeys", "-clcerts", "-passin", "env:SECRET_P12_PASSWORD"], env);
  } catch {
    pem = sh("openssl", ["pkcs12", "-legacy", "-in", p12, "-nokeys", "-clcerts", "-passin", "env:SECRET_P12_PASSWORD"], env);
  }
  const pemPath = path.join(tmp, "dist.pem");
  fs.writeFileSync(pemPath, pem);
  const serial = normSerial(sh("openssl", ["x509", "-in", pemPath, "-noout", "-serial"]).trim().split("=")[1]);
  const cert = (await distributionCertificates()).find((c) => normSerial(c.attributes.serialNumber) === serial);
  if (!cert) {
    throw new Error("The certificate in IOS_DIST_P12_BASE64 is not an active Apple Distribution certificate in this team (expired or revoked). Create a new one with: node asc-signing.mjs bootstrap <out-dir>");
  }
  // The workflow imports dist.p12 with P12_PASSWORD, so re-export it under that password.
  const keyPath = path.join(tmp, "dist.key");
  let keyPem;
  try {
    keyPem = sh("openssl", ["pkcs12", "-in", p12, "-nocerts", "-nodes", "-passin", "env:SECRET_P12_PASSWORD"], env);
  } catch {
    keyPem = sh("openssl", ["pkcs12", "-legacy", "-in", p12, "-nocerts", "-nodes", "-passin", "env:SECRET_P12_PASSWORD"], env);
  }
  fs.writeFileSync(keyPath, keyPem, { mode: 0o600 });
  writeP12(tmp, "P12_PASSWORD");
  fs.rmSync(keyPath, { force: true });
  return cert;
}

async function appStoreProfile(bundle, cert) {
  const found = await api("/v1/profiles?filter[name]=" + encodeURIComponent(PROFILE_NAME) + "&include=certificates&limit=20");
  for (const p of found.data || []) {
    const certIds = (p.relationships?.certificates?.data || []).map((c) => c.id);
    if (p.attributes.profileState === "ACTIVE" && p.attributes.profileType === "IOS_APP_STORE" && certIds.includes(cert.id)) {
      console.log("Reusing App Store provisioning profile " + p.id);
      return p;
    }
  }
  // Same name but stale (old certificate, or invalid): a new one is created with a unique name.
  const name = (found.data || []).length ? PROFILE_NAME + " " + new Date().toISOString().slice(0, 10) + " " + cert.id : PROFILE_NAME;
  const profile = (await api("/v1/profiles", "POST", {
    data: {
      type: "profiles",
      attributes: { name, profileType: "IOS_APP_STORE" },
      relationships: {
        bundleId: { data: { type: "bundleIds", id: bundle.id } },
        certificates: { data: [{ type: "certificates", id: cert.id }] },
      },
    },
  })).data;
  console.log("Created App Store provisioning profile " + profile.id + " named " + name);
  return profile;
}

async function create() {
  const tmp = need("RUNNER_TEMP");
  const bundleIdentifier = need("BUNDLE_ID");

  const bundles = await api("/v1/bundleIds?filter[identifier]=" + encodeURIComponent(bundleIdentifier) + "&limit=50");
  const bundle = (bundles.data || []).find((b) => b.attributes.identifier === bundleIdentifier);
  if (!bundle) throw new Error("Bundle ID " + bundleIdentifier + " is not registered in the Apple developer account");
  const caps = (await api("/v1/bundleIds/" + bundle.id + "/bundleIdCapabilities")).data.map((c) => c.attributes.capabilityType);
  console.log("Bundle ID " + bundleIdentifier + " found. Capabilities: " + caps.join(", "));
  if (process.env.ASC_DRY_RUN) {
    console.log("Dry run: stopping before any Apple-side change.");
    return;
  }

  let cert;
  if (process.env.IOS_DIST_P12_BASE64) {
    cert = await certificateFromSecret(tmp);
    console.log("Using the stored Apple Distribution certificate " + cert.id + " (expires " + cert.attributes.expirationDate + ")");
  } else {
    console.log("::warning::IOS_DIST_P12_BASE64 is not set. Creating a new Apple Distribution certificate for this run. It stays active so this build keeps opening; save a long-lived one as a secret (see asc-signing.mjs bootstrap) before running again.");
    cert = await newCertificate(tmp);
    writeP12(tmp, "P12_PASSWORD");
    fs.rmSync(path.join(tmp, "dist.key"), { force: true });
    console.log("Created Apple Distribution certificate " + cert.id + " (kept active)");
  }
  exportEnv("SIGN_CERT_ID", cert.id);

  const profile = await appStoreProfile(bundle, cert);
  exportEnv("SIGN_PROFILE_ID", profile.id);
  const content = Buffer.from(profile.attributes.profileContent, "base64");
  for (const dir of ["Library/MobileDevice/Provisioning Profiles", "Library/Developer/Xcode/UserData/Provisioning Profiles"]) {
    const d = path.join(os.homedir(), dir);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, profile.attributes.uuid + ".mobileprovision"), content);
  }
  exportEnv("SIGN_PROFILE_NAME", profile.attributes.name);
  exportEnv("SIGN_PROFILE_UUID", profile.attributes.uuid);
  console.log("Installed profile " + profile.attributes.uuid);
}

// One-time setup on a trusted machine: creates a long-lived Apple Distribution
// certificate and writes dist.p12, dist.p12.base64 and dist.p12.password into
// <out-dir> (mode 600). Save dist.p12.base64 as IOS_DIST_P12_BASE64 and
// dist.p12.password as IOS_DIST_P12_PASSWORD. Prints no secret.
async function bootstrap(outDir) {
  if (!outDir) throw new Error("usage: asc-signing.mjs bootstrap <out-dir>");
  fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const cert = await newCertificate(outDir);
  const password = crypto.randomBytes(16).toString("hex");
  process.env.BOOTSTRAP_P12_PASSWORD = password;
  const p12 = writeP12(outDir, "BOOTSTRAP_P12_PASSWORD");
  fs.writeFileSync(path.join(outDir, "dist.p12.base64"), fs.readFileSync(p12).toString("base64"), { mode: 0o600 });
  fs.writeFileSync(path.join(outDir, "dist.p12.password"), password, { mode: 0o600 });
  fs.rmSync(path.join(outDir, "dist.csr"), { force: true });
  console.log("Created Apple Distribution certificate " + cert.id + " (expires " + cert.attributes.expirationDate + "). Files written to " + outDir + ".");
}

// Never revokes the certificate or deletes the profile: TestFlight builds signed
// with them must keep opening on testers' phones.
async function cleanup() {
  console.log("Leaving the Apple Distribution certificate and App Store profile active so installed TestFlight builds keep opening.");
}

const cmd = process.argv[2];
try {
  if (cmd === "create") await create();
  else if (cmd === "cleanup") await cleanup();
  else if (cmd === "bootstrap") await bootstrap(process.argv[3]);
  else throw new Error("usage: asc-signing.mjs create | cleanup | bootstrap <out-dir>");
} catch (e) {
  console.error("::error::" + e.message);
  process.exit(1);
}
