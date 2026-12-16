# Security Cockpit (Obsidian + opencode, WSL)

Persönliches Arbeits-Cockpit für den Alltag als Security Architect:
**Obsidian-Vault = Gedächtnis**, **opencode = Engine**, **Web-Dashboard = Oberfläche**.
Grundsatz: **Daten holen, rechnen und exportieren macht Code. Das LLM fasst zusammen, bewertet und formuliert.**

| Fähigkeit | im Dashboard | Commands (auch im Terminal) |
|---|---|---|
| **Risk Assessment** (ISO/IEC 27005 + Mindeststandard → Excel) | Anlegen → Extrahieren → Bewerten → Freigabe → Export | `/risk-assessment`, `/ra-mapping` |
| **Risikomatrix aus dem Excel-Register** (führend, nur lesend) | Restrisiko/inhärent, Hygiene, Reviews in Fristen | `/risk-review`, `node dashboard/cli.mjs register` |
| **Jetzt wichtig** | regelbasierte Top-8 (Meldefristen, Überfälliges, Ausnahmen, Register, Posture) | – |
| **System-Steckbriefe** | Systemsicht mit Register-Risiken, Posture, verknüpften Notizen | `/system-new`, `/requirements`, `/gate-review` |
| **Ausnahmen** zum Mindeststandard | Liste mit Ablauf-Countdown, Ablauf in Fristen | `/exception-new` |
| **Frag den Vault** (nur lesend) | Chat-Panel mit Folgefragen, in Obsidian per Plugin | – |
| **Cloud-Posture** (Defender for Cloud via `az graph query`) | Trend, Delta, je Subscription/AWS-Account/System | `/report-monthly` |
| **Widgets & Retro** | eigene Widgets per Beschreibung → Vorschau → Übernahme | `/cockpit-retro` |
| Notizen, Ideen | Quick Capture, Inbox | `/triage`, `/tidy`, `/weekly` |
| Fristen | Fristen-Liste, Windows-Benachrichtigung | `/daily`, `/deadlines` |
| Incidents | Liste, „anreichern“ | `/incident-new`, `/incident-enrich`, `/incident-timeline`, `/incident-report` |
| KQL-Library | **direkt ausführen** über `az` (Sentinel-Workspace), Tabellenprüfung | `/kql-new`, `/kql-find`, `/kql-run` |
| Threat Modeling (Precogly) | Liste | `/threatmodel`, `/tm-import` |
| GitHub | Ampel je Repo | `/repo-status` |
| Architektur & Cloud | – | `/review`, `/adr`, `/fw-change`, `/cloud-check` |

---

## Installation (WSL)

Voraussetzungen: Node ≥ 18, Python 3 mit `openpyxl`, git, curl, opencode.
Optional: `gh`, `az`, `aws`, `jq`, `pdftotext` (poppler-utils), `pandoc`.

```bash
cd ~ && git clone https://github.com/JoePhanDro/security-cockpit.git && cd security-cockpit
pip install --user openpyxl pypdf          # Excel + PDF-Fallback
sudo apt install poppler-utils pandoc      # optional, bessere PDF-/Word-Extraktion
./scripts/setup.sh                         # 1. Lauf legt cockpit.config.json an → ausfüllen → erneut starten
./scripts/vault-git-init.sh                # Vault versionieren, Git-Ordner außerhalb von OneDrive
node dashboard/cli.mjs doctor              # alles prüfen – Abhilfen stehen jeweils dabei
```

Die wichtigsten Felder in `cockpit.config.json`:

| Feld | Bedeutung |
|---|---|
| `vaultRoot`, `obsidianVaultName` | Obsidian-Vault unter `/mnt/c/…` und sein Name (für „In Obsidian öffnen“) |
| `kql.workspaceId` | customerId des Sentinel-Workspace (für KQL über `az`) |
| `riskAssessment.registerPath` | Pfad zum bestehenden Excel-Risikoregister |

Danach:
```bash
git -C ./vault init && git -C ./vault add Cockpit && git -C ./vault commit -m "Start Cockpit"   # Pflicht für Diff/Rückgängig
gh auth login                    # GitHub Enterprise: Token anschließend für SSO autorisieren
./scripts/start.sh               # öffnet den Windows-Browser mit Zugriffstoken
```

### Zugriffsschutz
Das Dashboard bindet nur an `127.0.0.1` und verlangt ein **Token** (liegt in `.cockpit-token`, Rechte 0600).
`start.sh` öffnet den Link `http://localhost:3000/#t=…`. Das Token steht im URL-Fragment, wird also nicht an Server oder Proxy übertragen, und landet danach im lokalen Speicher des Browsers.
Ohne Token liefert die API `401`. Neues Token: `.cockpit-token` löschen und neu starten.

---

## Risikomatrix aus dem Excel-Register

Das **Excel-Risikoregister ist führend**. Das Cockpit liest es beim Start und bei jeder Dateiänderung neu ein, nur lesend und mit den von Excel berechneten Werten. Es schreibt dort nie direkt; das geht nur über den freigabepflichtigen RA-Export.

1. `riskRegister.path` in `cockpit.config.json` setzen. Bleibt das Feld leer, wird `riskAssessment.registerPath` verwendet.
2. Lese-Mapping anlegen: Vorlage `methodik/register-read.example.json` nach `methodik/register-read.json` kopieren. Im Dashboard zeigt **„Register prüfen“** Blätter und Kopfzeilen, oder du nutzt `/ra-mapping`.
   Zu konfigurieren sind Spalten, Kopfzeile (`headerRow`), Textwerte → Zahlen (`valueMaps`, z. B. „hoch“ → 4), Niveau-Schwellen und die Status-Werte, die „geschlossen“ bedeuten.
3. Matrix: standardmäßig **Restrisiko**, umschaltbar auf inhärent. Gibt es beim Restrisiko nur ein Niveau ohne Wahrscheinlichkeit und Auswirkung, zeigt das Dashboard stattdessen Balken nach Niveau.
4. **Hygiene**: Review überfällig, ohne Owner, ohne Restrisiko. Review-Termine aus dem Excel erscheinen unter „Fristen“.
5. `*` = **berechnet**: Fehlt der gespeicherte Formelwert (typisch nach einem Export per Skript, bis die Datei einmal in Excel gespeichert wurde), rechnet das Cockpit Wahrscheinlichkeit × Auswirkung selbst.

Die Notizen in `60-Risks/` sind nur noch **Arbeitsnotizen** mit `register_id`.

## Jetzt wichtig

Regelbasiert und ohne LLM:
- Meldefristen-Uhr für Incidents mit `reporting: NIS2|DSGVO|prüfen`, gerechnet ab `detected` (bitte mit Uhrzeit, z. B. `"2026-12-14 09:30"`). Das ist eine Orientierung, keine Rechtsberatung.
- kritische/hohe Incidents, überfällige Fristen, ablaufende oder abgelaufene Ausnahmen
- kritisches Restrisiko und Hygiene im Register
- Assessments, die freigegeben, aber noch nicht exportiert sind
- neue High-Findings in Defender for Cloud, volle Inbox

Tasks mit 📅 lassen sich direkt in der Fristenliste abhaken. Das Cockpit setzt dann `✅ Datum` wie das Tasks-Plugin und prüft vorher, ob sich die Zeile inzwischen geändert hat.

## System-Steckbriefe & Ausnahmen

- `15-Systeme/<name>.md` (Vorlage `system.md`) ist der **Knotenpunkt**. Andere Notizen verweisen über `systems: ["[[name]]"]`. Die Systemsicht im Dashboard zeigt Register-Risiken (über die Spalte „System“ im Register oder `register_ids`), Posture (über `azure_subscriptions`/`aws_accounts`) und alle verknüpften Notizen. In Obsidian übernimmt das die eingebaute Dataview-Tabelle.
- `57-Ausnahmen/EX-…` mit `valid_until`: Der Ablauf erscheint in den Fristen und unter „Jetzt wichtig“. `/exception-new` sucht die Anforderung im Mindeststandard und schlägt Restrisiko und Laufzeit vor. Genehmigen tust du.
- `/requirements <projekt>` leitet die zutreffenden Anforderungen aus dem Mindeststandard ab (`20-Projekte/<projekt>/anforderungen.md`). `/gate-review <projekt>` prüft die Nachweise und gibt eine Gate-Empfehlung.

## Frag den Vault

Den Button **„Frag den Vault“** gibt es oben, an jeder Notiz und in der System- und Risikoansicht. Folgefragen behalten den Verlauf, und „Als Notiz speichern“ legt die Antwort in die Inbox.
Technisch läuft das über eine eigene Spur: Der Agent `vault-reader` arbeitet mit `opencode.readonly.json` (alles Schreibende verboten), ohne Git-Snapshots und parallel zu laufenden Jobs.

Vor jeder Frage sucht das Cockpit im **lokalen Suchindex** (BM25, abschnittsweise über den ganzen Vault) und gibt die besten 8 Stellen mit Ausschnitt direkt in den Prompt. Der Agent muss damit nicht erst per `rg` suchen und Dateien öffnen; er liest nur nach, wenn die Ausschnitte nicht reichen. Derselbe Index steckt hinter dem Suchfeld oben und hinter `node dashboard/cli.mjs search "<begriffe>"` (Filter `--type`, `--path`).
- Index unter `.cockpit-data/search-index.json`, wird alle 60 s inkrementell nach Änderungszeit nachgezogen (`--rebuild` baut neu).
- Umlaute werden vereinheitlicht, Wortendungen gekürzt, IDs wie `R-2026-004` und Spaltennamen wie `SigninLogs.UserPrincipalName` bleiben als Ganzes suchbar, „firewall“ findet auch „Firewallregel“.
- Reines JavaScript statt SQLite/FTS5: `node:sqlite` gibt es erst ab Node 22, das Cockpit läuft ab Node 18.

## Tokenverbrauch

Der Runner startet opencode mit `run --format json` (sofern die Version das kann, `doctor` prüft es) und liest daraus je Schritt die Tokens (Input, Output, Reasoning, Cache gelesen/geschrieben), gemeldete Kosten und die Session-ID.
- **Je Job:** im Job-Fenster und in der Job-Liste; im Job-Log als `tokens_*`-Felder.
- **Protokoll:** jeder Aufruf – auch „Frag den Vault“ und der RA-Vorab-Schritt (`ra-map`) – landet in `.cockpit-data/usage.jsonl`.
- **Auswertung:** `node dashboard/cli.mjs retro-stats` bzw. Button „Kennzahlen“: Tokens je Command gesamt und als Median je Aufruf, Output-Anteil, Cache-Anteil, heute/14 Tage. `/cockpit-retro` nutzt die Zahlen für Sparvorschläge.
- **Kosten:** Meldet opencode Kosten (Preise im Provider-Modell hinterlegt), werden die genommen. Beim eigenen Azure-Deployment meist nicht – dann optional `usage.prices` in `cockpit.config.json` setzen (je 1 Mio. Tokens, z. B. `{"currency":"EUR","input":2.5,"output":10,"cacheRead":1.25}`); Anzeige mit `*` = geschätzt.
- Gemessen werden nur Läufe über das Cockpit. Eigene opencode-Sitzungen im Terminal zählt opencode selbst.

## Obsidian-Plugin

`setup.sh` kopiert `obsidian-plugin/security-cockpit` nach `<Vault>/.obsidian/plugins/`. Danach: in Obsidian **Community-Plugins** aktivieren, „Security Cockpit“ einschalten, URL (`http://127.0.0.1:3000`) und Token (`.cockpit-token`) eintragen, dann „Verbindung testen“.
Die Befehle (Strg+P):
- *Frag den Vault (zur aktuellen Notiz)*
- *Cockpit-Command auf aktuelle Notiz anwenden*
- *Quick Capture*
- *Dashboard öffnen*

Hinweis: Das Token liegt in `.obsidian/plugins/security-cockpit/data.json`, also im OneDrive-Sync. Es gilt nur für localhost.
**Obsidian Git mit Auto-Commit bitte abschalten** (oder nur zum Pushen nutzen), damit es den Cockpit-Snapshots nicht in die Quere kommt.

## Cloud-Posture (Defender for Cloud)

`az graph query` auf `securityresources`: Secure Score je Subscription und offene Empfehlungen nach Schweregrad. Die gilt je Azure-Subscription **und je AWS-Account** aus den Defender-Connectoren; die Account-ID wird aus den Ressourcendetails gelesen.
Täglich entsteht ein Snapshot in `Cockpit/80-Cloud/posture/` und liefert Trend und Delta. Aktualisiert wird automatisch alle `posture.refreshHours` Stunden (Standard 12) oder per ↻.
Voraussetzung: `az extension add --name resource-graph`, Leserechte (Reader/Security Reader). Im Terminal: `node dashboard/cli.mjs posture --refresh`.
**Monatsbericht**: `/report-monthly 2026-12`. Die Zahlen kommen deterministisch aus `node dashboard/cli.mjs report-data`, das LLM formuliert nur.

## Widgets & Selbstanpassung (mit Leitplanken)

- **Widgets sind Daten, kein Code** (`Cockpit/_Cockpit/widgets.yaml`, Schema in `methodik/widgets.md`): Typen counter/list/table/bars, Quellen notes/register/posture, Filter mit festen Operatoren.
- Im Feld „Neues Widget beschreiben“ trägst du in Alltagssprache ein, was du sehen willst. Der Agent schreibt **nur** einen Vorschlag nach `_Cockpit/widget-proposals/`. Das Dashboard prüft ihn gegen das Schema, zeigt eine **Vorschau mit echten Daten** und übernimmt ihn erst auf Klick. Unbekannte Felder oder Typen werden abgewiesen.
- **`/cockpit-retro`** (z. B. wöchentlich) wertet Job-Logs, Rückgängig-Vermerke, Nacharbeit (Git-Historie) und wiederkehrende Anfragen aus. Daraus schlägt es neue Commands, Regeln für `AGENTS.md`, Vorlagen und Widgets vor.
  Repo-Dateien ändert die Retro **nicht**. Umsetzen tust du die Vorschläge bewusst im Terminal, auf einem Branch.
- Bewusst **nicht** gebaut: ein LLM, das den Dashboard-Code zur Laufzeit selbst umschreibt. Weil Inhalte aus Logs, Mails und Dokumenten gelesen werden, wäre das ein direkter Weg von Prompt-Injection zur Code-Ausführung.

---

## Deterministische Bausteine und Tests

Grundsatz: **Struktur, IDs, Prüfungen und Datenverarbeitung macht Code. Das LLM liefert nur Inhalte.**

| Baustein | Aufruf | Wirkung |
|---|---|---|
| **Suchindex** | `node dashboard/cli.mjs search "<begriffe>" [-k 8] [--type …] [--path …] [--json]` | BM25 über den ganzen Vault, abschnittsweise, inkrementell. Liefert Top-k-Stellen mit Ausschnitt; wird „Frag den Vault“ vorab mitgegeben. |
| **RA-Vorbereitung** | `node dashboard/cli.mjs ra-prepare RA-…`, `ra-map RA-…`, `ra-chunk RA-… <id>` | Zerlegung der Extrakte in Ausschnitte, Cache-Stand, Token-Schätzung; Map-Schritt auch einzeln ausführbar; Volltext eines Ausschnitts gezielt. |
| **Diagnose** | `node dashboard/cli.mjs doctor [--quick] [--json]`, Button „Diagnose“ im Dashboard | Prüft Node, Konfiguration, Vault (beschreibbar), Git (Ort des Git-Ordners, `fsck`), opencode und dessen Konfigurationen, Python-Module, Register (Pfad, Excel-Sperre, Mapping), lokale Quellen, Mindeststandard-Index, `az` (Anmeldung, Resource Graph, KQL auf dem Workspace), `aws`, `gh`, Port und Token-Rechte – jeweils mit konkreter Abhilfe. `--quick` lässt Cloud-Aufrufe weg und läuft automatisch bei `./scripts/start.sh`. |
| **Notiz-Gerüste** | `node dashboard/cli.mjs new <typ> --title "…" [--id …] [--set feld=wert]` | Vorlage, ID, Dateiname und Frontmatter kommen vom Code. Die Commands nutzen das verpflichtend. |
| **Schema-Prüfung** | `node dashboard/cli.mjs lint [datei …]` | Prüft Pflichtfelder je `type`, Datumsformate, zulässige Werte, Wertebereiche, Muster (MITRE, Subscription-/Account-IDs), doppelte IDs und ob `[[System]]`-Links existieren. Läuft **automatisch nach jedem Job** (Ergebnis im Job-Fenster) und taucht unter „Jetzt wichtig“ auf. Regeln in `dashboard/lib/schema.mjs`. |
| **Firewall-Prüfer** | `node dashboard/cli.mjs fw-lint <change.md\|regeln.csv> [--write] [--json]`, Dashboard-Karte „Changes · Firewall“ | Prüft Regeltabellen gegen `methodik/firewall-policy.json` (FW001–FW012): Any-Dienst und Any-Ziel, Admin-Zugänge (RDP/SSH/SMB/WinRM …) aus dem Internet, zu große interne/externe Netze, unsichere Protokolle (Telnet, FTP, HTTP, SNMPv2, LDAP ohne TLS, Redis …), breite Portbereiche, fehlende/abgelaufene/unbefristete Laufzeit, Owner, Begründung, Dubletten und Syntaxfehler. Ergebnis **ok / mit Auflagen / blockiert**. `--write` schreibt den Abschnitt „Prüfung (automatisch)“ in die Notiz und ersetzt ihn bei jedem Lauf. „Regeln prüfen“ prüft eingefügte Regeln, ohne etwas zu speichern. `/fw-change` nutzt die Prüfung verpflichtend und schreibt nur Rückfragen und den ServiceNow-Text. |
| **IOC-Verarbeitung** | `node dashboard/cli.mjs iocs <incident> [--write]`, `kql-suggest <incident>` | Extrahiert per Regex IP, URL, Domain, E-Mail/UPN, SHA256/SHA1/MD5, CVE und MITRE, auch aus bereits defangten Texten. Normalisiert und defangt die Werte, blendet interne IPs aus und filtert Dateinamen heraus. **Passende KQL-Queries kommen mit befüllten `let`-Parametern.** Im Dashboard über den Button „IOCs“ am Incident. |
| **Threat-Model-Prüfung & Export** | `node dashboard/cli.mjs tm-check <tm.md>`, `tm-export <tm.md> [--out datei]`, `mitre-coverage [--json]` | Prüft Threat Models (IDs, Verweise, zulässige STRIDE-Kategorien je Elementtyp, Bewertung, Kontrollen, Datenflüsse über Vertrauensgrenzen ohne Verschlüsselung/Authentisierung) und nennt Risiko-Kandidaten. Exportiert als **CycloneDX-TM-BOM für Precogly** und prüft den Export. `mitre-coverage` vergleicht die MITRE-Techniken aus Threat Models mit der KQL-Bibliothek (Lücke / teilweise / Entwurf / abgedeckt). |
| **Mindeststandard-Index** | `node dashboard/cli.mjs ms-index [--inspect]`, `ms-find <text>`, `ms-check`, `ms-coverage` | Baut aus dem lokalen Mindeststandard (PDF/Text in `methodik/quellen/`, nicht im Repo) einen Anforderungs-Index mit ID, Titel und Verbindlichkeit (muss/soll/kann). Muster in `methodik/mindeststandard.json`. `ms-check` prüft Verweise in Ausnahmen, Anforderungslisten und Assessments, `lint` warnt bei unbekannten IDs. |
| **Cloud-Check-Bibliothek** | `node dashboard/cli.mjs cloud-check list \| run <id\|all> \| show <id>`, Dashboard-Karte „Cloud-Checks“ | Feste Resource-Graph-Abfragen in `cloud-checks/*.kql` (Kopf mit id, title, severity, description, remediation): öffentliche Storage/Key Vault/SQL, HTTPS/TLS, NSG-Admin-Ports aus dem Internet, Purge Protection, AKS-API, dauerhafte Owner auf Subscriptions, Defender-Pläne, öffentliche IPs, AWS-Findings aus Defender for Cloud. Nur lesend über `az graph query`. Ergebnisse als Notiz in `80-Cloud/checks/`, kritische/hohe Treffer unter „Jetzt wichtig“. Neue Checks = neue `.kql`-Datei, der Test prüft das Format. |
| **Retro-Kennzahlen** | `node dashboard/cli.mjs retro-stats [--days 14] [--json]`, Button „Kennzahlen“ bei den Jobs | Wertet Job-Logs und Vault-Git aus: Läufe, Erfolgs- und Rückgängig-Quote, **Nacharbeit** (vom Job geschriebene Dateien, die danach von Hand geändert wurden), Lint-Fehler, offene Entscheidungen, wiederkehrende Argumente; auffällige Commands mit ⚠. `/cockpit-retro` übernimmt diese Zahlen und formuliert nur die Verbesserungsvorschläge. |

**Tests:** `cd dashboard && npm test`. Es sind 42 Testfälle mit Node-Testrunner, temporärem Vault, Test-Register mit Formeln und Fake-`opencode`/`az`.
Abgedeckt sind: Token-Messung und Fortsetzen, Suchindex, RA-Map-Reduce mit Cache, Diagnose, Git-Umzug aus OneDrive, Firewall-Prüfer, Threat-Model-Prüfung und TM-BOM-Export, MITRE-Abdeckung, Mindeststandard-Index, Cloud-Check-Bibliothek, Retro-Kennzahlen, Vault, Fristen, Tasks, IDs, Schema-Prüfung, Gerüste, IOCs, KQL-Parameter, Widgets, Meldefristen, Register-Lesen, RA-Export (Staging, Append, Sperrdatei, Doppelexport), Extraktion und ein Server-Durchlauf (Token, Host-Schutz, Job mit Git/Diff/Lint/Rückgängig, Nur-Lese-Frage).
Die GitHub-Action `.github/workflows/test.yml` führt die Tests bei jedem Push aus (Node 20 und 22).

---

## Jobs: Warteschlange, Diff und Rückgängig

- Jobs laufen **nacheinander** über eine Warteschlange. IDs (`R-…`, `INC-…`, `ADR-…`, `RA-…`) vergibt das Cockpit, nicht das LLM.
- **Vor und nach jedem Job** wird `Cockpit/` im Vault committet. Im Job-Fenster gibt es dafür:
  - **Änderungen anzeigen** (Diff)
  - **Rückgängig** (Revert-Commit, die Job-Logs bleiben erhalten)
  - **Fortsetzen** bei abgebrochenen oder fehlgeschlagenen Jobs (Timeout, Abbruch, Fehler): neuer Job in **derselben opencode-Session** (`run --session <id>`), mit Hinweis, was schon geändert wurde, und derselben reservierten ID. Der bisherige Verlauf liegt opencode vor (meist als Cache-Treffer, also günstig) – Erledigtes wird nicht wiederholt. Was der abgebrochene Lauf schon geschrieben hat, ist ohnehin per Snapshot gesichert.
  - **Im Terminal fortsetzen** (kopiert `opencode --session <id>`, sonst `opencode --continue`)
  - **Job-Log** (`Cockpit/_Logs/jobs/`, Audit-Trail mit Prompt und Ausgabe)
- **Nicht interaktive Läufe:** Dashboard-Jobs bekommen eine Präambel („keine Rückfragen; offene Entscheidungen am Ende auflisten“).
  Zusätzlich setzt der Runner `OPENCODE_CONFIG=./opencode.dashboard.json`. In dieser Variante wird alles, was sonst `ask` wäre, mit `deny` beantwortet, damit kein Job auf eine Freigabe wartet.
  **Bitte einmal prüfen**, wie deine opencode-Version `OPENCODE_CONFIG` mit der Projekt-`opencode.json` zusammenführt. Ein Test-Job mit einer nicht erlaubten Aktion sollte sofort abgelehnt werden und nicht hängen bleiben.
- Git im OneDrive-Ordner: Ein `.git`-Verzeichnis, das OneDrive synchronisiert, kann bei Sync-Konflikten beschädigt werden. `./scripts/vault-git-init.sh` legt den Git-Ordner deshalb unter `~/.cockpit/vault-git` in der WSL ab; im Vault liegt nur eine Verweis-Datei `.git`. Ein bestehendes `.git` wird kopiert, geprüft (`git fsck`, gleicher HEAD) und das Original nur umbenannt. Auf einem zweiten Rechner zeigt der Verweis ins Leere – dort `./scripts/vault-git-init.sh --neu`. Die Historie liegt dann nur lokal; Sicherung per `git bundle`.
- Einschränkung: Die Job-Liste lebt im Speicher. Nach einem Neustart sind nur noch die Job-Logs im Vault da, Diff und Rückgängig dann über `git -C vault log`.

---

## Risk Assessment

```
Anlegen ─► Dateien in input/ ─► Extrahieren ─► Bewerten (LLM) ─► Freigabe (Mensch) ─► Export (Skript) ─► Excel
```

1. **Einmalig: Quellen.** ISO/IEC 27005 (PDF) und den Mindeststandard nach `methodik/quellen/` legen, dann im Dashboard **„Quellen extrahieren“**.
   Es entstehen Texte mit Seitenmarkern unter `methodik/quellen/_text/`. Die Normen sind lizenziert: **nicht in geteilte Repos committen** (`.gitignore` ist gesetzt).
2. **Einmalig: Excel-Mapping.** **„Register prüfen“** zeigt Blätter, Kopfzeilen, Beispielwerte und Auswahllisten deines Registers. Danach erstellt `/ra-mapping` die Datei `methodik/excel-mapping.json`.
   Vorlage mit allen Möglichkeiten: `methodik/excel-mapping.example.json`. Es gibt Felder, `$id`, `$today`, feste Werte, Vorlagen, Wertzuordnungen (z. B. `modify` → „Reduzieren“) und Listen.
3. **Assessment anlegen**: Titel eingeben → „Anlegen“. Das erzeugt `Cockpit/62-Assessments/RA-YYYY-NNN-<name>/` mit `assessment.md` (Scope und Kontext ausfüllen) und `input/`.
4. **Dateien ablegen** (Explorer → OneDrive-Ordner): PDF, DOCX, XLSX, PPTX, MD, TXT. Gescannte PDFs werden gemeldet (OCR nötig). Bilder bitte mit einer kurzen Beschreibung ergänzen.
5. **Extrahieren**, dann **Bewerten**. Bewerten läuft in zwei Stufen, damit lange Dokumente nicht komplett im Kontext landen:
   - **Map (vor dem LLM-Lauf, automatisch):** Jedes Extrakt wird in Ausschnitte von ca. 5–6k Tokens zerlegt (an Seitengrenzen). Je Ausschnitt fasst ein kurzer, nur lesender Aufruf die **Feststellungen** zusammen: Kontext, Assets, Bedrohungen/Schwachstellen, vorhandene Maßnahmen, Lücken, wörtliche Belege mit Seite. Dokumente unter 6.000 Zeichen gehen im Wortlaut durch. Ergebnis: `_extract/_feststellungen.md`.
   - **Cache:** Jede Zusammenfassung wird unter dem sha256 von Ausschnitt-Text und Prompt-Version abgelegt (`.cockpit-data/ra-cache/`). Ein erneutes Bewerten oder Nachbessern kostet für unveränderte Dokumente keinen Map-Aufruf; geänderte Dokumente werden nur in den betroffenen Ausschnitten neu zusammengefasst. Bricht der Map-Schritt ab, bleiben fertige Ausschnitte erhalten (Checkpoint).
   - **Reduce:** Der Agent `risk-analyst` arbeitet mit den Feststellungen, holt Volltext nur gezielt (`node dashboard/cli.mjs ra-chunk RA-… <ausschnitt-id>` oder `rg`), gleicht mit ISO/IEC 27005 und dem Mindeststandard ab und schreibt `risks.json` und `report.md` mit Belegen (Ausschnitt und Seite).
   - Vorab prüfen, was ansteht: `node dashboard/cli.mjs ra-prepare RA-…` (Ausschnitte, Cache-Stand, geschätzte Tokens). Parallelität über `riskAssessment.mapParallel` (Standard 1, Rate-Limits des Deployments beachten).
6. **Freigabe & Export**: Risiken anhaken. Die Validierung zeigt Fehler und Warnungen (Score, fehlende Quellen, Owner offen …). Dann **Vorschau** und **Exportieren**.
   - **Staging** (Standard): eine neue Datei mit exakt euren Spalten zum Hineinkopieren. Das Register bleibt unangetastet.
   - **Direkt anhängen**: Vorher wird ein Backup angelegt (`Cockpit/_Logs/excel-backups/`), Formatierung wird aus der Zeile darüber übernommen und Excel-Tabellen werden verlängert.
     Der Export **bricht ab**, wenn die Datei geöffnet ist (`~$`-Sperrdatei) oder Diagramme/Formen enthält, weil openpyxl die beim Speichern verlieren würde.
   - Doppelexporte verhindern ein Export-Vermerk in `risks.json` und, falls konfiguriert, die Spalte `sourceRefColumn` (z. B. „Quelle“ = `RA-2026-001/R01`).
   - Liegt das Register auf SharePoint und arbeiten Kollegen gleichzeitig darin: **Staging nutzen**.

---

## KQL direkt ausführen

In der KQL-Library startet **„ausführen“** die Query ohne LLM, und zwar per **`az monitor log-analytics query`** gegen euren
**Sentinel-Workspace** mit deiner az-Anmeldung. Graph wird nicht genutzt. Die `let`-Parameter erscheinen als Eingabefelder, das Ergebnis als Tabelle („Als Markdown kopieren“ für Incident-Notizen). **„+ auswerten“** lässt zusätzlich den Agent interpretieren.

- **Workspace-ID** (`kql.workspaceId`) ist die *customerId*:
  `az monitor log-analytics workspace list --query "[].{name:name, id:customerId, rg:resourceGroup}" -o table`
- **Rechte**: Log Analytics Reader oder Microsoft Sentinel Reader auf dem Workspace.
- **Defender-XDR-Tabellen** (`Device*`, `Email*`, `Identity*` …) sind im Workspace nur vorhanden, wenn der
  Defender-XDR-Connector sie nach Sentinel streamt. **„Tabellen prüfen“** in der KQL-Library liest die `Usage`-Tabelle
  der letzten 30 Tage und streicht in der Library alle Tabellen rot durch, die keine Daten haben. Im Terminal geht das mit `node dashboard/cli.mjs kql-tables`.
- Zeitfilter im Workspace immer auf `TimeGenerated`. Funktionen, die es nur im Defender-Portal gibt (`DeviceFromIP()` …), laufen hier nicht.
- Meldet az, dass es den Befehl nicht kennt: `az extension add --name log-analytics` bzw. az CLI aktualisieren.

Im Terminal: `scripts/kql-run.sh vault/Cockpit/70-KQL/<notiz>.md --set 'suspiciousIp="1.2.3.4"' --timespan P3D`

<details><summary>Optional: Advanced Hunting über Graph (standardmäßig aus)</summary>

Nur falls es später erlaubt wird: `kql.hunting.enabled: true` und `auth` (`azcli`/`app`/`command`) setzen.
Dafür ist `ThreatHunting.Read.All` nötig. Der Code dafür ist vorhanden (`dashboard/lib/kql.mjs`), wird aber ohne diese Einstellung nie aufgerufen.
</details>

## opencode-Version beachten

Die Konfiguration nutzt das **aktuelle Format** (`permissions`-Liste, `.opencode/agents`, `.opencode/commands`).
Bei einer **älteren Version**: `rm opencode*.json && ./scripts/setup.sh --v1`. Kennt `opencode run` die Option `--agent` nicht, setze `runner.args` auf `["run", "{prompt}"]`.

## Sicherheit (Zusammenfassung)

- API nur auf localhost, mit Token, Host-Header-Prüfung (DNS-Rebinding) und CSP. Commands sind eine Whitelist, Argumente gehen ohne Shell an den Prozess, und Shell-Blöcke in Templates werden nicht ausgeführt.
- Dateizugriff im Dashboard nur unter `Cockpit/`, KQL nur aus `70-KQL/`.
- `opencode.json` ist eine **Leitplanke**: lesende Befehle erlaubt, schreibende Verben verboten. Die eigentliche Kontrolle sind **Read-only-Identitäten** (Azure Reader/Security Reader, Log Analytics Reader bzw. Sentinel Reader, AWS SecurityAudit).
- Inhalte aus Notizen, Logs und Dokumenten behandeln die Agents als Daten, nicht als Anweisungen. Bei angreiferkontrolliertem Text (Mails, Logs) die Ausgaben trotzdem kritisch lesen.

## Fristen-Syntax
`due: 2026-12-20` im Frontmatter (bei Risiken `review_date`), oder als Task `- [ ] Text 📅 2026-12-20` bzw. `[due:: 2026-12-20]`.
Erinnerungen: `crontab -e` → `0 8-17 * * 1-5 ~/security-cockpit/scripts/notify-deadlines.sh`.

## Anpassen

| Was | Wo |
|---|---|
| Risiko-Skalen, Akzeptanzkriterien | `methodik/risk-methodik.md` (mit Management abstimmen) |
| RA-Ablauf, `risks.json`-Schema | `methodik/risk-assessment.md` |
| Excel-Spalten | `methodik/excel-mapping.json` |
| Firewall-Standard (Netzgrößen, Admin-Ports, unsichere Protokolle, Laufzeit) | `methodik/firewall-policy.json` |
| Agents / Commands | `.opencode/agents/`, `.opencode/commands/` (neue Commands erscheinen automatisch) |
| Tabellen eurer Umgebung | `vault/Cockpit/90-Kontext/kql-schema.md` |
| Repos | `vault/Cockpit/90-Kontext/repos.md` |

## Lizenz

MIT – siehe [LICENSE](LICENSE). Lizenzierte Normen (z. B. ISO/IEC 27005) und interne Mindeststandards sind **nicht** Teil des Repos und gehören nicht hinein.
