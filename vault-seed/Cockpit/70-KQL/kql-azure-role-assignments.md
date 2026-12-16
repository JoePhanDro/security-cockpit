---
type: kql
title: Neue Azure-Rollenzuweisungen
product: sentinel
tables: [AzureActivity]
mitre: [T1098]
use_case: detection
ioc_types: [user]
status: draft
tested: 
rule: 
created: 2026-12-15
tags: [kql, beispiel]
---
# Neue Azure-Rollenzuweisungen

## Query
```kql
// Zweck: Rollenzuweisungen (RBAC) in Azure – wer hat wem was gegeben?
// MITRE: T1098 (Account Manipulation)
let lookback = 1d;
AzureActivity
| where TimeGenerated > ago(lookback)
| where OperationNameValue =~ "MICROSOFT.AUTHORIZATION/ROLEASSIGNMENTS/WRITE"
| where ActivityStatusValue in~ ("Success", "Succeeded")
| project TimeGenerated, Caller, CallerIpAddress, ResourceGroup, _ResourceId, CorrelationId
| order by TimeGenerated desc
```

## Erwartete False Positives / Tuning
Deployments über Pipelines/Service Principals – bekannte Caller ausnehmen. Rolle/Principal stehen in `Properties`
bzw. sollten über AuditLogs/Entra korreliert werden (TODO: Spalten im eigenen Workspace prüfen).
