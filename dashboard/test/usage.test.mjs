import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv } from "./helpers.mjs";
import { EventStream, summarizeLedger, costOf, readLedger, totalTokens } from "../lib/usage.mjs";
import { Runner } from "../lib/runner.mjs";
import { parseJobLog } from "../lib/retro.mjs";

test("EventStream: Text-Deltas, Werkzeuge, Tokens summiert, Fremdzeilen durchgereicht", () => {
  let out = "";
  const s = new EventStream((t) => { out += t; });
  const ev = (o) => JSON.stringify({ sessionID: "ses_1", timestamp: 1, ...o }) + "\n";
  s.push("Warnung: alte Konfiguration\n");
  s.push(ev({ type: "step_start", part: {} }));
  s.push(ev({ type: "text", part: { text: "Hal" } }).slice(0, 20));       // Zeile in zwei Stücken
  s.push(ev({ type: "text", part: { text: "Hal" } }).slice(20));
  s.push(ev({ type: "text", part: { text: "lo" } }));
  s.push(ev({ type: "tool_use", part: { tool: "read", state: { status: "completed", input: { filePath: "vault/x.md" } } } }));
  s.push(ev({ type: "step_finish", part: { cost: 0.01, tokens: { input: 1000, output: 200, reasoning: 50, cache: { read: 4000, write: 300 } } } }));
  s.push(ev({ type: "step_finish", part: { cost: 0.02, tokens: { input: 500, output: 100, reasoning: 0, cache: { read: 0, write: 0 } } } }));
  s.push(ev({ type: "error", error: { name: "APIError", message: "rate limit" } }));
  s.end();
  assert.equal(s.sessionID, "ses_1");
  assert.match(out, /^Warnung: alte Konfiguration\nHallo\n▸ read: vault\/x\.md\n/);
  assert.match(out, /opencode-Fehler: rate limit/);
  assert.deepEqual({ ...s.usage }, { input: 1500, output: 300, reasoning: 50, cacheRead: 4000, cacheWrite: 300, cost: 0.03, steps: 2, tools: 1 });
  assert.equal(totalTokens(s.usage), 6150);
});

test("Kosten: opencode-Kosten bevorzugt, sonst konfigurierte Preise", () => {
  const u = { input: 1e6, output: 1e5, reasoning: 0, cacheRead: 2e6, cacheWrite: 0, cost: 0 };
  assert.equal(costOf(u, null), null);
  const c = costOf(u, { currency: "EUR", input: 2, output: 8, cacheRead: 0.5 });
  assert.equal(c.amount.toFixed(2), "3.80");
  assert.equal(c.source, "preise");
  assert.equal(costOf({ ...u, cost: 1.5 }, { currency: "EUR", input: 2 }).source, "opencode");
  const s = summarizeLedger([
    { at: new Date().toISOString(), command: "daily", usage: { input: 100, output: 10, reasoning: 0, cacheRead: 300, cacheWrite: 0 } },
    { at: new Date().toISOString(), command: "daily", usage: { input: 200, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0 } },
    { at: new Date().toISOString(), command: "ra-map", usage: { input: 5000, output: 500, reasoning: 0, cacheRead: 0, cacheWrite: 0 } },
  ]);
  assert.equal(s.runs, 3);
  assert.deepEqual(s.commands.map((c) => [c.command, c.runs, c.total]), [["ra-map", 1, 5500], ["daily", 2, 620]]);
  assert.equal(s.commands[1].cacheShare, 50);
});

async function waitJob(runner, id) {
  for (let i = 0; i < 200; i++) {
    const j = runner.get(id);
    if (!["queued", "running"].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Job hängt");
}

test("Runner: Tokens je Job, Protokoll, Job-Log; Abbruch → Fortsetzen in derselben Session", async (t) => {
  const env = makeEnv({ git: true });
  t.after(env.cleanup);
  process.env.COCKPIT_TEST_VAULT = env.vaultRoot;
  fs.writeFileSync(path.join(env.vaultRoot, ".fake-calls"), "");
  const runner = new Runner(env.config);
  const before = readLedger({ days: 1 }).length;
  const j1 = await waitJob(runner, runner.enqueue("risk-new", "Backup-Server [FAKE-FAIL]").id);
  assert.equal(j1.status, "failed");
  assert.match(j1.sessionID, /^ses_fake\d+$/);
  assert.ok(j1.tokens > 0 && j1.usage.output === 50);
  assert.ok(j1.resumable);
  assert.match(j1.output, /FAKE agent=risk-analyst/);
  const log = fs.readFileSync(path.join(env.cockpitDir, j1.logPath), "utf8");
  assert.match(log, new RegExp(`^session: ${j1.sessionID}$`, "m"));
  assert.match(log, /^tokens_total: \d+$/m);
  assert.equal(parseJobLog(log).command, "risk-new");

  const j2 = await waitJob(runner, runner.resume(j1.id).id);
  assert.equal(j2.status, "done");
  assert.equal(j2.resumeOf, j1.id);
  assert.equal(j2.reservedId, j1.reservedId, "reservierte ID bleibt");
  assert.equal(j2.sessionID, j1.sessionID);
  assert.match(j2.output, new RegExp(`session=${j1.sessionID}`));
  assert.equal(j2.usage.cacheRead, 1000, "Fake meldet Cache-Treffer bei Fortsetzung");
  const calls = fs.readFileSync(path.join(env.vaultRoot, ".fake-calls"), "utf8").trim().split("\n");
  assert.match(calls.at(-1), /^resume /);
  const log2 = fs.readFileSync(path.join(env.cockpitDir, j2.logPath), "utf8");
  assert.match(log2, /FORTSETZUNG: Der vorige Lauf dieser Session wurde abgebrochen \(Exit 1\)/);
  assert.match(log2, new RegExp(`Reservierte ID weiterhin: ${j1.reservedId}`));
  assert.match(log2, new RegExp(`^resume_of: ${j1.id}$`, "m"));
  assert.throws(() => runner.resume(j1.id), /Bereits fortgesetzt/);
  assert.equal(runner.get(j1.id).resumable, false);
  const ledger = readLedger({ days: 1 });
  assert.equal(ledger.length - before, 2);
  assert.ok(ledger.at(-1).resume);
});
