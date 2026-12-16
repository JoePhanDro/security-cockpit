import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { makeEnv, BIN, REPO } from "./helpers.mjs";
import { diagnose, gitDirInfo, toText } from "../lib/doctor.mjs";

const SCRIPT = path.join(REPO, "scripts", "vault-git-init.sh");
const gitIn = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();

test("Diagnose ohne Konfiguration: Fehler mit Abhilfe, kein Absturz", async () => {
  const r = await diagnose(null, { configError: "cockpit.config.json fehlt" });
  assert.equal(r.ok, false);
  assert.match(toText(r), /✘ Konfiguration: cockpit\.config\.json fehlt\n\s+→ \.\/scripts\/setup\.sh/);
});

test("Diagnose mit Test-Vault: Vault, Git, opencode, Register, az (Fake)", async (t) => {
  const env = makeEnv({ git: true, config: { riskRegister: { path: "/gibt/es/nicht.xlsx" } } });
  t.after(env.cleanup);
  const oldPath = process.env.PATH;
  process.env.PATH = `${BIN}:${oldPath}`;
  t.after(() => { process.env.PATH = oldPath; });
  const r = await diagnose(env.config, { quick: false });
  const get = (n) => r.checks.find((c) => c.name === n);
  assert.equal(get("Vault-Pfad").status, "ok");
  assert.equal(get("Cockpit-Ordner beschreibbar").status, "ok");
  assert.equal(get("Git-Ordner-Ort").status, "ok", "temporärer Vault liegt nicht unter /mnt/");
  assert.equal(get("Repository intakt").status, "ok");
  assert.equal(get("opencode").status, "ok");
  assert.equal(get("Risikoregister").status, "fail");
  assert.equal(get("Anmeldung").status, "ok", "Fake-az liefert JSON");
  assert.ok(fs.readdirSync(env.cockpitDir).every((f) => !f.startsWith(".doctor-")), "Schreibprobe aufgeräumt");
});

test("gitDirInfo: Verweis-Datei, fehlendes Ziel, Verzeichnis", (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  assert.equal(gitDirInfo(env.vaultRoot).exists, false);
  fs.writeFileSync(path.join(env.vaultRoot, ".git"), "gitdir: /nirgendwo/vault-git\n");
  const i = gitDirInfo(env.vaultRoot);
  assert.ok(i.separate && !i.resolvable && !i.onWindows);
  fs.writeFileSync(path.join(env.vaultRoot, ".git"), "gitdir: /mnt/c/x\n");
  assert.ok(gitDirInfo(env.vaultRoot).onWindows);
});

function script(env, gitDir, ...args) {
  return spawnSync("bash", [SCRIPT, "-y", ...args], { encoding: "utf8", env: { ...process.env, COCKPIT_CONFIG: env.cfgFile, COCKPIT_VAULT_GITDIR: gitDir } });
}

test("vault-git-init: neu anlegen, erneut ausführen, Verweis ins Leere", (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  const gd = path.join(env.dir, "home", "vault-git");
  let r = script(env, gd);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(fs.readFileSync(path.join(env.vaultRoot, ".git"), "utf8"), new RegExp(`^gitdir: ${gd}`));
  assert.ok(fs.existsSync(path.join(gd, "HEAD")));
  assert.match(gitIn(env.vaultRoot, "log", "--format=%s"), /Start der Versionierung/);
  assert.match(gitIn(env.vaultRoot, "ls-files"), /^Cockpit\//m);
  assert.ok(fs.existsSync(path.join(env.vaultRoot, ".gitignore")));
  r = script(env, gd);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Bereits eingerichtet/);
  // anderer Rechner: Ziel fehlt
  fs.writeFileSync(path.join(env.vaultRoot, ".git"), "gitdir: /nirgendwo/vault-git\n");
  r = script(env, path.join(env.dir, "home", "neu"));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /--neu/);
  r = script(env, path.join(env.dir, "home", "neu"), "--neu");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(env.dir, "home", "neu", "HEAD")));
});

test("vault-git-init: bestehendes .git-Verzeichnis umziehen, Historie bleibt", (t) => {
  const env = makeEnv({ git: true });
  t.after(env.cleanup);
  const head = gitIn(env.vaultRoot, "rev-parse", "HEAD");
  const gd = path.join(env.dir, "home", "vault-git");
  const r = script(env, gd);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(fs.statSync(path.join(env.vaultRoot, ".git")).isFile());
  assert.equal(gitIn(env.vaultRoot, "rev-parse", "HEAD"), head);
  assert.ok(fs.readdirSync(env.vaultRoot).some((f) => f.startsWith(".git-alt-")), "Original nur umbenannt");
  assert.equal(gitIn(env.vaultRoot, "status", "--porcelain", "--", "Cockpit"), "", "Arbeitsbaum unverändert sauber");
  // Cockpit-Snapshots funktionieren über die Verweis-Datei
  fs.writeFileSync(path.join(env.cockpitDir, "00-Inbox", "neu.md"), "x");
  gitIn(env.vaultRoot, "-c", "user.name=t", "-c", "user.email=t@t", "add", "-A", "Cockpit");
  gitIn(env.vaultRoot, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x");
  assert.equal(gitIn(gd, "--git-dir=" + gd, "log", "--format=%s", "-1"), "x");
});
