import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPolicy, parseRules, parseAddress, parseService, lintRules, toMarkdown, writeIntoNote } from "../lib/firewall.mjs";

const policy = loadPolicy();
const today = new Date("2026-12-16T12:00:00");
const checks = (r, id) => r.findings.filter((f) => f.rule === id).map((f) => `${f.check}:${f.severity}`);

const NOTE = `---
type: change
title: Test
kind: firewall
status: draft
---
# Change

## Regeln
| # | Quelle | Ziel | Port/Proto | Richtung | Begründung | Laufzeit | Owner |
|---|---|---|---|---|---|---|---|
| 1 | 10.1.2.0/24 | 10.9.0.5 | 443/tcp | intern | Fachanwendung greift auf die API zu | 2027-06-30 | Team API |
| 2 | any | 10.9.0.10 | 3389/tcp | ein | RDP | | |
| 3 | 10.0.0.0/8 | any | any | aus | alles | unbefristet | X |
| 4 | 203.0.113.0/24 | DMZ_WEB | tcp 80, 443 | ein | Partnerzugriff auf Webportal Bestellungen | 6 Monate | Vertrieb |
| 5 | 10.1.2.5 | 10.9.0.20 | 1000-5000/udp | intern | Medienstreaming zwischen Systemen | 01.01.2026 | Team B |
| 6 | 10.1.2.0/24 | 10.9.0.5 | 443/tcp | intern | Fachanwendung greift auf die API zu | 2027-06-30 | Team API |
| 7 | 10.1.300.1 | 10.9.0.5 | 22 | intern | Admin-Zugang Betrieb über Jumphost | 2027-01-31 | Ops |

## Rückfragen
`;

test("Parser: Markdown-Tabelle, CSV, Adressen, Dienste", () => {
  const rules = parseRules(NOTE);
  assert.equal(rules.length, 7);
  assert.equal(rules[3].service, "tcp 80, 443");
  const csv = parseRules("Quelle;Ziel;Port/Proto;Laufzeit\n10.0.0.1;10.0.0.2;53/udp, 53/tcp;2027-01-01");
  assert.equal(csv.length, 1); assert.equal(csv[0].expiry, "2027-01-01");
  assert.equal(parseAddress("0.0.0.0/0", policy).kind, "internet");
  assert.equal(parseAddress("10.1.2.0/23", policy).internal, true);
  assert.equal(parseAddress("203.0.113.5", policy).internal, false);
  assert.equal(parseAddress("10.0.0.1-10.0.0.20", policy).prefix, 27);
  assert.equal(parseAddress("NET_DMZ", policy).kind, "named");
  assert.equal(parseAddress("10.1.300.1", policy).kind, "invalid");
  assert.deepEqual(parseService("53/udp, 53/tcp").items.map((i) => i.proto), ["udp", "tcp"]);
  assert.deepEqual(parseService("tcp 8000-8010").items[0], { proto: "tcp", from: 8000, to: 8010, protoAssumed: false });
  assert.equal(parseService("any").items[0].proto, "any");
  assert.match(parseService("443/xyz").error, /nicht lesbar/);
});

test("Checks: saubere Regel, Admin aus Internet, any/any, Netze, Protokolle, Laufzeit, Dubletten, Syntax", () => {
  const r = lintRules(parseRules(NOTE), policy, { today });
  assert.deepEqual(checks(r, "1"), [], "Regel 1 ist sauber");
  const r2 = checks(r, "2");
  assert.ok(r2.includes("FW002:kritisch"), r2);      // RDP aus dem Internet
  assert.ok(r2.includes("FW007:mittel"));            // keine Laufzeit
  assert.ok(r2.includes("FW008:mittel"));            // kein Owner
  assert.ok(r2.includes("FW009:mittel"));            // Begründung zu knapp
  const r3 = checks(r, "3");
  assert.ok(r3.includes("FW001:hoch") && r3.includes("FW003:hoch") && r3.includes("FW004:mittel") && r3.some((x) => x.startsWith("FW007")), r3);
  const r4 = checks(r, "4");
  assert.ok(r4.includes("FW004:hoch"), "externes /24 zu groß");
  assert.ok(r4.includes("FW005:hoch"), "HTTP von extern");
  assert.ok(r4.includes("FW010:info"), "Objektname");
  assert.ok(!r4.some((x) => x.startsWith("FW007")), "6 Monate ist eine gültige Laufzeit");
  const r5 = checks(r, "5");
  assert.ok(r5.includes("FW006:mittel") && r5.includes("FW007:hoch"), r5);   // breiter Portbereich, abgelaufen
  assert.match(r.findings.find((f) => f.rule === "5" && f.check === "FW007").msg, /2026-01-01/, "Datum ohne UTC-Verschiebung");
  assert.ok(checks(r, "6").includes("FW011:niedrig"));
  const r7 = checks(r, "7");
  assert.ok(r7.includes("FW012:hoch") && r7.includes("FW012:info"), r7);    // ungültige IP, Protokoll angenommen
  assert.equal(r.verdict, "blockiert");
  assert.equal(r.findings[0].severity, "kritisch", "nach Schwere sortiert");
});

test("Ergebnis: ok, mit Auflagen; Markdown-Abschnitt ersetzbar", () => {
  const ok = lintRules(parseRules("Quelle;Ziel;Port/Proto;Begründung;Laufzeit;Owner\n10.1.2.5;10.9.0.5;443/tcp;Zugriff der Anwendung auf die API;2027-03-01;Team"), policy, { today });
  assert.equal(ok.verdict, "ok");
  const auflagen = lintRules(parseRules("Quelle;Ziel;Port/Proto;Begründung;Laufzeit;Owner\n10.1.2.5;10.9.0.5;443/tcp;Zugriff der Anwendung auf die API;;Team"), policy, { today });
  assert.equal(auflagen.verdict, "mit Auflagen");
  const md1 = toMarkdown(auflagen, today);
  const once = writeIntoNote(NOTE, md1);
  assert.ok(once.indexOf("fw-lint:start") < once.indexOf("## Rückfragen"), "vor den Rückfragen eingefügt");
  const twice = writeIntoNote(once, toMarkdown(ok, today));
  assert.equal(twice.match(/fw-lint:start/g).length, 1, "ersetzt statt doppelt");
  assert.match(twice, /Ergebnis: ok/);
  assert.equal(lintRules([], policy).verdict, "keine Regeln");
});
