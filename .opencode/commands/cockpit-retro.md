---
description: Wöchentliche Cockpit-Retro – aus Nutzung lernen und Verbesserungen vorschlagen (Commands, Vorlagen, Regeln, Widgets)
agent: vault-keeper
---
Cockpit-Retro (Zeitraum: $ARGUMENTS; Standard: letzte 14 Tage).

Signale sammeln (nur lesen):
1. **Kennzahlen deterministisch**: `node dashboard/cli.mjs retro-stats --days <n>` (Markdown) bzw. `--json`.
   Liefert Läufe, Erfolgs-, Rückgängig- und Nacharbeitsquote je Command, Lint-Fehler, offene Entscheidungen,
   wiederkehrende Argumente und Nacharbeit-Dateien. Diese Zahlen **unverändert übernehmen**, nicht selbst zählen.
2. Für mit ⚠ markierte Commands die Ursache verstehen: betroffene Job-Logs in `vault/Cockpit/_Logs/jobs/` lesen und
   bei Nacharbeit-Dateien `git -C vault log -p -2 -- <datei>` ansehen (was hat der Mensch korrigiert?).
3. **Tokenverbrauch** (Abschnitt in `retro-stats`): Commands mit hohem Median je Aufruf oder niedrigem Cache-Anteil
   ansehen. Typische Hebel: Command-Prompt kürzen, weniger Dateien „zur Sicherheit“ lesen, Suchindex
   (`node dashboard/cli.mjs search`) statt `rg` über den ganzen Vault, feste Ausgabeformate. Konkrete Änderungen vorschlagen.
4. Inbox-Einträge und Quick Captures: wiederkehrende Themen ohne passenden Command.

Ergebnis `vault/Cockpit/_Cockpit/retro/<YYYY>-KW<NN>.md` mit:
- Kennzahlen: Ausgabe von `retro-stats` unverändert einfügen
- **Vorschläge** (nummeriert, je mit Begründung aus den Signalen):
  - neue/angepasste Commands → vollständiger Dateiinhalt im Codeblock mit Zielpfad `.opencode/commands/<name>.md`
  - Ergänzungen für `AGENTS.md` (Regeln aus wiederholten Korrekturen) → exakter Textvorschlag
  - Vorlagen-Änderungen (`_Templates/`) → Diff-Vorschlag
  - Widgets → direkt als gültige Datei in `vault/Cockpit/_Cockpit/widget-proposals/retro-<n>.yaml` (mit `widget-check` prüfen)
- Du änderst **keine** Repo-Dateien (Commands, Agents, AGENTS.md). Umsetzung erfolgt durch den Menschen im Terminal,
  z. B. „opencode: übernimm Vorschlag 2 aus der Retro KW51“ – auf einem Git-Branch des Cockpit-Repos.
