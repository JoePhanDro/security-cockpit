import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv, note } from "./helpers.mjs";
import { Vault, parseNote, linkNames } from "../lib/vault.mjs";
import { nextId, ID_RULES } from "../lib/ids.mjs";
import { lintVault } from "../lib/schema.mjs";
import { scaffold, NOTE_TYPES, setField } from "../lib/scaffold.mjs";
import { extractIocs, refang, defang, suggestKql, parseFrontmatterIocs } from "../lib/ioc.mjs";
import { extractQuery, parseParams, applyParams } from "../lib/kql.mjs";
import { validateWidget, evaluateWidget } from "../lib/widgets.mjs";
import { reportingClocks, nowImportant } from "../lib/insights.mjs";
import { expandTemplate, splitArgs } from "../lib/runner.mjs";

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysFromNow = (n) => iso(new Date(Date.now() + n * 864e5));

test("parseNote: Frontmatter, kaputtes YAML, ohne Frontmatter", () => {
  assert.deepEqual(parseNote("---\na: 1\n---\nText").fm, { a: 1 });
  assert.equal(parseNote("---\na: [1\n---\n").fm._frontmatterError, true);
  assert.deepEqual(parseNote("nur Text").fm, {});
  assert.deepEqual(linkNames(['[[mes|MES]]', "[[ordner/sap.md]]", "Freitext"]), ["mes", "sap", "Freitext"]);
});

test("Fristen: due, review_date, valid_until, Tasks, Fremdquellen; abgeschlossene ignoriert", (t) => {
  const env = makeEnv({ files: {
    "55-Incidents/INC-2026-001-a.md": note({ type: "incident", id: "INC-2026-001", title: "A", severity: "low", status: "triage", due: daysFromNow(-2) }),
    "55-Incidents/INC-2026-002-b.md": note({ type: "incident", id: "INC-2026-002", title: "B", severity: "low", status: "closed", due: daysFromNow(-2) }),
    "57-Ausnahmen/EX-2026-001-x.md": note({ type: "exception", id: "EX-2026-001", title: "X", requirement: "MS-1", status: "genehmigt", valid_until: daysFromNow(5) }),
    "10-Daily/t.md": note({ type: "daily" }, `- [ ] heute erledigen 📅 ${daysFromNow(0)}\n- [x] erledigt 📅 ${daysFromNow(0)}`),
  } });
  t.after(env.cleanup);
  const d = new Vault(env.config).deadlines(new Date(), [{ date: daysFromNow(3), kind: "Review (Register)", text: "R-9", register: "R-9" }]);
  assert.deepEqual(d.overdue.map((x) => x.text), ["A"]);
  assert.ok(d.dueToday.some((x) => x.text === "heute erledigen"));
  assert.ok(!d.dueToday.some((x) => x.text === "erledigt"), "erledigte Tasks zählen nicht");
  assert.ok(d.next7.some((x) => x.kind === "Ablauf Ausnahme"));
  assert.ok(d.next7.some((x) => x.register === "R-9"));
});

test("Task abhaken mit Konfliktschutz", (t) => {
  const env = makeEnv({ files: { "10-Daily/t.md": note({ type: "daily" }, `Intro\n- [ ] Patch einspielen 📅 ${daysFromNow(1)}`) } });
  t.after(env.cleanup);
  const v = new Vault(env.config);
  const task = v.scan().find((n) => n.path === "10-Daily/t.md").tasks[0];
  assert.throws(() => v.toggleTask("10-Daily/t.md", task.line, "anderer Text", true), /geändert/);
  v.toggleTask("10-Daily/t.md", task.line, task.text, true);
  const text = fs.readFileSync(path.join(env.cockpitDir, "10-Daily/t.md"), "utf8");
  assert.match(text, /- \[x\] Patch einspielen 📅 \S+ ✅ \d{4}-\d{2}-\d{2}/);
  assert.throws(() => v.resolve("../../etc/passwd"), /außerhalb/);
});

test("IDs: fortlaufend über Dateinamen, id-Zeilen und Reservierungen", (t) => {
  const y = new Date().getFullYear();
  const env = makeEnv({ files: { [`60-Risks/R-${y}-004-a.md`]: note({ type: "risk", id: `R-${y}-004` }), "60-Risks/x.md": note({ type: "risk", id: `R-${y}-007` }) } });
  t.after(env.cleanup);
  assert.equal(nextId(env.cockpitDir, ID_RULES["risk-new"]()), `R-${y}-008`);
  assert.equal(nextId(env.cockpitDir, ID_RULES["risk-new"](), new Set([`R-${y}-010`])), `R-${y}-011`);
  assert.equal(nextId(env.cockpitDir, ID_RULES.adr()), "ADR-0001");
});

test("Schema-Prüfung: Seed ist sauber, Fehler werden erkannt", (t) => {
  const env = makeEnv({ files: {
    "15-Systeme/mes.md": note({ type: "system", title: "MES", criticality: "kritisch", aws_accounts: ["123456789012"] }),
    "55-Incidents/INC-2026-001-ok.md": note({ type: "incident", id: "INC-2026-001", title: "ok", severity: "high", status: "triage", systems: ["[[mes]]"] }),
    "55-Incidents/INC-2026-002-bad.md": note({ type: "incident", id: "INC-2026-001", title: "bad", severity: "hoch", status: "triage", due: "15.12.2026", systems: ["[[gibtsnicht]]"] }),
    "60-Risks/R-2026-001-r.md": note({ type: "risk", id: "R-2026-001", title: "r", status: "accepted", likelihood: 7, treatment: "reduce" }),
    "15-Systeme/sap.md": note({ type: "system", title: "SAP", aws_accounts: ["12345"] }),
    "70-KQL/kql-x.md": note({ type: "kql", title: "x", product: "sentinel", status: "draft", mitre: ["T1078", "foo"] }, "kein codeblock"),
  } });
  t.after(env.cleanup);
  const notes = new Vault(env.config).scan(true);
  const seedOnly = lintVault(notes.filter((n) => !/INC-2026-00[12]|R-2026-001-r|sap\.md|kql-x|mes\.md/.test(n.path)));
  assert.equal(seedOnly.errors, 0, JSON.stringify(seedOnly.issues));
  const r = lintVault(notes);
  const msgs = (p) => r.issues.filter((i) => i.path.includes(p)).map((i) => i.msg).join(" | ");
  assert.match(msgs("INC-2026-002"), /severity: „hoch“ nicht erlaubt/);
  assert.match(msgs("INC-2026-002"), /due: kein Datum/);
  assert.match(msgs("INC-2026-002"), /mehrfach vergeben/);
  assert.match(msgs("INC-2026-002"), /gibtsnicht/);
  assert.doesNotMatch(msgs("INC-2026-001-ok"), /✘|nicht erlaubt|Steckbrief/);
  assert.match(msgs("R-2026-001"), /likelihood: muss ganze Zahl/);
  assert.match(msgs("R-2026-001"), /treatment/);
  assert.match(msgs("R-2026-001"), /accepted ohne accepted_by/);
  assert.match(msgs("sap.md"), /aws_accounts: „12345“/);
  assert.match(msgs("kql-x"), /„foo“/);
  assert.match(msgs("kql-x"), /kql-Block/);
});

test("Gerüste: jeder Typ erzeugt eine Notiz ohne Schema-Fehler", (t) => {
  const env = makeEnv();
  t.after(env.cleanup);
  for (const type of Object.keys(NOTE_TYPES)) {
    const set = type === "kql" ? { product: "sentinel" } : type === "exception" ? { requirement: "MS-1.1", valid_until: daysFromNow(90) } : {};
    const r = scaffold(env.cockpitDir, type, { title: `Test ${type} Äöü`, set });
    assert.ok(fs.existsSync(path.join(env.cockpitDir, r.path)), r.path);
    assert.doesNotMatch(r.path, /[äöü ]/);
  }
  const lint = lintVault(new Vault(env.config).scan(true));
  assert.deepEqual(lint.issues.filter((i) => i.level === "error"), []);
  // Ein leeres Ausnahme-Gerüst ist absichtlich noch "unvollständig" – der Prüfer meldet die fehlenden Pflichtfelder
  const ex = scaffold(env.cockpitDir, "exception", { title: "leer" });
  const exLint = lintVault(new Vault(env.config).scan(true), { only: [ex.path] });
  assert.match(exLint.issues.map((i) => i.msg).join(), /requirement/);
  assert.throws(() => scaffold(env.cockpitDir, "risk", { title: "x", id: "INC-2026-001" }), /passt nicht/);
  assert.throws(() => scaffold(env.cockpitDir, "system", { title: "Test system Äöü" }), /Existiert bereits/);
  assert.throws(() => scaffold(env.cockpitDir, "risk", { title: "x", set: { "bad key": 1 } }), /Feldname/);
  const r = scaffold(env.cockpitDir, "incident", { title: "Mit Feldern", set: { systems: ["[[mes]]"], severity: "high" } });
  const fm = parseNote(fs.readFileSync(path.join(env.cockpitDir, r.path), "utf8")).fm;
  assert.deepEqual(fm.systems, ["[[mes]]"]);
  assert.equal(fm.severity, "high");
  assert.match(fm.id, /^INC-\d{4}-\d{3}$/);
  assert.match(setField("---\na: 1\n---\n", "b", "x: y"), /b: "x: y"/);
});

test("IOCs: Refang, Typen, interne IPs, Dateiendungen, Defang", () => {
  const text = `Mail von boss@evil-corp[.]biz, Link hxxps://login-micros0ft[.]com/auth?x=1, Anhang rechnung.pdf.exe und report.docx
  Hash 2C26B46B68FFC68FF99B453C1D30413413422D706483BFA0F98A5E886266E7AE, md5 d41d8cd98f00b204e9800998ecf8427e
  Quelle 198.51.100.7, intern 10.1.2.3, CVE-2024-3400, Technik T1566.001, example.com ignorieren`;
  const iocs = extractIocs(text);
  const has = (type, value) => iocs.some((i) => i.type === type && i.value === value);
  assert.ok(has("email", "boss@evil-corp.biz"));
  assert.ok(has("url", "https://login-micros0ft.com/auth?x=1"));
  assert.ok(has("domain", "login-micros0ft.com"));
  assert.ok(has("sha256", "2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae"));
  assert.ok(has("md5", "d41d8cd98f00b204e9800998ecf8427e"));
  assert.ok(has("ip", "198.51.100.7"));
  assert.ok(has("cve", "CVE-2024-3400"));
  assert.ok(has("mitre", "T1566.001"));
  assert.ok(!has("ip", "10.1.2.3"), "interne IP standardmäßig ausgeblendet");
  assert.ok(extractIocs(text, { includePrivate: true }).some((i) => i.value === "10.1.2.3"));
  assert.ok(!iocs.some((i) => /\.(exe|docx)$/.test(i.value) && i.type === "domain"), "Dateinamen sind keine Domains");
  assert.ok(!has("domain", "example.com"));
  assert.ok(!iocs.some((i) => i.type === "md5" && i.value.length === 64));
  assert.equal(defang("url", "https://a.b/c"), "hxxps://a[.]b/c");
  assert.equal(defang("ip", "1.2.3.4"), "1.2.3[.]4");
  assert.equal(refang("evil[.]com hxxp://x(.)y"), "evil.com http://x.y");
  assert.deepEqual(parseFrontmatterIocs(["user:A@B.DE", "ip:1.2.3.4"]).map((i) => i.type), ["email", "ip"]);
});

test("KQL: Parameter erkennen, ersetzen; Vorschläge aus IOCs", () => {
  const note = "x\n```kql\n// c\nlet lookback = 7d;\nlet suspiciousIp = \"1.1.1.1\"; // IP\nlet ips = dynamic([\"a\"]);\nlet t = (SigninLogs | take 1);\nSigninLogs\n| where x\n```";
  const q = extractQuery(note);
  const params = parseParams(q);
  assert.deepEqual(params.map((p) => p.name), ["lookback", "suspiciousIp", "ips"]);
  assert.equal(params[1].comment, "IP");
  const q2 = applyParams(q, { suspiciousIp: '"9.9.9.9"', lookback: "1d", unknown: "x", ips: "bad\nvalue" });
  assert.match(q2, /let suspiciousIp = "9\.9\.9\.9"; \/\/ IP/);
  assert.match(q2, /let lookback = 1d;/);
  assert.match(q2, /let ips = dynamic\(\["a"\]\);/, "Zeilenumbruch in Werten wird ignoriert");
  const s = suggestKql([{ type: "ip", value: "1.2.3.4" }, { type: "ip", value: "5.6.7.8" }], [
    { path: "a", title: "A", fm: { ioc_types: ["ip"] }, params: [{ name: "suspiciousIp", value: '"x"' }] },
    { path: "b", title: "B", fm: { ioc_types: ["ip"] }, params: [{ name: "iocIps", value: "dynamic([])" }] },
    { path: "c", title: "C", fm: { ioc_types: ["sha256"] }, params: [{ name: "hash", value: '""' }] },
  ]);
  assert.deepEqual(s.map((x) => x.path).sort(), ["a", "b"]);
  assert.equal(s.find((x) => x.path === "b").overrides.iocIps, 'dynamic(["1.2.3.4","5.6.7.8"])');
  assert.equal(s.find((x) => x.path === "a").overrides.suspiciousIp, '"1.2.3.4"');
});

test("Widgets: Validierung lehnt Fremdes ab, Auswertung filtert/zählt", () => {
  assert.ok(validateWidget({ id: "X Y", title: "t", type: "pie", source: "shell", script: "rm" }).length >= 4);
  const w = { id: "ausn", title: "A", type: "table", source: "notes", filter: [{ field: "type", op: "eq", value: "exception" }, { field: "valid_until", op: "within_days", value: 30 }], columns: ["title", "valid_until"], sort: "valid_until" };
  assert.deepEqual(validateWidget(w), []);
  const notes = [
    { fm: { type: "exception", valid_until: daysFromNow(10) }, path: "a", title: "A", type: "exception", folder: "57", mtime: 0, tasks: [] },
    { fm: { type: "exception", valid_until: daysFromNow(90) }, path: "b", title: "B", type: "exception", folder: "57", mtime: 0, tasks: [] },
  ];
  const r = evaluateWidget(w, { notes });
  assert.equal(r.total, 1);
  assert.equal(r.rows[0].cells[0], "A");
  const bars = evaluateWidget({ id: "b", title: "b", type: "bars", source: "register", groupBy: "residual_level" }, { register: { risks: [{ residual_level: "hoch" }, { residual_level: "hoch" }, { residual_level: "mittel" }] } });
  assert.deepEqual(bars.groups[0], { label: "hoch", n: 2 });
});

test("Meldefristen und Jetzt-wichtig", () => {
  const detected = new Date(Date.now() - 30 * 3600_000);
  const raw = `${iso(detected)} ${String(detected.getHours()).padStart(2, "0")}:${String(detected.getMinutes()).padStart(2, "0")}`;
  const clocks = reportingClocks({ reporting: "NIS2", detectedRaw: raw, status: "triage" });
  assert.equal(clocks.length, 2);
  assert.ok(clocks[0].remainingH < 0 && clocks[0].remainingH > -7, String(clocks[0].remainingH));
  assert.ok(clocks[1].remainingH > 40);
  assert.equal(reportingClocks({ reporting: "none" }).length, 0);
  assert.equal(reportingClocks({ reporting: "DSGVO", detected: "2026-01-01" })[0].note, "Uhrzeit fehlt – ab 00:00 gerechnet");
  const now = nowImportant({
    overview: { incidents: [{ id: "INC-1", title: "x", severity: "critical", status: "triage", reporting: "NIS2", detectedRaw: raw, path: "p" }],
      deadlines: { today: iso(new Date()), overdue: [], dueToday: [] }, exceptions: [], assessments: [], counts: { inbox: 0 }, lint: { errors: 2 } },
    register: { configured: true, risks: [{ id: "R-1", residual_level: "kritisch" }], hygiene: { reviewOverdue: 0, noOwner: 1 } },
    posture: { delta: { high: 3 } },
  });
  assert.equal(now[0].sev, "crit");
  assert.ok(now.some((i) => /kritischem Restrisiko/.test(i.text)));
  assert.ok(now.some((i) => /Formatfehler/.test(i.text)));
  assert.ok(now.some((i) => /neue High/.test(i.text)));
});

test("Command-Templates: Argumente, Platzhalter, Shell-Blöcke entfernt", () => {
  assert.deepEqual(splitArgs('a "b c" \'d\''), ["a", "b c", "d"]);
  assert.equal(expandTemplate("X $1 / $ARGUMENTS", '"eins zwei" drei'), 'X eins zwei / "eins zwei" drei');
  assert.match(expandTemplate("vorher !`rm -rf /` nachher", ""), /Shell-Block entfernt/);
  assert.equal(expandTemplate("ohne", "arg"), "ohne\n\narg");
});
