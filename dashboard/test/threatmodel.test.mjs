import { test } from "node:test";
import assert from "node:assert/strict";
import { parseThreatModel, checkThreatModel, toTmBom, validateTmBom, mitreCoverage } from "../lib/threatmodel.mjs";

const TM = `---
type: threatmodel
system: Kundenportal
status: draft
---
# Threat Model

## Elemente
| ID | Typ | Name | Beschreibung | Trust Zone |
|---|---|---|---|---|
| TB-1 | Trust Boundary | Internet | | |
| TB-2 | Trust Boundary | Azure | | |
| E-1 | External Entity | Kunde | Browser | TB-1 |
| P-1 | Prozess | App Service | Web-App | TB-2 |
| D-1 | Datenspeicher | SQL DB | Kundendaten | TB-2 |

## Datenflüsse
| ID | Von → Nach | Protokoll | AuthN | Verschlüsselung | Daten | kreuzt TB |
|---|---|---|---|---|---|---|
| F-1 | E-1 → P-1 | HTTPS | OIDC | TLS 1.2+ | Login, Bestellungen | TB-1, TB-2 |
| F-2 | P-1 → D-1 | TDS | Managed Identity | TLS | Kundendaten | |
| F-3 | P-1 → E-9 | HTTP | | keine | Newsletter | TB-1 |

## Threats
| ID | STRIDE | Elemente | Szenario | MITRE | L | K | Niveau | Controls |
|---|---|---|---|---|---|---|---|---|
| T-1 | S | E-1, F-1 | Credential Stuffing gegen Login | T1110.004 | 4 | 4 | hoch | C-1 |
| T-2 | Information Disclosure | D-1 | Abfluss Kundendaten über SQL-Injection | T1190 | 3 | 4 | hoch | |
| T-3 | E | E-1 | Rechteausweitung | T1078 | 2 | 2 | kritisch | C-9 |
| T-4 | X | P-1 | unklar | foo | 7 | 1 | | |

## Controls
| ID | Control | Status | adressiert | Owner | Frist |
|---|---|---|---|---|---|
| C-1 | MFA + Bot-Schutz | geplant | T-1 | IAM | 2027-03-01 |
| C-2 | WAF | vorhanden | T-7 | Netz | |
`;

test("Threat Model: Parser und Prüfung", () => {
  const m = parseThreatModel(TM);
  assert.equal(m.system, "Kundenportal");
  assert.deepEqual(m.flows[0].crosses, ["TB-1", "TB-2"]);
  assert.deepEqual(m.threats[1].stride, ["I"]);
  const c = checkThreatModel(m);
  const msgs = c.issues.map((i) => `${i.where}: ${i.msg}`).join("\n");
  assert.match(msgs, /F-3: E-9 existiert nicht/);
  assert.match(msgs, /F-3: Fluss über Trust Boundary ohne erkennbare Verschlüsselung/);
  assert.match(msgs, /T-3: Elevation of Privilege ist für E-1 \(external-entity\) untypisch/);
  assert.match(msgs, /T-3: Niveau „kritisch“ passt nicht/);
  assert.match(msgs, /T-3: Control C-9 existiert nicht/);
  assert.match(msgs, /T-4: STRIDE-Kategorie „X“ nicht erkannt/);
  assert.match(msgs, /T-4: MITRE „FOO“ hat falsches Format/);
  assert.match(msgs, /T-4: L muss 1–5 sein/);
  assert.match(msgs, /C-2: adressiert T-7/);
  assert.doesNotMatch(msgs, /^T-1:/m, "T-1 ist sauber");
  assert.deepEqual(c.riskCandidates.map((r) => r.id), ["T-2"], "T-2: 12 ohne Control");
});

test("TM-BOM: Export nur ohne Referenzfehler, eindeutige und auflösbare bom-refs", () => {
  const fixed = TM.replace("| F-3 | P-1 → E-9 | HTTP | | keine | Newsletter | TB-1 |\n", "").replace(/\| T-3 .*\n/, "").replace(/\| T-4 .*\n/, "").replace("| C-2 | WAF | vorhanden | T-7 | Netz | |", "| C-2 | WAF | vorhanden | T-2 | Netz | |");
  const m = parseThreatModel(fixed);
  assert.equal(checkThreatModel(m).errors, 0, JSON.stringify(checkThreatModel(m).issues));
  const { bom, problems } = toTmBom(m, { now: new Date("2026-12-16T10:00:00Z") });
  assert.deepEqual(problems, []);
  assert.equal(bom.specFormat, "CycloneDX");
  assert.match(bom.specVersion, /^2\./);
  assert.match(bom.serialNumber, /^urn:uuid:[0-9a-f-]{36}$/);
  assert.equal(bom.blueprints[0].dataFlows[0].source, "kundenportal:E-1");
  assert.deepEqual(bom.threats.find((t) => t.name === "T-2").controls, ["kundenportal:C-2"], "Control-Zuordnung aus der Controls-Tabelle");
  const broken = structuredClone(bom);
  broken.threats[0].affects.push("kundenportal:X-1");
  broken.controls.push({ ...broken.controls[0] });
  const p = validateTmBom(broken).join("\n");
  assert.match(p, /nicht auflösbar/);
  assert.match(p, /bom-ref doppelt/);
});

test("MITRE-Abdeckung: exakt, Haupttechnik, Entwurf, Lücke", () => {
  const m = { path: "65-ThreatModels/TM-kp.md", ...parseThreatModel(TM) };
  const kql = [
    { path: "70-KQL/a.md", title: "Valid Accounts", fm: { mitre: ["T1078"], status: "production" } },
    { path: "70-KQL/b.md", title: "Brute Force", fm: { mitre: ["T1110"], status: "tested" } },
  ];
  const r = mitreCoverage([m], kql);
  const by = Object.fromEntries(r.rows.map((x) => [x.technique, x.coverage]));
  assert.equal(by.T1078, "abgedeckt");
  assert.equal(by["T1110.004"], "teilweise");
  assert.equal(by.T1190, "lücke");
  assert.equal(r.rows[0].coverage, "lücke", "Lücken zuerst");
  const draft = mitreCoverage([m], [{ path: "c", title: "c", fm: { mitre: ["T1190"], status: "draft" } }]);
  assert.equal(draft.rows.find((x) => x.technique === "T1190").coverage, "entwurf");
});
