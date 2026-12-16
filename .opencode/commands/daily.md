---
description: Tagesnotiz anlegen/aktualisieren mit Fristen, offenen Incidents, Risiko-Reviews und Inbox-Stand
agent: vault-keeper
---
Erstelle oder aktualisiere die Tagesnotiz `vault/Cockpit/10-Daily/<heute YYYY-MM-DD>.md` (Template `_Templates/daily.md`).

Sammle dafür aus `vault/Cockpit/`:
1. **Überfällig / heute / diese Woche**: alle `due:`- und `review_date:`-Felder sowie offene Tasks `- [ ] … 📅 YYYY-MM-DD`.
2. **Offene Incidents** (`type: incident`, `status` ≠ `closed`) mit Severity.
3. **Risiken** mit `review_date` in den nächsten 14 Tagen und Risiken `kritisch`/`hoch` ohne Maßnahme.
4. **Inbox**: Anzahl unsortierter Notizen in `00-Inbox/`.
5. Offene To-dos der gestrigen Tagesnotiz übernehmen (als Link, nicht kopieren).

Bestehende Inhalte der heutigen Notiz nicht löschen, nur den Abschnitt `## Überblick (Cockpit)` ersetzen.
Zusätzliche Hinweise des Nutzers: $ARGUMENTS
