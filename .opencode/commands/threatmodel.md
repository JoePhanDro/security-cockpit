---
description: Threat Model erstellen/aktualisieren (DFD, STRIDE, MITRE) + Precogly-Export (TM-BOM)
agent: threat-modeler
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new threatmodel --title "<Titel>"` (Titel = Systemname)
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Erstelle oder aktualisiere das Threat Model für: **$ARGUMENTS**

Quellen: Angaben des Nutzers, Notizen in `vault/Cockpit/20-Projekte/`, `40-Reviews/`, `30-ADRs/`, `90-Kontext/`,
ggf. IaC-Dateien, die der Nutzer nennt.

Ergebnis:
1. `vault/Cockpit/65-ThreatModels/TM-<system>.md` nach `_Templates/threatmodel.md` (Scope, Annahmen, Mermaid-DFD,
   Elemente, Threats, Controls, Risiko-Kandidaten, Detection-Lücken, offene Punkte).
2. `vault/Cockpit/65-ThreatModels/TM-<system>.cdx.json` gemäß `methodik/tmbom-hinweise.md`; mit `jq empty` prüfen.
3. Zusammenfassung im Chat: Top-5-Threats, Risiko-Kandidaten, Detection-Lücken.
Risiken **nicht** automatisch anlegen – nur vorschlagen (`/risk-new …`).
