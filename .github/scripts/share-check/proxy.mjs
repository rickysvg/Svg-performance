// CI only. Sits in front of the local website, signs requests in as the labeled test member,
// and adds a small probe to each page so the simulator app can report what the web view did.
import http from "node:http";
import fs from "node:fs";

const TOKEN = fs.readFileSync(process.env.TOKEN_FILE, "utf8").trim();
const LOG = process.env.PROBE_LOG;
const PROBE = fs.readFileSync(new URL("./probe.js", import.meta.url), "utf8");
const UP = { host: "localhost", port: 3000 };

http.createServer((req, res) => {
  if (req.url === "/__log" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      fs.appendFileSync(LOG, new Date().toISOString().slice(11, 19) + " " + body + "\n");
      res.writeHead(204).end();
    });
    return;
  }
  const headers = { ...req.headers, host: "localhost:3000", "accept-encoding": "identity" };
  headers.cookie = "svg_session=" + TOKEN;
  if (headers.origin) headers.origin = "http://localhost:3000";
  if (headers.referer) headers.referer = headers.referer.replace("localhost:3002", "localhost:3000");
  const up = http.request({ ...UP, path: req.url, method: req.method, headers }, (ur) => {
    const type = String(ur.headers["content-type"] || "");
    const out = { ...ur.headers };
    delete out["set-cookie"];
    if (type.startsWith("text/html")) {
      const chunks = [];
      ur.on("data", (c) => chunks.push(c));
      ur.on("end", () => {
        let html = Buffer.concat(chunks).toString("utf8");
        html = html.replace(/<head[^>]*>/, (m) => m + "<script>" + PROBE + "</script>");
        delete out["content-length"];
        res.writeHead(ur.statusCode || 200, out);
        res.end(html);
      });
    } else {
      res.writeHead(ur.statusCode || 200, out);
      ur.pipe(res);
    }
  });
  up.on("error", (e) => { res.writeHead(502).end(String(e)); });
  req.pipe(up);
}).listen(3002, () => console.log("proxy on 3002"));
