// Retro-Kennzahlen deterministisch: Job-Logs (_Logs/jobs) + Vault-Git-Historie → Nutzung, Erfolgs-/Rückgängig-Quote, Nacharbeit.
import fs from "node:fs";
import path from "node:path";
import { VaultGit } from "./git.mjs";
import { readLedger, summarizeLedger, fmtTokens } from "./usage.mjs";

const DAY = 86_400_000;

function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = {};
  if (!m) return fm;
  for (const line of m[1].split(/\r?\n/)) {
    const k = line.match(/^([a-z_]+):\s*(.*)$/);
    if (!k) continue;
    let v = k[2].trim();
    if (/^".*"$/.test(v)) { try { v = JSON.parse(v); } catch { /* roh lassen */ } }
    fm[k[1]] = v;
  }
  return fm;
}

export function parseJobLog(text, file = "") {
  const fm = frontmatter(text);
  const num = (re) => { const m = text.match(re); return m && m[1] !== "?" ? Number(m[1]) : null; };
  const started = Date.parse(fm.started);
  const ended = Date.parse(fm.ended);
  const args = fm.args ?? (text.match(/^# \/\S+[ \t]*(.*)$/m)?.[1] || "");
  return {
    file,
    command: fm.command || "?",
    status: fm.status || "?",
    exit: fm.exit === "" || fm.exit == null ? null : Number(fm.exit),
    started: Number.isFinite(started) ? started : null,
    durationSec: Number.isFinite(started) && Number.isFinite(ended) ? Math.round((ended - started) / 1000) : null,
    args: String(args).trim(),
    reverted: /^## Rückgängig gemacht/m.test(text),
    openDecisions: /^#+\s*Offene Entscheidungen/m.test(text) && !/^#+\s*Offene Entscheidungen\s*\n+\s*(-\s*)?(keine|–|-)\s*$/im.test(text),
    files: num(/^- dateien: (\d+|\?)/m),
    lintErrors: num(/^- lint_errors: (\d+|\?)/m),
    lintWarnings: num(/^- lint_warnings: (\d+|\?)/m),
  };
}

export function readJobLogs(cockpitDir, { days = 14, now = Date.now() } = {}) {
  const dir = path.join(cockpitDir, "_Logs", "jobs");
  if (!fs.existsSync(dir)) return [];
  const since = now - days * DAY;
  return fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort()
    .map((f) => parseJobLog(fs.readFileSync(path.join(dir, f), "utf8"), f))
    .filter((j) => j.started == null || j.started >= since);
}

const normArgs = (a) => a.toLowerCase().replace(/\b(r|inc|adr|ra|ex)-\d{4}-\d{3,}\b/g, "<id>").replace(/\d{4}-\d{2}-\d{2}/g, "<datum>").replace(/\s+/g, " ").trim();

/** Nacharbeit: Dateien, die ein Cockpit-Job geschrieben hat und die danach (≤ windowDays) außerhalb eines Jobs erneut geändert wurden.
 *  Menschliche Änderungen landen in „cockpit: Sicherung vor …“-Commits oder in eigenen Commits ohne „cockpit:“-Präfix. */
export function reworkFromCommits(commits, { windowDays = 7 } = {}) {
  const lastJobWrite = new Map(); // datei → { command, at }
  const rework = [];
  for (const c of [...commits].sort((a, b) => a.at - b.at)) {
    const job = c.subject.match(/^cockpit: \/(\S+)/);
    const human = !c.subject.startsWith("cockpit:") || c.subject.startsWith("cockpit: Sicherung vor");
    for (const f of c.files) {
      if (f.includes("/_Logs/")) continue;
      if (job) lastJobWrite.set(f, { command: job[1], at: c.at });
      else if (human) {
        const w = lastJobWrite.get(f);
        if (w && c.at - w.at <= windowDays * DAY) { rework.push({ file: f, command: w.command, jobAt: w.at, editedAt: c.at }); lastJobWrite.delete(f); }
      }
    }
  }
  return rework;
}

export async function gitCommits(config, days) {
  const git = new VaultGit(config);
  const r = await git.run(["log", `--since=${days}.days`, "--name-only", "--format=@@%ct\t%s", "--", config.cockpitFolder], { allowFail: true });
  if (!r.ok) return null;
  const commits = [];
  for (const block of r.stdout.split("@@").filter(Boolean)) {
    const [head, ...files] = block.split("\n");
    const [ts, ...subj] = head.split("\t");
    commits.push({ at: Number(ts) * 1000, subject: subj.join("\t"), files: files.map((f) => f.trim()).filter(Boolean) });
  }
  return commits;
}

export function computeStats(jobs, rework = null, { days = 14 } = {}) {
  const by = new Map();
  for (const j of jobs) {
    const s = by.get(j.command) || { command: j.command, runs: 0, done: 0, failed: 0, cancelled: 0, reverted: 0, openDecisions: 0, lintErrors: 0, files: 0, dur: [], rework: 0 };
    s.runs++;
    if (j.status === "done") s.done++;
    else if (j.status === "cancelled") s.cancelled++;
    else s.failed++;
    if (j.reverted) s.reverted++;
    if (j.openDecisions) s.openDecisions++;
    s.lintErrors += j.lintErrors || 0;
    s.files += j.files || 0;
    if (j.durationSec != null) s.dur.push(j.durationSec);
    by.set(j.command, s);
  }
  for (const r of rework || []) { const s = by.get(r.command); if (s) s.rework++; }
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const median = (a) => { if (!a.length) return null; const x = [...a].sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
  const commands = [...by.values()].map(({ dur, ...s }) => ({
    ...s, successPct: pct(s.done, s.runs - s.cancelled), revertPct: pct(s.reverted, s.done), medianSec: median(dur),
    // Auffällig: viel Rückgängig/Nacharbeit/Fehler oder Lint-Fehler → Kandidat für Command-/Regel-Verbesserung
    flag: s.runs >= 2 && (pct(s.reverted, s.done) >= 30 || pct(s.failed, s.runs) >= 30 || s.rework >= 2 || s.lintErrors >= 2),
  })).sort((a, b) => b.runs - a.runs);

  const argCount = new Map();
  for (const j of jobs) { const k = normArgs(j.args); if (k.length >= 4) { const key = `${j.command}\u0000${k}`; argCount.set(key, (argCount.get(key) || 0) + 1); } }
  const repeatedArgs = [...argCount].filter(([, n]) => n >= 2).map(([k, n]) => { const [command, args] = k.split("\u0000"); return { command, args, n }; }).sort((a, b) => b.n - a.n).slice(0, 15);

  const total = jobs.length;
  const done = jobs.filter((j) => j.status === "done").length;
  const cancelled = jobs.filter((j) => j.status === "cancelled").length;
  return {
    days,
    total, done, failed: total - done - cancelled, cancelled,
    successPct: pct(done, total - cancelled),
    reverted: jobs.filter((j) => j.reverted).length,
    revertPct: pct(jobs.filter((j) => j.reverted).length, done),
    rework: rework ? rework.length : null,
    reworkFiles: rework ? rework.slice(0, 20) : [],
    commands, repeatedArgs,
  };
}

export async function retroStats(config, { days = 14 } = {}) {
  const jobs = readJobLogs(config.cockpitDir, { days });
  let rework = null;
  try { const c = await gitCommits(config, days); rework = c ? reworkFromCommits(c) : null; } catch { rework = null; }
  const stats = computeStats(jobs, rework, { days });
  stats.usage = summarizeLedger(readLedger({ days }), config.usage?.prices || null);
  return stats;
}

const money = (c) => (c ? `${c.amount.toFixed(2)} ${c.currency}${c.source === "preise" ? " (geschätzt)" : ""}` : "–");

export function toMarkdown(s) {
  const out = [`## Kennzahlen (letzte ${s.days} Tage, deterministisch)`, "",
    `- Jobs: **${s.total}** · erfolgreich ${s.done} (${s.successPct} %) · fehlgeschlagen ${s.failed} · abgebrochen ${s.cancelled}`,
    `- Rückgängig gemacht: ${s.reverted} (${s.revertPct} % der erfolgreichen)`,
    `- Nacharbeit (Job-Datei danach von Hand geändert): ${s.rework == null ? "– (Vault ohne Git)" : s.rework}`, "",
    "| Command | Läufe | Erfolg | Rückgängig | Nacharbeit | Lint-Fehler | Offene Entsch. | Median s | |", "|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ...s.commands.map((c) => `| /${c.command} | ${c.runs} | ${c.successPct} % | ${c.reverted} | ${c.rework} | ${c.lintErrors} | ${c.openDecisions} | ${c.medianSec ?? "–"} | ${c.flag ? "⚠" : ""} |`)];
  if (s.usage) {
    const u = s.usage;
    out.push("", `## Tokenverbrauch (letzte ${s.days} Tage)`, "");
    if (!u.runs) out.push("Keine Messwerte – opencode liefert Tokens nur mit `--format json` (siehe `doctor`).");
    else {
      out.push(`- Gesamt: **${fmtTokens(u.total.tokens)}** Tokens in ${u.runs} Aufrufen (Input ${fmtTokens(u.total.input)}, Output ${fmtTokens(u.total.output)}, Cache gelesen ${fmtTokens(u.total.cacheRead)}) · Kosten ${money(u.total.cost)}`,
        `- Heute: ${fmtTokens(u.today.tokens)} Tokens`, "",
        "| Command | Aufrufe | Tokens gesamt | Median je Aufruf | Output | Cache-Anteil | Kosten |", "|---|---:|---:|---:|---:|---:|---:|",
        ...u.commands.map((c) => `| ${c.command === "ra-map" ? "ra-map (RA-Vorab-Schritt)" : `/${c.command}`} | ${c.runs} | ${fmtTokens(c.total)} | ${fmtTokens(c.median)} | ${fmtTokens(c.usage.output)} | ${c.cacheShare} % | ${money(c.cost)} |`));
    }
  }
  if (s.repeatedArgs.length) out.push("", "**Wiederkehrende Argumente** (Kandidaten für eigene Commands/Vorlagen):", ...s.repeatedArgs.map((r) => `- /${r.command} „${r.args}“ × ${r.n}`));
  if (s.reworkFiles.length) out.push("", "**Nacharbeit-Dateien:**", ...s.reworkFiles.map((r) => `- ${r.file} (nach /${r.command})`));
  return out.join("\n") + "\n";
}
