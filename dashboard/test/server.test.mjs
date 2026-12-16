import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";
import { makeEnv, REPO, BIN } from "./helpers.mjs";

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("Server: Token, Übersicht, Job mit ID/Git/Lint/Rückgängig, Nur-Lese-Frage", async (t) => {
  const port = await freePort();
  const env = makeEnv({ git: true, config: { port } });
  const tokenFile = path.join(env.dir, "token");
  fs.writeFileSync(tokenFile, "a".repeat(48));
  const srv = spawn(process.execPath, [path.join(REPO, "dashboard", "server.mjs")], {
    env: { ...process.env, COCKPIT_CONFIG: env.cfgFile, COCKPIT_TOKEN_FILE: tokenFile, COCKPIT_TEST_VAULT: env.vaultRoot, COCKPIT_OPEN: "0", PATH: `${BIN}:${process.env.PATH}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  srv.stdout.on("data", (d) => (log += d)); srv.stderr.on("data", (d) => (log += d));
  t.after(() => { srv.kill(); env.cleanup(); });
  for (let i = 0; i < 50 && !log.includes("läuft"); i++) await sleep(100);
  assert.match(log, /läuft/, log);

  const B = `http://127.0.0.1:${port}`;
  const H = { "X-Cockpit-Token": "a".repeat(48), "Content-Type": "application/json" };
  const get = (p) => fetch(B + p, { headers: H }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const post = (p, b) => fetch(B + p, { method: "POST", headers: H, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));

  assert.equal((await fetch(B + "/api/overview")).status, 401);
  // fetch erlaubt keinen eigenen Host-Header → DNS-Rebinding-Schutz mit http.request prüfen
  const rebinding = await new Promise((res) => http.get({ host: "127.0.0.1", port, path: "/api/overview", headers: { ...H, Host: `evil.example:${port}` } }, (r) => { r.resume(); res(r.statusCode); }));
  assert.equal(rebinding, 421);
  const ov = await get("/api/overview");
  assert.equal(ov.status, 200);
  assert.ok(Array.isArray(ov.body.now));

  const job = (await post("/api/jobs", { command: "risk-new", args: "Test" })).body;
  let j;
  for (let i = 0; i < 60; i++) { j = (await get(`/api/jobs/${job.id}`)).body; if (!["queued", "running"].includes(j.status)) break; await sleep(200); }
  assert.equal(j.status, "done", j.output);
  assert.match(j.reservedId, /^R-\d{4}-\d{3}$/);
  assert.notEqual(j.reservedId, `R-${new Date().getFullYear()}-001`, "Seed-Beispiel R-…-001 ist schon vergeben");
  assert.match(j.output, /config=.*opencode\.dashboard\.json|config=none/);
  assert.equal(j.files.length, 1, `${j.output}\n${j.gitNote}\n${fs.readdirSync(path.join(env.cockpitDir, "60-Risks"))}\n${env.vaultRoot} ${j.beforeSha} ${j.afterSha}`);
  assert.ok(j.lint.errors >= 1, "Fake-Agent schreibt likelihood: 9 → Schema-Fehler");
  const file = path.join(env.cockpitDir, "60-Risks", `${j.reservedId}-test.md`);
  assert.ok(fs.existsSync(file));
  const diff = (await get(`/api/jobs/${job.id}/diff`)).body;
  assert.match(diff.patch, /likelihood: 9/);
  const rev = await post(`/api/jobs/${job.id}/revert`, {});
  assert.equal(rev.status, 200);
  assert.ok(!fs.existsSync(file), "Rückgängig entfernt die Datei");
  assert.match(fs.readFileSync(path.join(env.cockpitDir, j.logPath), "utf8"), /Rückgängig gemacht/);

  const ask = (await post("/api/ask", { question: "Was ist offen?" })).body;
  for (let i = 0; i < 60; i++) { j = (await get(`/api/jobs/${ask.id}`)).body; if (!["queued", "running"].includes(j.status)) break; await sleep(200); }
  assert.equal(j.readonly, true);
  assert.match(j.output, /config=.*opencode\.readonly\.json/);
  assert.equal(j.beforeSha, null, "keine Git-Snapshots bei Nur-Lese-Jobs");
  assert.equal((await post("/api/ask", { question: "x", context: "../../etc/passwd.md" })).status, 400);
  assert.equal((await post("/api/jobs", { command: "../x" })).status, 400);
});
