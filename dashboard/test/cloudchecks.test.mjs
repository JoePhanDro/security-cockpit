import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv } from "./helpers.mjs";
import { listChecks, parseCheck, CloudChecks } from "../lib/cloudchecks.mjs";
import { nowImportant } from "../lib/insights.mjs";

test("Bibliothek: alle mitgelieferten Checks sind gültig, eindeutig und kommentarfrei", () => {
  const checks = listChecks();
  assert.ok(checks.length >= 10);
  for (const c of checks) assert.deepEqual(c.errors, [], `${c.file}: ${c.errors}`);
  assert.equal(new Set(checks.map((c) => c.id)).size, checks.length, "IDs eindeutig");
  for (const c of checks) {
    assert.equal(`${c.id}.kql`, c.file, "Dateiname = id");
    assert.doesNotMatch(c.query, /^\s*\/\//m, "keine Kommentarzeilen in der Query (az bekommt eine Zeile)");
  }
});

test("Parser: Pflichtfelder, Inline-Kommentare, Tabellenanfang", () => {
  const bad = parseCheck("// id: X\n// severity: egal\nfoo | where x // kommentar");
  assert.ok(bad.errors.some((e) => /id/.test(e)));
  assert.ok(bad.errors.some((e) => /title/.test(e)));
  assert.ok(bad.errors.some((e) => /severity/.test(e)));
  assert.ok(bad.errors.some((e) => /Inline-Kommentare/.test(e)));
  assert.ok(bad.errors.some((e) => /Resource-Graph-Tabelle/.test(e)));
  const ok = parseCheck("// id: a-b\n// title: T\n// severity: hoch\nresources\n| where name has 'http://x'");
  assert.deepEqual(ok.errors, [], "// in Strings ist erlaubt");
});

test("Ausführung: Ergebnisse, Notiz, Fehler je Check, Jetzt-wichtig", async (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  const dir = path.join(env.dir, "checks");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "nsg-x.kql"), "// id: nsg-x\n// title: NSG offen\n// severity: kritisch\nresources\n| where type =~ 'nsg'");
  fs.writeFileSync(path.join(dir, "kaputt.kql"), "// id: kaputt\n// title: K\n// severity: hoch\nresources");
  const seen = [];
  const cc = new CloudChecks(env.config, { dir, runner: async (q) => { seen.push(q); if (seen.length === 1) throw new Error("az-Anmeldung abgelaufen"); return [{ subscriptionId: "s1", name: "nsg|1" }]; } });
  const r = await cc.run("all");
  assert.deepEqual(r.map((x) => [x.id, x.error ? "err" : x.count]), [["kaputt", "err"], ["nsg-x", 1]]);
  const note = fs.readFileSync(path.join(env.cockpitDir, "80-Cloud/checks/nsg-x.md"), "utf8");
  assert.match(note, /type: cloud-check/);
  assert.match(note, /nsg\\\|1/, "Pipe in Zellen escaped");
  const list = cc.list();
  assert.equal(list.find((c) => c.id === "nsg-x").last.count, 1);
  assert.match(list.find((c) => c.id === "kaputt").last.error, /abgelaufen/);
  await assert.rejects(() => cc.run("gibtsnicht"), /nicht gefunden/);
  const now = nowImportant({ overview: { incidents: [], deadlines: { today: "2026-12-16", overdue: [], dueToday: [] }, exceptions: [], assessments: [], counts: {}, cloudChecks: list }, register: null, posture: null });
  assert.ok(now.some((i) => /NSG offen/.test(i.text) && i.sev === "high"));
});
