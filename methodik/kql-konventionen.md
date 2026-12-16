# KQL-Konventionen

## Aufbau einer Query

```kql
// Zweck: <ein Satz>
// Produkt: Sentinel | Defender XDR | Log Analytics
// MITRE: T1078 (Valid Accounts)
let lookback = 7d;
let targetUser = "max.muster@firma.tld";   // Parameter immer oben als let
SigninLogs
| where TimeGenerated > ago(lookback)
| where UserPrincipalName =~ targetUser
| summarize Count = count(), IPs = make_set(IPAddress, 50) by AppDisplayName, ResultType
| order by Count desc
```

## Regeln

- **Parameter als `let`** oben (Zeitraum, IOCs, Schwellwerte) – damit `/incident-enrich` sie befüllen kann.
- **Zeitfilter zuerst**, dann selektive `where`, dann `project`/`summarize`. Kein `search *` in Produktion.
- **Ausführung erfolgt über den Sentinel-Workspace** (`az monitor log-analytics query`), nicht über Graph/Advanced Hunting.
  Defender-XDR-Tabellen (`Device*`, `Email*`, `Identity*`, `CloudAppEvents` …) gibt es dort **nur, wenn sie über den
  Defender-XDR-Connector nach Sentinel gestreamt werden** – Verfügbarkeit in `90-Kontext/kql-schema.md` bzw. über
  „Tabellen prüfen“ im Dashboard / `node dashboard/cli.mjs kql-tables`.
- **Zeitspalte**: Im Workspace immer `TimeGenerated` filtern – auch bei gestreamten XDR-Tabellen (dort existiert zusätzlich
  `Timestamp`). Queries aus dem Defender-Portal (mit `Timestamp`) laufen meist, filtern aber nicht optimal.
- Advanced-Hunting-Funktionen, die es nur im Defender-Portal gibt (z. B. `DeviceFromIP()`, `AssignedIPAddresses()`,
  `FileProfile()`), funktionieren im Workspace nicht – vermeiden oder mit `// nur Defender-Portal` kennzeichnen.
- **Nur Tabellen/Spalten aus `90-Kontext/kql-schema.md`** oder der offiziellen Microsoft-Doku. Im Zweifel
  `// TODO: Spalte prüfen` statt raten.
- Case-insensitive Vergleiche (`=~`, `has`, `in~`) für Namen/UPNs; `has` vor `contains` (Performance).
- Für Detections: erwartete False Positives und Tuning-Hinweise in der Notiz dokumentieren.

## Status-Lebenszyklus

`draft` → `tested` (einmal erfolgreich gegen echte Daten gelaufen, Datum in `tested:`) → `production`
(als Analytics Rule / Custom Detection aktiv, Rule-Name in `rule:`).
