---
type: context
tags: [kontext, kql]
---
# KQL-Schema (was es bei uns wirklich gibt)

> Hier pflegen, welche Tabellen in **unserem** Workspace bzw. Defender XDR vorhanden sind. Der KQL-Agent nutzt nur diese.
> Abgleich: Dashboard → KQL-Library → „Tabellen prüfen“ oder `node dashboard/cli.mjs kql-tables`
> (liest `Usage` der letzten 30 Tage – Tabellen ohne Daten in diesem Zeitraum fehlen).

## Sentinel / Log Analytics (Zeitspalte `TimeGenerated`)
| Tabelle | Quelle | Wichtige Spalten | Vorhanden? |
|---|---|---|---|
| SigninLogs | Entra ID | UserPrincipalName, IPAddress, AppDisplayName, ResultType, Location, ConditionalAccessStatus | ? |
| AuditLogs | Entra ID | OperationName, InitiatedBy, TargetResources, Result | ? |
| AzureActivity | Azure | OperationNameValue, Caller, CallerIpAddress, ActivityStatusValue, ResourceGroup, _ResourceId | ? |
| SecurityAlert | Defender/Sentinel | AlertName, AlertSeverity, Entities, ProviderName | ? |
| SecurityIncident | Sentinel | IncidentNumber, Title, Severity, Status | ? |
| AWSCloudTrail | AWS-Connector | EventName, EventSource, UserIdentityArn, SourceIpAddress, AWSRegion | ? |
| CommonSecurityLog | Firewalls (CEF) | DeviceVendor, SourceIP, DestinationIP, DestinationPort, DeviceAction | ? |

## Defender XDR – nur wenn per Connector in den Sentinel-Workspace gestreamt (im Workspace mit `TimeGenerated` filtern)
| Tabelle | Wichtige Spalten | Vorhanden? |
|---|---|---|
| DeviceProcessEvents | DeviceName, FileName, ProcessCommandLine, SHA256, AccountName, InitiatingProcessFileName | ? |
| DeviceNetworkEvents | DeviceName, RemoteIP, RemoteUrl, RemotePort, ActionType, InitiatingProcessFileName | ? |
| DeviceFileEvents | DeviceName, FileName, FolderPath, SHA256, ActionType | ? |
| DeviceLogonEvents | DeviceName, AccountName, LogonType, RemoteIP, ActionType | ? |
| EmailEvents | SenderFromAddress, RecipientEmailAddress, Subject, DeliveryAction, ThreatTypes | ? |
| IdentityLogonEvents | AccountUpn, DeviceName, IPAddress, ActionType, Protocol | ? |
