---
description: Incident anreichern – Vault-Kontext, frühere Fälle, passende KQL (parametrisiert), optional ausführen
agent: incident-handler
---
Reichere den Incident **$ARGUMENTS** (Dateiname oder ID in `vault/Cockpit/55-Incidents/`) an.

Gemäß Abschnitt „Anreicherung“ in `methodik/incident-playbook.md`:
0. IOCs deterministisch holen: `node dashboard/cli.mjs iocs "vault/Cockpit/55-Incidents/<datei>"` (✔ = schon im Frontmatter,
   + = neu im Text gefunden) und mit `--write` ins Frontmatter übernehmen. Passende Queries mit befüllten Parametern:
   `node dashboard/cli.mjs kql-suggest "vault/Cockpit/55-Incidents/<datei>"` – diese Vorschläge verwenden statt Parameter selbst zu setzen.
1. Vault-Kontext: frühere Incidents, Asset-/Kontextnotizen, Threat Models der betroffenen Systeme, offene Risiken.
2. KQL: passende Queries aus `70-KQL/` (nach IOC-Typ, Tabellen, MITRE) auswählen und mit den IOCs als `let`-Parameter
   befüllt in die Notiz einfügen. Fehlt eine sinnvolle Query, einen Entwurf vorschlagen (Status `draft`).
3. **Frage nach**, ob die Queries per `scripts/kql-run.sh` ausgeführt werden sollen; erst nach Ja ausführen.
4. Ergebnis als neuen Abschnitt `## Anreicherung <Datum Uhrzeit>` anhängen; Erkenntnisse auch in die Timeline.
