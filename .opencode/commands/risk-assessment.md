---
description: Risk Assessment nach ISO/IEC 27005 mit Mindeststandard-Abgleich → risks.json + report.md
agent: risk-analyst
pre: ra-map
---
Führe das Risk Assessment **$1** durch (Ordner `vault/Cockpit/62-Assessments/$1*/`). Zusatzhinweise: $ARGUMENTS

Verbindlich: `methodik/risk-assessment.md` (Ablauf + Schema), `methodik/risk-methodik.md` (Skalen, Kriterien).

Quellen:
- Eingänge: **zuerst `_extract/_feststellungen.md`** im RA-Ordner. Das Cockpit hat vorab jedes Eingangsdokument in
  Ausschnitte zerlegt und je Ausschnitt Kontext, Assets, Bedrohungen, Maßnahmen, Lücken und Belege zusammengefasst
  (kleine Dokumente stehen im Wortlaut). Damit arbeiten.
  Volltexte (`_extract/*.md`) **nicht komplett lesen**. Für Details gezielt:
  `node dashboard/cli.mjs ra-chunk $1 <ausschnitt-id>` oder `rg -n -C3 "<begriff>" <RA-Ordner>/_extract/`.
  Im Report Belege mit Ausschnitt-ID und Seite angeben. Fehlt `_feststellungen.md`, brich ab und melde es.
- ISO/IEC 27005: `methodik/quellen/_text/` (gezielt mit grep durchsuchen).
- Mindeststandard: Index per `node dashboard/cli.mjs ms-find "<Thema|ID>"` (IDs, Titel, Seite, muss/soll/kann);
  Volltext nur gezielt in `methodik/quellen/_text/`. Nach dem Schreiben `node dashboard/cli.mjs ms-check` – nur IDs aus dem Index.

Bestehende Risiken: Lies das führende Register mit `node dashboard/cli.mjs register` (nur lesend). Deckt ein bestehendes
Register-Risiko denselben Sachverhalt ab, lege kein neues an, sondern führe es unter `related_register_ids` auf
(im Bericht als „bereits im Register: R-…, ggf. Neubewertung empfehlen“).

Ergebnis im RA-Ordner:
1. `risks.json` exakt nach Schema; existiert die Datei bereits, überarbeite sie und **erhalte** `approved`/`export`
   bestehender Risiken (gleicher `key`). Danach `jq empty risks.json`.
2. `report.md`: Management-Zusammenfassung (5 Sätze), Scope & Annahmen, Mindeststandard-Abdeckung (Tabelle),
   Risikoübersicht (Tabelle ID | Titel | L | K | Niveau | Behandlung), Details je Risiko, offene Fragen, Quellenverzeichnis.
3. `assessment.md`: Frontmatter `status: bewertet` setzen, sonst nichts ändern.

Keine Risiken in `60-Risks/` anlegen und nichts ins Excel schreiben – das passiert nach Freigabe im Dashboard.
