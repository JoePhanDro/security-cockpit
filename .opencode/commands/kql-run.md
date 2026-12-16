---
description: KQL aus der Library ausführen (Advanced Hunting oder Log Analytics, read-only) und Ergebnis auswerten
agent: kql-engineer
---
Führe die Query aus der Notiz **$1** aus. Weitere Angaben (Parameter, Zeitraum, Fokus der Auswertung): $ARGUMENTS

1. Parameter als `--set name=wert` übergeben (Strings inkl. Anführungszeichen, z. B. `--set 'targetUser="max@firma.tld"'`).
2. Ausführen: `scripts/kql-run.sh "vault/Cockpit/<notiz>" [--timespan P7D] [--set …]` (läuft über `az` gegen den
   Sentinel-Workspace). Fehlen Tabellen, mit `node dashboard/cli.mjs kql-tables` prüfen, was im Workspace vorhanden ist.
3. Ergebnis auswerten: Auffälligkeiten, Häufungen, nächste Hunting-Schritte. Rohdaten nicht vollständig wiederholen.
4. Bei Erfolg `tested: <heute>` in der Notiz setzen; bei Fehlern Ursache (Tabelle/Spalte/Engine/Berechtigung) analysieren.
Hinweis: Im Dashboard können Queries auch direkt ohne LLM ausgeführt werden (KQL-Library → „ausführen“).
