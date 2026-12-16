---
description: Excel-Spaltenmapping für den Risikoregister-Export erstellen/prüfen
agent: risk-analyst
---
Erstelle bzw. prüfe `methodik/excel-mapping.json` für das Register **$ARGUMENTS** (Pfad zur .xlsx; sonst aus
`cockpit.config.json` → `riskAssessment.registerPath`).

1. `python3 scripts/ra_export.py --inspect "<pfad>"` ausführen und Blätter, Kopfzeilen, Beispielwerte, Validierungen lesen.
2. Auf Basis von `methodik/excel-mapping.example.json` ein Mapping vorschlagen: jede Registerspalte → Feld aus dem
   risks.json-Schema (`methodik/risk-assessment.md`) oder `$id`/`$today`/`{"value": …}`/`{"template": …}`.
   Auswahllisten (Datenvalidierung) beachten: Werte über `map` auf die erlaubten Begriffe abbilden
   (z. B. Behandlungsoptionen, Niveaus, Skalenbezeichnungen statt Zahlen, falls das Register Text erwartet).
3. ID-Schema aus den Beispielwerten ableiten (`id.pattern`/`id.format`).
4. Datei schreiben, Unklarheiten unter „Offene Entscheidungen“ auflisten. Warnungen aus `--inspect`
   (Diagramme → Staging-Modus) deutlich nennen.
