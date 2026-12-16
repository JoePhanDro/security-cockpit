---
description: Inbox sortieren – einordnen, Frontmatter ergänzen, verlinken, Fristen/Risiken/Ideen erkennen
agent: vault-keeper
---
Bearbeite alle Notizen in `vault/Cockpit/00-Inbox/` (oder nur: $ARGUMENTS).

Für jede Notiz:
1. Art bestimmen (idea, project, risk, incident, kql, adr, review, change, note) und Zielordner wählen.
2. Frontmatter gemäß Template ergänzen, sprechenden Dateinamen vergeben.
3. Passende `[[Links]]` zu bestehenden Projekten/Risiken/Incidents setzen.
4. Erkannte Fristen als Task mit `📅` oder `due:` übernehmen.
5. Ist es ein Risiko/Incident/KQL-Wunsch: entsprechende Notiz nach Template anlegen und Quelle verlinken.

Gib zuerst eine Tabelle **Datei | erkannte Art | Ziel | Aktionen** aus. Führe die Verschiebungen dann durch
(nur innerhalb von `vault/Cockpit/`). Unklare Fälle bleiben in der Inbox mit Tag `#klären`.
