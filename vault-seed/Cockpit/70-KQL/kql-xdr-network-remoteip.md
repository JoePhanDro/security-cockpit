---
type: kql
title: Geräte mit Verbindungen zu IP oder Domain (Defender XDR)
product: defender-xdr
tables: [DeviceNetworkEvents]
mitre: [T1071]
use_case: hunting
ioc_types: [ip, domain]
status: draft
tested: 
rule: 
created: 2026-12-15
tags: [kql, beispiel]
---
# Geräte mit Verbindungen zu IP oder Domain

## Query
```kql
// Zweck: Welche Geräte/Prozesse haben IOC-IP oder -Domain kontaktiert?
// MITRE: T1071 (Application Layer Protocol)
// Läuft im Sentinel-Workspace, sofern DeviceNetworkEvents per Defender-XDR-Connector gestreamt wird
let lookback = 7d;
let iocIps = dynamic(["203.0.113.10"]);
let iocDomains = dynamic(["evil.example"]);
DeviceNetworkEvents
| where TimeGenerated > ago(lookback)
| where RemoteIP in (iocIps) or RemoteUrl has_any (iocDomains)
| summarize Verbindungen = count(), Erste = min(TimeGenerated), Letzte = max(TimeGenerated),
            Prozesse = make_set(InitiatingProcessFileName, 20), Ports = make_set(RemotePort, 20)
            by DeviceName, RemoteIP, RemoteUrl
| order by Verbindungen desc
```

## Erwartete False Positives / Tuning
CDN-/Shared-Hosting-IPs → Treffer ohne Domain-Bezug kritisch prüfen.
