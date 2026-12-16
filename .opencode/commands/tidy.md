---
description: Altbestand im Vault aufräumen (Vorschlag zuerst) – Tags, Frontmatter, Duplikate, Verwaiste
agent: vault-keeper
---
Analysiere den Ordner `vault/$ARGUMENTS` (Altbestand, ggf. außerhalb von `Cockpit/`).

Liefere einen **Änderungsplan** und ändere noch **nichts**:
- uneinheitliche Tags (Vorschlag für Vereinheitlichung)
- Notizen ohne Frontmatter (Vorschlag für `type`, `tags`, `projekt`)
- mögliche Duplikate/Überschneidungen (Paare mit Begründung)
- verwaiste Notizen (keine ein-/ausgehenden Links) und mögliche Link-Ziele
- Inhalte, die ins Cockpit gehören (Risiken, offene Fristen, Incident-Notizen, KQL-Schnipsel)
- veraltete Inhalte (Hinweis, kein Löschvorschlag ohne Begründung)

Format: Tabelle **Datei | Vorschlag | Grund | Priorität**. Am Ende: „Soll ich Zeilen X–Y umsetzen?“
Wichtig: Der Vault sollte vor Umsetzung per Git gesichert sein – prüfe `git -C vault status` und weise ggf. darauf hin.
