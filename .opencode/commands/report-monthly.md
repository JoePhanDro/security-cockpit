---
description: Monatsbericht Security/GRC aus deterministischen Kennzahlen (Register, Incidents, Assessments, Ausnahmen, Posture)
agent: risk-analyst
---
Erstelle den Monatsbericht für **$ARGUMENTS** (Format YYYY-MM; leer = aktueller Monat).

1. Kennzahlen holen: `node dashboard/cli.mjs report-data --month <YYYY-MM>` – **nur diese Zahlen verwenden**, nichts schätzen.
2. Bei Bedarf Details aus den verlinkten Notizen lesen (Incidents, Assessments, Ausnahmen).
3. Datei `vault/Cockpit/10-Daily/Bericht-<YYYY-MM>.md` mit Frontmatter `type: report`:
   - **Management-Zusammenfassung** (max. 6 Sätze, Lage + Trend + Top-3-Handlungsbedarf)
   - Risikolage (Restrisiko-Verteilung, Top-5 Restrisiken, fällige Reviews, Hygiene)
   - Incidents des Monats (Tabelle, Meldepflichten)
   - Risk Assessments (Status, freigegeben/exportiert)
   - Ausnahmen (aktiv, laufen in 60 Tagen ab, abgelaufen)
   - Cloud-Posture (High/Critical Anfang→Ende, Secure Score, Top-Empfehlungen)
   - Ausblick / Entscheidungsbedarf
4. Fehlt eine Datenquelle (z. B. Register nicht konfiguriert, keine Posture-Snapshots), das im Bericht offen benennen.
