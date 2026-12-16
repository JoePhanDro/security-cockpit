import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv, note } from "./helpers.mjs";
import { VaultSearch, tokenize, snippet } from "../lib/search.mjs";

test("Tokenizer: Umlaute, Stemming, IDs und Spaltennamen zusätzlich als Ganzes", () => {
  const t = tokenize("Verschlüsselung der Datenbanken für R-2026-004 und SigninLogs.UserPrincipalName");
  assert.ok(t.includes("verschlussel"));
  assert.ok(t.includes("datenbank"));
  assert.ok(t.includes("r-2026-004") && t.includes("2026"));
  assert.ok(t.includes("signinlogs.userprincipalname") && t.includes("signinlog"));
  assert.ok(!t.includes("der") && !t.includes("fur"));
  assert.deepEqual(tokenize("verschlüsseln"), tokenize("Verschlüsselung"));
});

test("BM25: Relevanz, Komposita, Filter, Snippet, inkrementell, Notizen außerhalb von Cockpit", (t) => {
  const env = makeEnv({ files: {
    "60-Risks/R-2026-050-backup.md": note({ type: "risk", id: "R-2026-050", title: "Backup ungetestet" }, "# Backup ungetestet\n\n## Ursache\nDie Wiederherstellung des Backup-Servers wurde nie getestet.\n\n## Maßnahmen\nRestore-Test quartalsweise."),
    "50-Changes/fw-mes.md": note({ type: "change", title: "Firewallregeln MES" }, "# Firewallregeln MES\n\nNeue Firewallregel für MES-Server zu SQL."),
    "00-Inbox/zufall.md": note({ type: "idea", title: "Kaffee" }, "Backup erwähnt, sonst Kaffee."),
  } });
  t.after(env.cleanup);
  fs.mkdirSync(path.join(env.vaultRoot, "Privat"), { recursive: true });
  fs.writeFileSync(path.join(env.vaultRoot, "Privat", "notiz.md"), "# Notiz\nWiederherstellung des Laptops getestet.");
  const vs = new VaultSearch(env.config, { file: path.join(env.dir, "idx.json") });
  let hits = vs.search("Backup Wiederherstellung getestet");
  assert.equal(hits[0].path, "Cockpit/60-Risks/R-2026-050-backup.md");
  assert.equal(hits[0].heading, "Ursache");
  assert.match(hits[0].snippet, /Wiederherstellung des Backup-Servers/);
  assert.ok(hits.some((h) => h.path === "Privat/notiz.md"), "ganzer Vault indexiert");
  const fw = vs.search("firewall");
  assert.ok(fw.some((h) => h.path === "Cockpit/50-Changes/fw-mes.md"), "Kompositum Firewallregel gefunden");
  assert.equal(fw[0].path, "Cockpit/00-Inbox/2026-12-15-idee-beispiel.md", "exakter Treffer („Firewall-Regeln“) vor Kompositum");
  assert.equal(vs.search("R-2026-050")[0].path, "Cockpit/60-Risks/R-2026-050-backup.md");
  assert.deepEqual(vs.search("Backup", { type: "idea" }).map((h) => h.path), ["Cockpit/00-Inbox/zufall.md"]);
  assert.ok(vs.search("Backup", { prefix: "Cockpit/60-Risks" }).every((h) => h.path.startsWith("Cockpit/60-Risks")));
  assert.ok(fs.existsSync(path.join(env.dir, "idx.json")));
  assert.ok(vs.search("Backup").filter((h) => h.path.endsWith("backup.md")).length <= 2, "max. zwei Abschnitte je Datei");
  // inkrementell: neue Datei, gelöschte Datei; zweite Instanz lädt den gespeicherten Index
  fs.writeFileSync(path.join(env.cockpitDir, "00-Inbox", "neu.md"), note({ type: "idea", title: "Quantenkryptografie" }, "PQC-Migration planen"));
  fs.unlinkSync(path.join(env.cockpitDir, "00-Inbox", "zufall.md"));
  assert.equal(vs.refresh(true), 2);
  const vs2 = new VaultSearch(env.config, { file: path.join(env.dir, "idx.json") });
  assert.equal(vs2.refresh(true), 0, "nichts neu einzulesen");
  assert.equal(vs2.search("Quantenkryptografie")[0].path, "Cockpit/00-Inbox/neu.md");
  assert.equal(vs2.search("Kaffee").length, 0);
  assert.equal(snippet("a\nb Backup c\nd", ["backup"]).startsWith("a · b Backup c") || snippet("a\nb Backup c\nd", ["backup"]).startsWith("b Backup c"), true);
});
