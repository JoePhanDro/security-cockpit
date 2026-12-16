---
description: Read-only Cloud-Check (Azure/AWS) ausführen und Findings priorisiert ablegen
agent: architect-reviewer
---
Cloud-Check: **$ARGUMENTS** (z. B. „azure storage public access sub-xyz“, „aws s3 public account 1234“,
„azure defender recommendations high“).

1. **Zuerst die feste Bibliothek** nutzen: `node dashboard/cli.mjs cloud-check list`, passende Checks mit
   `node dashboard/cli.mjs cloud-check run <id>` (oder `all`) ausführen. Ergebnisse liegen danach als Notiz in
   `vault/Cockpit/80-Cloud/checks/<id>.md`. Diese Zahlen sind maßgeblich – nicht neu zählen.
2. Nur wenn kein Check passt: eigene **lesende** Abfrage (`az graph query`, `az … list|show`, `aws … describe-*|list-*|get-*`),
   vorher die geplanten Befehle auflisten. Schlage in dem Fall eine neue Datei `cloud-checks/<id>.kql` (Kopf mit id, title,
   severity, scope, description, remediation) unter „Offene Entscheidungen“ vor – Repo-Dateien nicht selbst anlegen.
3. Ergebnisse priorisiert zusammenfassen (kritisch → niedrig), mit betroffenen Ressourcen, Systembezug (System-Steckbriefe
   mit `azure_subscriptions`/`aws_accounts`) und Empfehlung. Relevante Findings als Risiko-Kandidaten benennen.
4. Zusammenfassung als `vault/Cockpit/80-Cloud/<datum>-<kurzname>.md`.
