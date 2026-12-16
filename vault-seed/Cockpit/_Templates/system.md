---
type: system
title: 
owner: 
it_owner: 
criticality: mittel        # niedrig | mittel | hoch | kritisch
protection_need: { c: normal, i: normal, a: normal }   # normal | hoch | sehr hoch (BSI-Schutzbedarf)
data_classes: []           # z. B. [personenbezogen, vertraulich, Produktionsdaten]
hosting: []                # z. B. [azure, aws, on-prem, saas]
azure_subscriptions: []    # Subscription-IDs (für den Posture-Feed)
aws_accounts: []           # AWS-Account-IDs (für den Posture-Feed)
interfaces: []             # [[andere-systeme]]
register_ids: []           # IDs im Excel-Risikoregister
status: produktiv          # geplant | aufbau | produktiv | abkündigung
review_date: 
tags: [system]
---
# {{title}}

## Zweck & Nutzer

## Architektur (Kurzfassung)
<!-- Komponenten, Netzzonen, Identitäten, Schnittstellen -->

## Sicherheitsrelevantes
- Authentisierung:
- Verschlüsselung:
- Logging/Monitoring (Sentinel-Tabellen):
- Backup/Wiederherstellung:

## Alles zu diesem System (Dataview)
```dataview
TABLE WITHOUT ID file.link AS Notiz, type AS Typ, status AS Status
FROM "Cockpit"
WHERE (contains(systems, this.file.link) OR contains(string(system), this.file.name)) AND file.name != this.file.name
SORT type ASC
```
