---
description: Alle Fristen und Reviews auflisten (überfällig, 7 Tage, 30 Tage)
agent: vault-keeper
---
Durchsuche `vault/Cockpit/` nach `due:`, `review_date:` und offenen Tasks `- [ ] … 📅 YYYY-MM-DD`
(auch Dataview-Inline `due:: YYYY-MM-DD`). Ausgabe als drei Tabellen: **überfällig**, **nächste 7 Tage**,
**nächste 30 Tage** mit Spalten Datum | Was | Notiz (`[[Link]]`) | Typ. Nichts ändern. Filter: $ARGUMENTS
