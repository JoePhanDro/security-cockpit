import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeEnv, note } from "./helpers.mjs";
import { loadConfig, parseRequirements, buildIndex, findRequirements, checkReferences, coverage, indexIds } from "../lib/mindeststandard.mjs";
import { Vault } from "../lib/vault.mjs";
import { lintVault } from "../lib/schema.mjs";

const cfg = loadConfig();
const TEXT = `---
source: Mindeststandard.pdf
---
# Quelle: Mindeststandard.pdf

## [Seite 1]
Inhalt
MS-4.1 Authentisierung ........................ 3
MS-6.1 Patchmanagement ........................ 5

## [Seite 3]
**MS-4.1** Authentisierung administrativer Zugänge
Administrative Zugänge MÜSSEN mit Multi-Faktor-Authentisierung geschützt werden.
MS-4.2: Passwortrichtlinie
Passwörter sollten mindestens 14 Zeichen lang sein.

## [Seite 5]
MS_6.1 - Patchmanagement
Sicherheitsupdates SOLLEN innerhalb von 30 Tagen eingespielt werden.
7.2 Protokollierung von Zugriffen
Zugriffe können protokolliert werden.
Seite 5 von 9
`;

test("Index: IDs, Seiten, Verbindlichkeit, Inhaltsverzeichnis ignoriert", () => {
  const reqs = parseRequirements(TEXT, cfg, "mindeststandard");
  const by = Object.fromEntries(reqs.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(by).sort(), ["7.2", "MS-4.1", "MS-4.2", "MS-6.1"]);
  assert.equal(by["MS-4.1"].page, 3, "Eintrag mit Text gewinnt gegen Inhaltsverzeichnis");
  assert.equal(by["MS-4.1"].level, "muss");
  assert.equal(by["MS-4.2"].level, "soll", "kleingeschriebenes „sollten“ im zweiten Durchgang");
  assert.equal(by["MS-6.1"].level, "soll");
  assert.equal(by["7.2"].level, "kann");
  assert.doesNotMatch(by["7.2"].text, /Seite 5 von 9/);
});

test("Index bauen, suchen, Referenzen prüfen, Abdeckung, Lint-Warnung", (t) => {
  const env = makeEnv({ files: {
    "57-Ausnahmen/EX-2026-001-a.md": note({ type: "exception", id: "EX-2026-001", title: "A", requirement: "MS-4.1", status: "genehmigt", valid_until: "2027-01-01" }),
    "57-Ausnahmen/EX-2026-002-b.md": note({ type: "exception", id: "EX-2026-002", title: "B", requirement: "MS-9.9", status: "beantragt", valid_until: "2027-01-01" }),
    "20-Projekte/portal/anforderungen.md": note({ type: "requirements", project: "Portal", status: "entwurf" }, "## Anforderungen\n| Ref | Anforderung | Gilt weil | Nachweis | Status |\n|---|---|---|---|---|\n| MS-4.1 | MFA | Admin | | erfüllt |\n| MS-6.1 | Patch | Server | | Ausnahme [[EX-2026-001]] |\n| MS-8.8 | ? | | | offen |"),
  } });
  t.after(env.cleanup);
  const dir = path.join(env.dir, "text");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "Mindeststandard.pdf.md"), TEXT);
  fs.writeFileSync(path.join(dir, "ISO-27005.pdf.md"), "MS-1.1 gehört nicht dazu\n");
  const out = path.join(dir, "requirements.json");
  const idx = buildIndex({ cfg, dir, out });
  assert.equal(idx.count, 4, "nur Dateien mit „mindeststandard“ im Namen");
  assert.equal(findRequirements(idx, "ms-4.1")[0].id, "MS-4.1");
  assert.equal(findRequirements(idx, "Patchmanagement")[0].id, "MS-6.1");
  const notes = new Vault(env.config).scan(true);
  const refs = checkReferences(idx, env.cockpitDir, notes);
  assert.deepEqual(refs.unknown.map((u) => u.ref).sort(), ["MS-8.8", "MS-9.9"]);
  const cv = coverage(idx, env.cockpitDir, notes);
  const row = (id) => cv.rows.find((r) => r.id === id);
  assert.equal(row("MS-4.1").cells.Portal, "erfüllt");
  assert.equal(row("MS-6.1").cells.Portal, "ausnahme");
  assert.equal(row("MS-8.8").known, false);
  const lint = lintVault(notes, { msIds: indexIds(idx) });
  assert.ok(lint.issues.some((i) => i.path.includes("EX-2026-002") && /MS-9\.9/.test(i.msg)));
  assert.ok(!lint.issues.some((i) => i.path.includes("EX-2026-001") && /Index/.test(i.msg)));
  assert.throws(() => buildIndex({ cfg, dir: path.join(env.dir, "leer"), out }), /Kein extrahierter Mindeststandard/);
});
