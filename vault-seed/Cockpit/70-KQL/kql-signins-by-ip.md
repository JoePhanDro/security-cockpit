---
type: kql
title: Anmeldungen von einer IP-Adresse
product: sentinel
tables: [SigninLogs]
mitre: [T1078]
use_case: enrichment
ioc_types: [ip]
status: draft
tested: 
rule: 
created: 2026-12-15
tags: [kql, beispiel]
---
# Anmeldungen von einer IP-Adresse

## Zweck
Alle Entra-ID-Anmeldungen von einer verdächtigen IP – welche Nutzer, welche Apps, erfolgreich oder nicht.

## Query
```kql
// Zweck: Entra-ID-Sign-ins von einer IP
// MITRE: T1078 (Valid Accounts)
let lookback = 14d;
let suspiciousIp = "203.0.113.10";
SigninLogs
| where TimeGenerated > ago(lookback)
| where IPAddress == suspiciousIp
| extend Erfolg = iff(ResultType == "0", "ja", "nein")
| summarize Anzahl = count(), Erste = min(TimeGenerated), Letzte = max(TimeGenerated),
            Apps = make_set(AppDisplayName, 20) by UserPrincipalName, Erfolg
| order by Anzahl desc
```

## Parameter
| Parameter | Bedeutung | Default |
|---|---|---|
| lookback | Zeitraum | 14d |
| suspiciousIp | IP-IOC | – |

## Erwartete False Positives / Tuning
Firmen-Egress-IPs und VPN-Gateways liefern viele legitime Treffer – vorher gegen Liste bekannter IPs abgleichen.
