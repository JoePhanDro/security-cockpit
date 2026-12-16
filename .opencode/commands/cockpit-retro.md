---
description: Wöchentliche Cockpit-Retro – aus Nutzung lernen und Verbesserungen vorschlagen (Commands, Vorlagen, Regeln, Widgets)
agent: vault-keeper
---
Cockpit-Retro (Zeitraum: $ARGUMENTS; Standard: letzte 14 Tage).

Signale sammeln (nur lesen):
1. Job-Logs `vault/Cockpit/_Logs/jobs/*.md`: Häufigkeit je Command, Fehlschläge/Timeouts, Abschnitte
   „Rückgängig gemacht“ (= Ergebnis war unbrauchbar), „Offene Entscheidungen“, wiederkehrende Freitext-Argumente.
2. Nacharbeit: `git -C vault log --since=<zeitraum> --name-only --format='%h %ad %s' --date=short -- Cockpit` – Dateien,
   die kurz nach einem Cockpit-Job vom Menschen erneut geändert wurden (Commit-Text ohne „cockpit:“), deuten auf
   Korrekturen hin. Bei Bedarf `git -C vault diff <a> <b> -- <datei>` ansehen, um das Muster zu verstehen.
3. Inbox-Einträge und Quick Captures: wiederkehrende Themen ohne passenden Command.

Ergebnis `vault/Cockpit/_Cockpit/retro/<YYYY>-KW<NN>.md` mit:
- Kennzahlen (Jobs, Erfolgsquote, Rückgängig-Quote je Command)
- **Vorschläge** (nummeriert, je mit Begründung aus den Signalen):
  - neue/angepasste Commands → vollständiger Dateiinhalt im Codeblock mit Zielpfad `.opencode/commands/<name>.md`
  - Ergänzungen für `AGENTS.md` (Regeln aus wiederholten Korrekturen) → exakter Textvorschlag
  - Vorlagen-Änderungen (`_Templates/`) → Diff-Vorschlag
  - Widgets → direkt als gültige Datei in `vault/Cockpit/_Cockpit/widget-proposals/retro-<n>.yaml` (mit `widget-check` prüfen)
- Du änderst **keine** Repo-Dateien (Commands, Agents, AGENTS.md). Umsetzung erfolgt durch den Menschen im Terminal,
  z. B. „opencode: übernimm Vorschlag 2 aus der Retro KW51“ – auf einem Git-Branch des Cockpit-Repos.
