import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv } from "./helpers.mjs";
import { chunkText, planAssessment, mapAssessment, chunkById, cleanSummary, CACHE_DIR } from "../lib/ramap.mjs";
import { Assessments } from "../lib/assessments.mjs";
import { Runner } from "../lib/runner.mjs";

const pages = (n, per = 3000) => Array.from({ length: n }, (_, i) => `## [Seite ${i + 1}]\n${`Inhalt Seite ${i + 1}. `.repeat(Math.ceil(per / 20))}`).join("\n");

test("Chunking: Grenzen an Seiten, Seitenbereiche, Obergrenze", () => {
  const c = chunkText(pages(20), 20_000);
  assert.ok(c.length >= 3 && c.length <= 5);
  assert.ok(c.every((x) => x.text.length <= 20_000));
  assert.equal(c[0].pages.startsWith("S. 1–"), true);
  assert.match(c.at(-1).pages, /–20$/);
  assert.ok(c[1].text.startsWith("## [Seite"), "beginnt an Seitenmarke");
  const one = chunkText("x".repeat(50_000), 20_000);
  assert.equal(one.length, 3, "Text ohne Struktur hart geteilt");
  assert.equal(cleanSummary("Vorrede\n## Kontext\n- a\n▸ read: x\nfertig"), "## Kontext\n- a");
  assert.equal(cleanSummary("nur Prosa"), null);
});

function raWithExtract(env, docs) {
  const ra = new Assessments(env.config).create("Test MES");
  const dir = path.join(env.cockpitDir, ra.folder);
  fs.writeFileSync(path.join(dir, "input", "a.pdf"), "x");
  fs.mkdirSync(path.join(dir, "_extract"), { recursive: true });
  const later = new Date(Date.now() + 5000);
  for (const [name, text] of Object.entries(docs)) {
    const f = path.join(dir, "_extract", `${name}.md`);
    fs.writeFileSync(f, `---\nsource: ${name}\nsha256: abc\nchars: ${text.length}\n---\n# Quelle: ${name}\n${text}\n`);
    fs.utimesSync(f, later, later);
  }
  return { id: ra.id, dir };
}

test("Map-Reduce: Map je Ausschnitt, kleine Dokumente im Wortlaut, Cache beim zweiten Lauf, Feststellungsdatei", async (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  fs.rmSync(CACHE_DIR(), { recursive: true, force: true });
  process.env.COCKPIT_TEST_VAULT = env.vaultRoot;
  fs.writeFileSync(path.join(env.vaultRoot, ".fake-calls"), "");
  const { id, dir } = raWithExtract(env, { "betriebskonzept.pdf": pages(12), "kurz.docx": "Nur ein kurzer Steckbrief: MES, Betreiber Werk 2." });
  const plan = planAssessment(env.config, id);
  assert.equal(plan.docs.find((d) => d.source === "kurz.docx").verbatim, true);
  const n = plan.docs.find((d) => d.source === "betriebskonzept.pdf").chunks.length;
  assert.ok(n >= 2);
  const runner = new Runner(env.config);
  const logs = [];
  const r1 = await mapAssessment(runner, env.config, id, { log: (x) => logs.push(x) });
  assert.equal(r1.failed, 0);
  assert.equal(r1.mapped, n);
  assert.equal(r1.cached, 0);
  assert.equal(r1.verbatim, 1);
  assert.ok(r1.usage.input > 0);
  const f = fs.readFileSync(path.join(dir, "_extract", "_feststellungen.md"), "utf8");
  assert.match(f, /## betriebskonzept\.pdf/);
  assert.match(f, /### Ausschnitt betriebskonzept-pdf-c01 \(S\. 1–\d+\)/);
  assert.match(f, /#### Bedrohungen und Schwachstellen\n- Admin-Port offen/);
  assert.match(f, /### Wortlaut .*\n\nNur ein kurzer Steckbrief/);
  assert.ok(f.length < plan.fullChars / 2, "Feststellungen deutlich kleiner als Volltext");
  const calls1 = fs.readFileSync(path.join(env.vaultRoot, ".fake-calls"), "utf8").trim().split("\n").length;
  assert.equal(calls1, n);
  assert.match(fs.readFileSync(path.join(env.vaultRoot, ".fake-calls"), "utf8"), /\[RA-MAP\]/);
  // zweiter Lauf: alles aus dem Cache, kein LLM-Aufruf
  const r2 = await mapAssessment(runner, env.config, id);
  assert.equal(r2.mapped, 0);
  assert.equal(r2.cached, n);
  assert.equal(r2.usage, null);
  assert.equal(fs.readFileSync(path.join(env.vaultRoot, ".fake-calls"), "utf8").trim().split("\n").length, calls1);
  // Volltext gezielt
  const c = chunkById(env.config, id, "betriebskonzept-pdf-c02");
  assert.match(c.text, /^## \[Seite \d+\]/);
  assert.equal(chunkById(env.config, id, "gibtsnicht"), null);
  // über den Runner: /risk-assessment führt den Map-Schritt vorab aus (hier komplett aus dem Cache)
  const job = runner.enqueue("risk-assessment", id);
  for (let i = 0; i < 100 && ["queued", "running"].includes(runner.get(job.id).status); i++) await new Promise((r) => setTimeout(r, 100));
  const j = runner.get(job.id);
  assert.equal(j.status, "done", j.output);
  assert.match(j.output, /\[Cockpit\] Map: 2 Dokument\(e\), \d+ Ausschnitt\(e\), 0 neu/);
});

test("Map-Fehler: fertige Ausschnitte bleiben im Cache (Checkpoint), Lauf meldet Fehler", async (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  fs.rmSync(CACHE_DIR(), { recursive: true, force: true });
  const { id } = raWithExtract(env, { "doku.pdf": pages(12).replace("Inhalt Seite 9.", "[FAKE-FAIL] Inhalt Seite 9.") });
  const runner = new Runner(env.config);
  const r = await mapAssessment(runner, env.config, id);
  assert.equal(r.failed, 1);
  assert.ok(r.mapped >= 1);
  const again = planAssessment(env.config, id).docs[0].chunks;
  assert.equal(again.filter((c) => c.cached).length, r.mapped);
});
