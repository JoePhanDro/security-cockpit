---
description: Architektur-/Security-Review eines Designs, Dokuments oder IaC-Verzeichnisses
agent: architect-reviewer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new review --title "<Titel>"`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Führe ein Security-Review durch für: **$ARGUMENTS** (Notiz, Datei oder Verzeichnis).
Ablage in `vault/Cockpit/40-Reviews/review-<thema>-<datum>.md` nach `_Templates/review.md`.
Findings nach Schweregrad sortiert, mit Empfehlung und Annex-A-Bezug. Findings mit relevantem Restrisiko als
Risiko-Kandidaten auflisten, Bedarf für ein Threat Model explizit benennen.
