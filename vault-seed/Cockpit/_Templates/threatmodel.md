---
type: threatmodel
system: 
systems: []                # [[system]] – Verknüpfung zum System-Steckbrief
version: 0.1
status: draft           # draft | review | approved
method: STRIDE
owner: 
precogly_export: 
tmbom_status:           # best-effort | referenz-konform
review_date: 
created: {{date:YYYY-MM-DD}}
tags: [threatmodel]
---
# Threat Model – {{system}}

## Scope & Annahmen
- Zweck:
- Datenklassen:
- Out of Scope:
- Annahmen:

## Datenflussdiagramm
```mermaid
flowchart LR
  subgraph TB1[Internet]
    E1[Nutzer]
  end
  subgraph TB2[Azure Subscription]
    P1[App Service]
    D1[(SQL DB)]
  end
  E1 -- F1 HTTPS/OIDC --> P1
  P1 -- F2 TDS/TLS MI --> D1
```

## Elemente
| ID | Typ | Name | Beschreibung | Trust Zone |
|---|---|---|---|---|

## Datenflüsse
| ID | Von → Nach | Protokoll | AuthN | Verschlüsselung | Daten | kreuzt TB |
|---|---|---|---|---|---|---|

## Threats
| ID | STRIDE | Elemente | Szenario | MITRE | L | K | Niveau | Controls |
|---|---|---|---|---|---|---|---|---|

## Controls
| ID | Control | Status | adressiert | Owner | Frist |
|---|---|---|---|---|---|

## Risiko-Kandidaten

## Detection-Lücken

## Offene Punkte
