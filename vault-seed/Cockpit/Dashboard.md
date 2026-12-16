---
type: dashboard
tags: [cockpit]
---
# 🛡️ Cockpit (Dataview)

> Die Obsidian-Ansicht des Cockpits. Das Web-Dashboard zeigt dieselben Daten und startet zusätzlich opencode-Aktionen.

## ⏰ Fristen (überfällig & 14 Tage)
```dataview
TABLE WITHOUT ID file.link AS Notiz, type AS Typ, choice(due, due, review_date) AS Frist
FROM "Cockpit"
WHERE (due AND due <= date(today) + dur(14 days)) OR (review_date AND review_date <= date(today) + dur(14 days))
WHERE status != "closed" AND status != "done"
SORT choice(due, due, review_date) ASC
```

```dataview
TASK
FROM "Cockpit"
WHERE !completed AND due AND due <= date(today) + dur(14 days)
SORT due ASC
```

## 🚨 Offene Incidents
```dataview
TABLE WITHOUT ID file.link AS Incident, severity AS Severity, status AS Status, owner AS Owner, detected AS Erkannt
FROM "Cockpit/55-Incidents"
WHERE type = "incident" AND status != "closed"
SORT choice(severity = "critical", 0, choice(severity = "high", 1, choice(severity = "medium", 2, 3))) ASC
```

## ⚖️ Risiken (ISO/IEC 27005) – nach Risikoniveau
```dataview
TABLE WITHOUT ID file.link AS Risiko, score AS Score, residual_score AS Rest, treatment AS Behandlung, owner AS Owner, status AS Status, review_date AS Review
FROM "Cockpit/60-Risks"
WHERE type = "risk" AND status != "closed"
SORT score DESC
```

## 🧭 Threat Models
```dataview
TABLE WITHOUT ID file.link AS Modell, system AS System, status AS Status, version AS Version, review_date AS Review
FROM "Cockpit/65-ThreatModels"
WHERE type = "threatmodel"
```

## 🔎 KQL-Library
```dataview
TABLE WITHOUT ID file.link AS Query, product AS Produkt, tables AS Tabellen, mitre AS MITRE, status AS Status
FROM "Cockpit/70-KQL"
WHERE type = "kql"
SORT status DESC, file.name ASC
```

## 📥 Inbox
```dataview
LIST FROM "Cockpit/00-Inbox" SORT file.ctime DESC
```
