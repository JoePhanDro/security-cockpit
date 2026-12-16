import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv } from "./helpers.mjs";
import { parseJobLog, readJobLogs, computeStats, reworkFromCommits, toMarkdown } from "../lib/retro.mjs";

const log = ({ command, status = "done", started, sec = 30, args = "", reverted = false, lint = 0, decisions = false }) => [
  "---", "type: joblog", `command: ${command}`, `status: ${status}`, "exit: 0", `started: ${new Date(started).toISOString()}`, `ended: ${new Date(started + sec * 1000).toISOString()}`, `args: ${JSON.stringify(args)}`, "---",
  `# /${command} ${args}`, "", "## Ausgabe", "```text", decisions ? "## Offene Entscheidungen\n- Owner klären" : "ok", "```",
  "", "## Ergebnis", "- dateien: 2", `- lint_errors: ${lint}`, "- lint_warnings: 0", reverted ? "\n## Rückgängig gemacht\n- x" : "",
].join("\n");

test("Job-Log-Parser inkl. Alt-Format ohne args/Ergebnis", () => {
  const j = parseJobLog(log({ command: "risk-new", started: Date.parse("2026-12-10T10:00:00Z"), args: "Backup R-2026-004", reverted: true, lint: 1, decisions: true }));
  assert.equal(j.command, "risk-new");
  assert.equal(j.durationSec, 30);
  assert.equal(j.args, "Backup R-2026-004");
  assert.ok(j.reverted && j.openDecisions);
  assert.equal(j.lintErrors, 1);
  const alt = parseJobLog("---\ncommand: daily\nstatus: failed\nstarted: 2026-12-10T10:00:00Z\nended: 2026-12-10T10:01:00Z\n---\n# /daily heute\n");
  assert.equal(alt.args, "heute");
  assert.equal(alt.lintErrors, null);
});

test("Kennzahlen, Zeitfenster, wiederkehrende Argumente, Markierung", (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  const dir = path.join(env.cockpitDir, "_Logs", "jobs");
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.parse("2026-12-16T12:00:00Z");
  const w = (n, o) => fs.writeFileSync(path.join(dir, `${n}.md`), log(o));
  w("a", { command: "risk-new", started: now - 1 * 86400e3, args: "Backup R-2026-001", reverted: true });
  w("b", { command: "risk-new", started: now - 2 * 86400e3, args: "backup  R-2026-007" });
  w("c", { command: "risk-new", started: now - 3 * 86400e3, args: "anderes", reverted: true });
  w("d", { command: "daily", status: "failed", started: now - 1 * 86400e3 });
  w("e", { command: "daily", status: "cancelled", started: now - 1 * 86400e3 });
  w("alt", { command: "daily", started: now - 40 * 86400e3 });
  const jobs = readJobLogs(env.cockpitDir, { days: 14, now });
  assert.equal(jobs.length, 5, "Log außerhalb des Zeitraums ignoriert");
  const s = computeStats(jobs, [{ file: "x.md", command: "risk-new" }], { days: 14 });
  assert.equal(s.total, 5);
  assert.equal(s.cancelled, 1);
  assert.equal(s.successPct, 75, "abgebrochene zählen nicht in die Erfolgsquote");
  const rn = s.commands.find((c) => c.command === "risk-new");
  assert.equal(rn.revertPct, 67);
  assert.equal(rn.rework, 1);
  assert.ok(rn.flag);
  assert.deepEqual(s.repeatedArgs, [{ command: "risk-new", args: "backup <id>", n: 2 }]);
  assert.match(toMarkdown(s), /\| \/risk-new \| 3 \| 100 % \| 2 \| 1 \|/);
});

test("Nacharbeit aus Commits: nur menschliche Änderungen im Fenster", () => {
  const d = 86400e3;
  const commits = [
    { at: 0, subject: "cockpit: /risk-new Backup [job 1]", files: ["Cockpit/60-Risks/R-1.md", "Cockpit/_Logs/jobs/x.md"] },
    { at: 1 * d, subject: "cockpit: Sicherung vor /daily", files: ["Cockpit/60-Risks/R-1.md"] },
    { at: 2 * d, subject: "cockpit: /adr-new X [job 2]", files: ["Cockpit/30-ADRs/A.md"] },
    { at: 12 * d, subject: "manuell", files: ["Cockpit/30-ADRs/A.md"] },
    { at: 13 * d, subject: "cockpit: /daily [job 3]", files: ["Cockpit/10-Daily/d.md"] },
  ];
  const r = reworkFromCommits(commits);
  assert.deepEqual(r.map((x) => [x.file, x.command]), [["Cockpit/60-Risks/R-1.md", "risk-new"]]);
});
