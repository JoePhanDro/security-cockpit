---
description: Precogly-Export (TM-BOM .cdx.json) einlesen → Notiz, Risiko-Kandidaten, Detection-Lücken
agent: threat-modeler
---
Importiere den Precogly-Export **$ARGUMENTS** (Pfad zur `.cdx.json`, z. B. aus `/mnt/c/Users/<du>/Downloads/`).

1. Struktur mit `jq` erkunden (Top-Level-Keys, Threats, Controls, Risks) – nicht raten.
2. Datei nach `vault/Cockpit/65-ThreatModels/` kopieren und `TM-<system>.md` erstellen/aktualisieren
   (Abschnitt `## Import <Datum>` mit Diff zu vorher, falls die Notiz existiert).
3. Risiko-Kandidaten (Score ≥ 10 ohne wirksames Control) mit Vorschlag-Befehl `/risk-new …` auflisten.
4. Threats mit MITRE-Technik gegen `70-KQL/` abgleichen → Detection-Lücken.
5. Ist noch keine `methodik/precogly-referenz.cdx.json` vorhanden, biete an, diese Datei als Referenz zu übernehmen.
