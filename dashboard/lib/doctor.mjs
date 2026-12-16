// Umgebungsdiagnose: prüft alles, was das Cockpit braucht, und nennt je Problem die Abhilfe.
// Status je Prüfung: ok | warn | fail | skip. Nur lesende Aufrufe (az/aws/gh/git/python).
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { execFile } from "node:child_process";
import { ROOT } from "./config.mjs";

const PY = process.env.COCKPIT_PYTHON || "python3";

export function run(cmd, args, { timeout = 30_000, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, cwd, maxBuffer: 5_000_000, env: process.env }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        missing: err?.code === "ENOENT",
        timedOut: !!err?.killed,
        stdout: String(stdout || "").trim(),
        stderr: String(stderr || err?.message || "").trim(),
      });
    });
  });
}

const firstLine = (s) => String(s || "").split("\n").find((l) => l.trim()) || "";
const short = (s, n = 200) => { const t = firstLine(s); return t.length > n ? `${t.slice(0, n)} …` : t; };

/** Liegt der Git-Ordner eines Repos auf einem Windows-/OneDrive-Laufwerk? */
export function gitDirInfo(vaultRoot) {
  const dotgit = path.join(vaultRoot, ".git");
  if (!fs.existsSync(dotgit)) return { exists: false };
  const st = fs.statSync(dotgit);
  if (st.isDirectory()) return { exists: true, separate: false, gitDir: dotgit, onWindows: dotgit.startsWith("/mnt/") };
  const m = fs.readFileSync(dotgit, "utf8").match(/^gitdir:\s*(.+)$/m);
  const gitDir = m ? path.resolve(vaultRoot, m[1].trim()) : null;
  return { exists: true, separate: true, gitDir, onWindows: !!gitDir?.startsWith("/mnt/"), resolvable: !!gitDir && fs.existsSync(gitDir) };
}

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

/**
 * @param {object|null} config  geladene Konfiguration (null = konnte nicht geladen werden)
 * @param {{quick?: boolean, configError?: string}} opts  quick = keine Cloud-/Netz-Aufrufe
 */
export async function diagnose(config, { quick = false, configError = null } = {}) {
  const checks = [];
  const add = (group, name, status, detail = "", fix = "") => checks.push({ group, name, status, detail, fix });

  // --- Basis
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  add("Basis", "Node.js", nodeMajor >= 18 ? "ok" : "fail", `v${process.versions.node}`, nodeMajor >= 18 ? "" : "Node ≥ 18 installieren (z. B. über nvm)");
  if (!config) {
    add("Basis", "Konfiguration", "fail", configError || "cockpit.config.json fehlt", "./scripts/setup.sh ausführen");
    return finish(checks);
  }
  add("Basis", "Konfiguration", "ok", process.env.COCKPIT_CONFIG || path.join(ROOT, "cockpit.config.json"));
  const yaml = fs.existsSync(path.join(ROOT, "dashboard", "node_modules", "yaml"));
  add("Basis", "npm-Abhängigkeiten", yaml ? "ok" : "fail", yaml ? "yaml installiert" : "dashboard/node_modules/yaml fehlt", "cd dashboard && npm install");

  // --- Vault
  const vr = config.vaultRoot;
  if (!vr || /DEINNAME/.test(vr) || !fs.existsSync(vr)) {
    add("Vault", "Vault-Pfad", "fail", vr || "nicht gesetzt", "vaultRoot in cockpit.config.json auf den Obsidian-Vault unter /mnt/c/… setzen");
  } else {
    add("Vault", "Vault-Pfad", "ok", vr);
    if (!fs.existsSync(config.cockpitDir)) add("Vault", "Cockpit-Ordner", "fail", config.cockpitDir, "./scripts/setup.sh ausführen (kopiert vault-seed)");
    else {
      try {
        const probe = path.join(config.cockpitDir, `.doctor-${process.pid}`);
        fs.writeFileSync(probe, "x");
        fs.unlinkSync(probe);
        add("Vault", "Cockpit-Ordner beschreibbar", "ok", config.cockpitDir);
      } catch (e) { add("Vault", "Cockpit-Ordner beschreibbar", "fail", e.message, "Rechte/OneDrive-Status prüfen (Datei nur online? „Immer auf diesem Gerät behalten“)"); }
      const tpl = path.join(config.cockpitDir, "_Templates");
      add("Vault", "Vorlagen", fs.existsSync(tpl) ? "ok" : "warn", tpl, fs.existsSync(tpl) ? "" : "./scripts/setup.sh erneut ausführen");
    }
    if (vr.startsWith("/mnt/") && /onedrive/i.test(vr)) add("Vault", "OneDrive", "ok", "Vault liegt in OneDrive – Git-Ordner sollte außerhalb liegen (siehe Git)");

    // --- Git
    const gitV = await run("git", ["--version"]);
    if (gitV.missing) add("Git", "git", "fail", "nicht installiert", "sudo apt install git");
    else {
      add("Git", "git", "ok", gitV.stdout);
      const gi = gitDirInfo(vr);
      if (!gi.exists) add("Git", "Vault-Versionierung", "warn", "Vault ist kein Git-Repository – kein Diff/Rückgängig für Jobs", "./scripts/vault-git-init.sh");
      else if (gi.separate && !gi.resolvable) add("Git", "Vault-Versionierung", "fail", `.git verweist auf ${gi.gitDir || "?"}, der Ordner fehlt`, "./scripts/vault-git-init.sh (legt den Git-Ordner neu an oder repariert den Verweis)");
      else if (gi.onWindows) add("Git", "Git-Ordner-Ort", "warn", `${gi.gitDir} liegt im synchronisierten Windows-Laufwerk – OneDrive-Sync kann Git-Objekte beschädigen`, "./scripts/vault-git-init.sh (verschiebt .git nach ~/.cockpit/vault-git)");
      else {
        add("Git", "Git-Ordner-Ort", "ok", gi.separate ? `getrennt: ${gi.gitDir}` : gi.gitDir);
        const head = await run("git", ["-C", vr, "rev-parse", "--verify", "HEAD"]);
        add("Git", "Erster Commit", head.ok ? "ok" : "warn", head.ok ? head.stdout.slice(0, 8) : "noch kein Commit", head.ok ? "" : "./scripts/vault-git-init.sh legt einen Start-Commit an");
        const fsck = quick ? null : await run("git", ["-C", vr, "fsck", "--connectivity-only", "--no-progress"], { timeout: 60_000 });
        if (fsck) add("Git", "Repository intakt", fsck.ok ? "ok" : "fail", fsck.ok ? "git fsck ohne Fehler" : short(fsck.stderr || fsck.stdout), fsck.ok ? "" : "Sicherung von ~/.cockpit/vault-git anlegen und `git fsck --full` ansehen; Vault-Dateien selbst sind nicht betroffen");
      }
    }
  }

  // --- opencode
  const oc = config.runner?.cmd || "opencode";
  const ocV = await run(oc, ["--version"], { timeout: 20_000 });
  if (ocV.missing) add("opencode", "opencode", "fail", `${oc} nicht gefunden`, "opencode in der WSL installieren bzw. runner.cmd in cockpit.config.json anpassen");
  else add("opencode", "opencode", ocV.ok ? "ok" : "warn", ocV.ok ? firstLine(ocV.stdout) : short(ocV.stderr));
  if (!ocV.missing) {
    const help = await run(oc, ["run", "--help"], { timeout: 20_000 });
    const fmt = /--format\b/.test(`${help.stdout}\n${help.stderr}`);
    const forced = config.runner?.jsonEvents;
    add("opencode", "Token-Messung (run --format json)", forced === false ? "warn" : fmt || forced === true ? "ok" : "warn",
      forced === false ? "per runner.jsonEvents=false abgeschaltet" : fmt ? "unterstützt – Tokens und Session-ID je Job" : "nicht erkannt – keine Token-Zahlen, kein Fortsetzen",
      forced === false ? "runner.jsonEvents entfernen" : fmt ? "" : "opencode aktualisieren oder runner.jsonEvents=true setzen, falls die Hilfe den Schalter nur nicht anzeigt");
  }
  for (const f of ["opencode.json", "opencode.dashboard.json", "opencode.readonly.json"]) {
    const p = path.join(ROOT, f);
    let status = "ok", detail = f;
    if (!fs.existsSync(p)) { status = "fail"; detail = `${f} fehlt`; }
    else { try { JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { status = "fail"; detail = `${f}: ${e.message}`; } }
    add("opencode", `Konfiguration ${f}`, status, detail, status === "ok" ? "" : "./scripts/setup.sh (bei älterem opencode: --v1)");
  }
  const agents = fs.existsSync(path.join(ROOT, ".opencode", "agents")) ? fs.readdirSync(path.join(ROOT, ".opencode", "agents")).length : 0;
  const cmds = fs.existsSync(path.join(ROOT, ".opencode", "commands")) ? fs.readdirSync(path.join(ROOT, ".opencode", "commands")).length : 0;
  add("opencode", "Agents & Commands", agents && cmds ? "ok" : "fail", `${agents} Agents, ${cmds} Commands`);

  // --- Python / Excel
  const py = await run(PY, ["-c", "import sys,importlib.util as u;print(sys.version.split()[0]);print(*[m for m in ('openpyxl','pypdf') if not u.find_spec(m)])"]);
  if (py.missing) add("Python", "python3", "fail", "nicht gefunden", "sudo apt install python3 python3-pip");
  else {
    const [ver, missing = ""] = py.stdout.split("\n");
    add("Python", "python3", "ok", ver);
    add("Python", "openpyxl (Excel)", missing.includes("openpyxl") ? "fail" : "ok", missing.includes("openpyxl") ? "fehlt" : "vorhanden", "pip install --user openpyxl");
    add("Python", "pypdf (Quellen-Extraktion)", missing.includes("pypdf") ? "warn" : "ok", missing.includes("pypdf") ? "fehlt – PDF-Extraktion nur mit pdftotext" : "vorhanden", "pip install --user pypdf");
  }

  // --- Risikoregister
  const reg = config.riskRegister?.path || config.riskAssessment?.registerPath;
  if (!reg || /DEINNAME/.test(reg)) add("Register", "Risikoregister", "warn", "nicht konfiguriert", "riskRegister.path in cockpit.config.json setzen");
  else if (!fs.existsSync(reg)) add("Register", "Risikoregister", "fail", `${reg} nicht gefunden`, "Pfad prüfen; in OneDrive „Immer auf diesem Gerät behalten“ aktivieren");
  else {
    try { fs.closeSync(fs.openSync(reg, "r")); add("Register", "Risikoregister lesbar", "ok", reg); }
    catch (e) { add("Register", "Risikoregister lesbar", "fail", e.message); }
    const lock = path.join(path.dirname(reg), `~$${path.basename(reg)}`);
    if (fs.existsSync(lock)) add("Register", "Excel-Sperre", "warn", "Datei ist gerade in Excel geöffnet – Export ins Register wird abgelehnt");
    const map = path.join(ROOT, config.riskRegister?.mappingPath || "methodik/register-read.json");
    add("Register", "Spalten-Mapping", fs.existsSync(map) ? "ok" : "fail", map, fs.existsSync(map) ? "" : "methodik/register-read.example.json kopieren und an das Register anpassen");
  }

  // --- Quellen
  const qDir = path.join(ROOT, "methodik", "quellen");
  const quellen = fs.existsSync(qDir) ? fs.readdirSync(qDir).filter((f) => /\.(pdf|txt|md)$/i.test(f) && f !== "README.md") : [];
  add("Quellen", "Normen/Standards lokal", quellen.length ? "ok" : "warn", quellen.length ? quellen.join(", ") : "keine Dateien in methodik/quellen/", "ISO 27005 und Mindeststandard (PDF) nach methodik/quellen/ legen – werden nicht committet");
  const msIdx = path.join(qDir, "_text", "requirements.json");
  add("Quellen", "Mindeststandard-Index", fs.existsSync(msIdx) ? "ok" : "warn", fs.existsSync(msIdx) ? "gebaut" : "nicht gebaut", "node dashboard/cli.mjs ms-index");

  // --- Azure (nur lesend, ohne Graph-API)
  const azV = await run("az", ["version", "-o", "json"], { timeout: 30_000 });
  if (azV.missing) add("Azure", "az CLI", "fail", "nicht installiert", "Azure CLI in der WSL installieren");
  else {
    let ver = "";
    try { ver = JSON.parse(azV.stdout)["azure-cli"]; } catch { /* */ }
    add("Azure", "az CLI", "ok", ver ? `azure-cli ${ver}` : "vorhanden");
    let ext = {};
    try { ext = JSON.parse(azV.stdout).extensions || {}; } catch { /* */ }
    add("Azure", "Erweiterung resource-graph", ext["resource-graph"] ? "ok" : "warn", ext["resource-graph"] || "fehlt", "az extension add --name resource-graph");
    if (quick) add("Azure", "Anmeldung & Abfragen", "skip", "übersprungen (--quick)");
    else {
      const acc = await run("az", ["account", "show", "-o", "json"]);
      if (!acc.ok) add("Azure", "Anmeldung", "fail", short(acc.stderr), "az login (ggf. --use-device-code)");
      else {
        let a = {};
        try { a = JSON.parse(acc.stdout); } catch { /* */ }
        add("Azure", "Anmeldung", "ok", `${a.user?.name || "?"} · Standard-Subscription ${a.name || "?"}`);
        const g = await run("az", ["graph", "query", "-q", "resourcecontainers | where type =~ 'microsoft.resources/subscriptions' | summarize n = count()", "-o", "json"], { timeout: 60_000 });
        let n = null;
        try { n = JSON.parse(g.stdout).data?.[0]?.n; } catch { /* */ }
        add("Azure", "Resource Graph", g.ok ? "ok" : "fail", g.ok ? `${n ?? "?"} Subscriptions sichtbar` : short(g.stderr), g.ok ? "" : "Leserechte (Reader) auf Management-Group/Subscriptions prüfen");
        const ws = config.kql?.workspaceId;
        if (!ws || /^0{8}-/.test(ws)) add("Azure", "Sentinel-Workspace", "warn", "kql.workspaceId nicht gesetzt", "az monitor log-analytics workspace list --query \"[].{name:name,id:customerId}\" -o table");
        else {
          const k = await run("az", ["monitor", "log-analytics", "query", "-w", ws, "--analytics-query", "Usage | take 1", "-t", "P1D", "-o", "json"], { timeout: 90_000 });
          add("Azure", "KQL auf Sentinel-Workspace", k.ok ? "ok" : "fail", k.ok ? "Abfrage erfolgreich" : short(k.stderr), k.ok ? "" : "Rolle „Log Analytics Reader“ bzw. „Microsoft Sentinel Reader“ auf dem Workspace prüfen");
        }
      }
    }
  }

  // --- AWS (optional)
  const awsV = await run("aws", ["--version"]);
  if (awsV.missing) add("AWS", "aws CLI", "skip", "nicht installiert (optional – AWS läuft über Defender for Cloud)");
  else if (quick) add("AWS", "aws CLI", "ok", firstLine(awsV.stdout || awsV.stderr));
  else {
    const id = await run("aws", ["sts", "get-caller-identity", "--output", "json"]);
    add("AWS", "aws CLI", id.ok ? "ok" : "warn", id.ok ? `angemeldet (${JSON.parse(id.stdout).Arn?.split(":").pop() || "?"})` : short(id.stderr), id.ok ? "" : "aws sso login --profile <profil> – optional");
  }

  // --- GitHub
  const ghV = await run("gh", ["--version"]);
  if (ghV.missing) add("GitHub", "gh CLI", "warn", "nicht installiert – keine Repo-Status-Karte", "gh installieren und gh auth login");
  else if (quick) add("GitHub", "gh CLI", "ok", firstLine(ghV.stdout));
  else {
    const st = await run("gh", ["auth", "status"], { timeout: 30_000 });
    add("GitHub", "gh Anmeldung", st.ok ? "ok" : "warn", st.ok ? "angemeldet" : short(`${st.stderr}\n${st.stdout}`.split("\n").find((l) => /not logged|fail|invalid|expired|✗|X /i.test(l)) || "nicht angemeldet"), st.ok ? "" : "gh auth login (bei Enterprise mit SSO: Token für die Org autorisieren)");
  }

  // --- Lokale Daten (Token-Protokoll, Suchindex, RA-Cache)
  const dataDir = process.env.COCKPIT_DATA_DIR || path.join(ROOT, ".cockpit-data");
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.accessSync(dataDir, fs.constants.W_OK);
    const size = (f) => { try { return fs.statSync(path.join(dataDir, f)).size; } catch { return 0; } };
    const cache = fs.existsSync(path.join(dataDir, "ra-cache")) ? fs.readdirSync(path.join(dataDir, "ra-cache")).length : 0;
    add("Lokale Daten", "Datenordner", "ok", `${dataDir} · Suchindex ${Math.round(size("search-index.json") / 1024)} KB · Token-Protokoll ${Math.round(size("usage.jsonl") / 1024)} KB · RA-Cache ${cache} Ausschnitte`);
  } catch (e) { add("Lokale Daten", "Datenordner", "fail", `${dataDir}: ${e.message}`, "Schreibrechte im Repo-Ordner prüfen oder COCKPIT_DATA_DIR setzen"); }

  // --- Dashboard
  const port = config.port || 3000;
  const free = await portFree(port);
  add("Dashboard", `Port ${port}`, free ? "ok" : "warn", free ? "frei" : "belegt – läuft das Cockpit schon?", free ? "" : "anderen port in cockpit.config.json setzen oder laufende Instanz beenden");
  const tokenFile = process.env.COCKPIT_TOKEN_FILE || path.join(ROOT, ".cockpit-token");
  if (fs.existsSync(tokenFile)) {
    const mode = fs.statSync(tokenFile).mode & 0o777;
    add("Dashboard", "Zugriffstoken", mode & 0o077 ? "warn" : "ok", mode & 0o077 ? `Rechte ${mode.toString(8)} – für andere lesbar` : "Datei 0600", mode & 0o077 ? `chmod 600 ${tokenFile}` : "");
  }
  return finish(checks);
}

function finish(checks) {
  const count = (s) => checks.filter((c) => c.status === s).length;
  return { at: new Date().toISOString(), host: os.hostname(), ok: count("fail") === 0, summary: { ok: count("ok"), warn: count("warn"), fail: count("fail"), skip: count("skip") }, checks };
}

export function toText(r) {
  const icon = { ok: "✔", warn: "!", fail: "✘", skip: "–" };
  const out = [];
  let group = "";
  for (const c of r.checks) {
    if (c.group !== group) { group = c.group; out.push(`\n${group}`); }
    out.push(`  ${icon[c.status]} ${c.name}${c.detail ? `: ${c.detail}` : ""}`);
    if (c.fix && c.status !== "ok") out.push(`      → ${c.fix}`);
  }
  out.push(`\n${r.summary.ok} ok · ${r.summary.warn} Hinweise · ${r.summary.fail} Fehler${r.summary.skip ? ` · ${r.summary.skip} übersprungen` : ""}`);
  return out.join("\n").trimStart();
}
