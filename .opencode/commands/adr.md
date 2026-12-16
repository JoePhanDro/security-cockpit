---
description: Architecture Decision Record anlegen
agent: architect-reviewer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new adr --title "<Titel>" --id <reservierte ID>`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Lege einen ADR an zu: **$ARGUMENTS**
Nächste Nummer in `vault/Cockpit/30-ADRs/` ermitteln, Notiz nach `_Templates/adr.md`. Mindestens zwei Optionen
mit Vor-/Nachteilen und Security-Implikationen. Status `proposed`. Offene Punkte als Rückfragen am Ende.
