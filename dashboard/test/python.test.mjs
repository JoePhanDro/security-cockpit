import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { REPO, hasPython } from "./helpers.mjs";

const PY = "python3";
const script = (n) => path.join(REPO, "scripts", n);
const runJson = (args) => {
  const r = spawnSync(PY, args, { encoding: "utf8" });
  return { code: r.status, json: JSON.parse(r.stdout.trim().split("\n").pop() || "null"), stderr: r.stderr };
};
const skip = !hasPython("openpyxl") && "openpyxl nicht installiert";

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-py-")); }

function makeRegister(file) {
  execFileSync(PY, ["-c", `
from openpyxl import Workbook
from openpyxl.worksheet.table import Table
from datetime import date
wb = Workbook(); ws = wb.active; ws.title = "Risiken"
ws.append(["Kopfnotiz"]); ws.append([])
ws.append(["ID","Titel","System","Owner","Status","Review","EW","AW","Wert","Rest-EW","Rest-AW","Rest","Quelle","Behandlungsoption","Erfasst am"])
ws.append(["R-001","Ransomware","MES","Werk-IT","offen",date(2026,1,1),"hoch","kritisch",None,3,5,None,"Audit","Reduzieren",None])
ws["I4"] = "=G4*H4"; ws["L4"] = "=J4*K4"
ws.append(["R-002","Phishing","Entra","","offen",date(2027,1,1),4,4,16,2,4,8,"RA-2026-001/R09","Reduzieren",None])
ws.append(["R-003","Alt","SAP","Max","Geschlossen",None,2,2,4,1,1,1,"","Vermeiden",None])
ws.add_table(Table(displayName="Reg", ref="A3:O6"))
wb.save(r"${file}")
`]);
}

test("register_read: Textwerte, Formeln ohne Cache, geschlossene Risiken", { skip }, () => {
  const d = tmp();
  const reg = path.join(d, "reg.xlsx"), map = path.join(d, "map.json");
  makeRegister(reg);
  fs.writeFileSync(map, JSON.stringify({ sheet: "Risiken", headerRow: 3, closedStatuses: ["Geschlossen"],
    columns: { id: "ID", title: "Titel", system: "System", owner: "Owner", status: "Status", review_date: "Review", likelihood: "EW", consequence: "AW", score: "Wert", residual_likelihood: "Rest-EW", residual_consequence: "Rest-AW", residual_score: "Rest" },
    valueMaps: { likelihood: { hoch: 4 }, consequence: { kritisch: 5 } } }));
  const { code, json } = runJson([script("register_read.py"), "--register", reg, "--mapping", map]);
  assert.equal(code, 0);
  const r1 = json.risks.find((r) => r.id === "R-001");
  assert.equal(r1.likelihood, 4); assert.equal(r1.consequence, 5);
  assert.equal(r1.score, 20); assert.equal(r1.score_computed, true); assert.equal(r1.level, "kritisch");
  assert.equal(r1.residual_score, 15); assert.equal(r1.residual_computed, true); assert.equal(r1.review_date, "2026-01-01");
  assert.equal(json.risks.find((r) => r.id === "R-003").closed, true);
  assert.equal(json.risks.find((r) => r.id === "R-002").residual_level, "mittel");
});

test("ra_export: Validierung, Staging, Append mit Backup/Tabelle, Doppelexport, Sperrdatei", { skip }, () => {
  const d = tmp();
  const reg = path.join(d, "reg.xlsx"), map = path.join(d, "map.json"), risks = path.join(d, "risks.json");
  makeRegister(reg);
  fs.writeFileSync(map, JSON.stringify({ sheet: "Risiken", headerRow: 3, idColumn: "ID", id: { pattern: "^R-(\\d+)$", format: "R-{n:03d}" }, sourceRefColumn: "Quelle",
    columns: { ID: "$id", Titel: "title", Behandlungsoption: { field: "treatment", map: { modify: "Reduzieren" } }, Rest: "residual_score", Quelle: { template: "{assessment_id}/{key}" }, "Erfasst am": "$today" } }));
  const base = { key: "R01", title: "Neu", scenario: "S", likelihood: 3, consequence: 4, treatment: "modify", residual_likelihood: 1, residual_consequence: 4, owner: "A", sources: [{ file: "x" }], measures: [{ text: "m" }] };
  fs.writeFileSync(risks, JSON.stringify({ assessment_id: "RA-2026-002", risks: [
    { ...base, approved: true },
    { ...base, key: "R02", likelihood: 9, approved: true },          // Fehler → blockiert
    { ...base, key: "R03", approved: false },                         // nicht freigegeben
    { ...base, key: "R09", approved: true },                          // bereits im Register (Quelle RA-2026-001/R09? nein: anderes RA)
  ] }));
  const v = runJson([script("ra_export.py"), "--validate", "--risks", risks]).json;
  assert.ok(v.issues.some((i) => i.key === "R02" && i.level === "error"));

  const dry = runJson([script("ra_export.py"), "--risks", risks, "--mapping", map, "--register", reg, "--dry-run"]).json;
  assert.deepEqual(dry.blocked, ["R02"]);
  assert.deepEqual(dry.rows.map((r) => r.register_id), ["R-004", "R-005"]);
  assert.equal(dry.rows[0].values.Behandlungsoption, "Reduzieren");
  assert.equal(dry.rows[0].values.Rest, 4);

  const staging = runJson([script("ra_export.py"), "--risks", risks, "--mapping", map, "--register", reg, "--mode", "staging", "--staging-dir", d]).json;
  assert.ok(fs.existsSync(staging.written));
  const after = JSON.parse(fs.readFileSync(risks, "utf8"));
  assert.equal(after.risks.find((r) => r.key === "R01").export.mode, "staging");

  // Export-Vermerk zurücksetzen und direkt anhängen
  after.risks.forEach((r) => { r.export = null; });
  fs.writeFileSync(risks, JSON.stringify(after));
  fs.writeFileSync(path.join(d, "~$reg.xlsx"), "");
  const locked = runJson([script("ra_export.py"), "--risks", risks, "--mapping", map, "--register", reg, "--mode", "append", "--backup-dir", d]);
  assert.equal(locked.code, 1);
  assert.match(JSON.stringify(locked.json.warnings), /geöffnet/);
  fs.unlinkSync(path.join(d, "~$reg.xlsx"));
  const app = runJson([script("ra_export.py"), "--risks", risks, "--mapping", map, "--register", reg, "--mode", "append", "--backup-dir", d]).json;
  assert.ok(fs.existsSync(app.backup));
  const check = execFileSync(PY, ["-c", `
from openpyxl import load_workbook
ws = load_workbook(r"${reg}")["Risiken"]
print(ws.tables["Reg"].ref, ws["A7"].value, ws["A8"].value, ws["M7"].value)`], { encoding: "utf8" }).trim();
  assert.equal(check, "A3:O8 R-004 R-005 RA-2026-002/R01");
  const again = runJson([script("ra_export.py"), "--risks", risks, "--mapping", map, "--register", reg, "--dry-run"]).json;
  assert.equal(again.rows.length, 0, "keine Doppelexporte");
});

test("ra_extract: Markdown + Excel, Fundstellen-Marker, unveränderte Dateien übersprungen", { skip }, () => {
  const d = tmp();
  const input = path.join(d, "input"), out = path.join(d, "_extract");
  fs.mkdirSync(input);
  fs.writeFileSync(path.join(input, "notiz.md"), "# Konzept\nAdmins ohne MFA");
  fs.writeFileSync(path.join(input, "LIESMICH.txt"), "ignorieren");
  execFileSync(PY, ["-c", `
from openpyxl import Workbook
wb = Workbook(); ws = wb.active; ws.title = "Fragebogen"; ws.append(["Frage","Antwort"]); ws.append(["MFA?","Nein | teilweise"]); wb.save(r"${path.join(input, "f.xlsx")}")`]);
  const r1 = runJson([script("ra_extract.py"), input, out]).json;
  assert.equal(r1.processed.length, 2);
  assert.match(fs.readFileSync(path.join(out, "f.xlsx.md"), "utf8"), /## \[Blatt Fragebogen\][\s\S]*Nein \\\| teilweise/);
  assert.ok(!fs.existsSync(path.join(out, "LIESMICH.txt.md")));
  const r2 = runJson([script("ra_extract.py"), input, out]).json;
  assert.equal(r2.skipped.length, 2);
});
