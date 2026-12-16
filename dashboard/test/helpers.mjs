// Gemeinsame Test-Fixtures: temporärer Vault (aus vault-seed), Config, Fake-Binaries.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const BIN = path.join(REPO, "dashboard", "test", "bin");
// Lokale Daten (Token-Protokoll, Suchindex, RA-Cache) der Tests nie im Repo ablegen
process.env.COCKPIT_DATA_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-data-"));

export function hasPython(mod = "openpyxl") {
  try { execFileSync("python3", ["-c", `import ${mod}`], { stdio: "ignore" }); return true; } catch { return false; }
}

export function note(fm, body = "") {
  const lines = Object.entries(fm).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
  return `---\n${lines.join("\n")}\n---\n${body}\n`;
}

/** Legt Vault + Config an. files: { "55-Incidents/x.md": "inhalt" } relativ zu Cockpit/ */
export function makeEnv({ files = {}, git = false, config = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-test-"));
  const vaultRoot = path.join(dir, "vault");
  const cockpitDir = path.join(vaultRoot, "Cockpit");
  fs.mkdirSync(cockpitDir, { recursive: true });
  fs.cpSync(path.join(REPO, "vault-seed", "Cockpit"), cockpitDir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const f = path.join(cockpitDir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
  }
  if (git) {
    const g = (...a) => execFileSync("git", ["-C", vaultRoot, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "ignore" });
    g("init", "-q"); g("add", "-A"); g("commit", "-qm", "init");
  }
  const cfg = {
    vaultRoot, cockpitFolder: "Cockpit", cockpitDir, obsidianVaultName: "Test", port: 0,
    runner: { cmd: path.join(BIN, "opencode"), args: ["run", "--agent", "{agent}", "{prompt}"], env: {}, readonlyConfig: "./opencode.readonly.json", timeoutMinutes: 1 },
    kql: { workspaceId: "11111111-2222-3333-4444-555555555555", defaultTimespan: "P7D", hunting: { enabled: false } },
    posture: { enabled: false },
    ...config,
  };
  const cfgFile = path.join(dir, "cockpit.config.json");
  const { cockpitDir: _omit, ...persist } = cfg;
  fs.writeFileSync(cfgFile, JSON.stringify(persist));
  return { dir, vaultRoot, cockpitDir, config: cfg, cfgFile, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
