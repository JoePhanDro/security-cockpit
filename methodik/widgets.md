# Cockpit-Widgets (deklarativ)

Widgets sind **Daten, kein Code**: feste Typen, feste Quellen, eine kleine Filtersprache. Aktive Widgets stehen in
`vault/Cockpit/_Cockpit/widgets.yaml`, Vorschläge in `vault/Cockpit/_Cockpit/widget-proposals/*.yaml`.
Übernommen wird ein Vorschlag nur durch den Menschen im Dashboard (Vorschau → „Übernehmen“).

```yaml
widget:
  id: ausnahmen-60-tage          # a-z0-9-, eindeutig
  title: Ausnahmen, die in 60 Tagen ablaufen
  description: optional, 1 Satz
  type: table                    # counter | list | table | bars
  source: notes                  # notes | register | posture
  filter:                        # alle Bedingungen müssen gelten (UND)
    - { field: type, op: eq, value: exception }
    - { field: status, op: eq, value: genehmigt }
    - { field: valid_until, op: within_days, value: 60 }
  columns: [title, valid_until, owner]   # list/table, max. 8
  groupBy: status                # nur bars
  sort: valid_until
  order: asc                     # asc | desc
  limit: 10                      # 1–50
```

Operatoren: `eq ne in nin contains exists missing lt lte gt gte within_days overdue older_than_days`
(`in`/`nin` mit Liste als `value`; Datumsoperatoren erwarten `YYYY-MM-DD`-Felder).

Quellen und Felder:
- `notes`: alle Frontmatter-Felder der Notizen unter `Cockpit/` + `path, title, type, folder, modified, openTasks`
- `register`: Zeilen des Excel-Registers (`id, title, owner, status, review_date, level, score, residual_level, residual_score, system, treatment …`)
- `posture`: Defender-for-Cloud-Scopes (`scope, Critical, High, Medium, Low, highCritical, secureScore`)

Welche Felder es tatsächlich gibt: `node dashboard/cli.mjs widget-fields`. Vorschläge prüfen: `node dashboard/cli.mjs widget-check`.
