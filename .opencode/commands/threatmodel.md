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
2. **Prüfung und Export per Code (Pflicht):** `node dashboard/cli.mjs tm-check "<pfad>"` – alle Fehler (✘: IDs,
   Referenzen, STRIDE, L/K, Controls) beheben, Warnungen bewerten. Dann `node dashboard/cli.mjs tm-export "<pfad>"` erzeugt
   `TM-<system>.cdx.json` mit geprüften Referenzen. Die JSON-Datei **nicht** selbst schreiben. Liegt
   `methodik/precogly-referenz.cdx.json` vor, Abweichungen der Struktur unter „Offene Punkte“ melden.
3. Zusammenfassung im Chat: Top-5-Threats, Risiko-Kandidaten, Detection-Lücken.
Detection-Lücken: `node dashboard/cli.mjs mitre-coverage` (deterministisch) statt eigener Abschätzung.
Risiken **nicht** automatisch anlegen – nur vorschlagen (`/risk-new …`).
