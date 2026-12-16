---
description: Firewall-Change strukturiert prüfen und ticketfertigen Text erzeugen
agent: architect-reviewer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new change --title "<Titel>"`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Firewall-Anforderung: **$ARGUMENTS**

1. In strukturierte Regeln zerlegen und als Tabelle in die Change-Notiz schreiben
   (Quelle | Ziel | Port/Proto | Richtung | Begründung | Laufzeit | Owner). Fehlende Angaben leer lassen – nicht erfinden.
2. **Prüfung per Code (Pflicht):** `node dashboard/cli.mjs fw-lint "<pfad>" --write` – schreibt den Abschnitt
   „Prüfung (automatisch)“ mit Befunden (FW001–FW012) gegen `methodik/firewall-policy.json`. Bewerte nicht selbst neu,
   sondern ergänze nur fachlichen Kontext (z. B. warum eine Ausnahme vertretbar ist) unter „Prüfung (manuell)“.
3. Rückfragen aus den Befunden ableiten (fehlende Laufzeit, Owner, zu große Netze …) und unter „Rückfragen“ auflisten.
4. „Text für ServiceNow“: ticketfertig, mit Regeln, Begründung, Laufzeit, Ergebnis der automatischen Prüfung und
   offenen Auflagen. Bei Ergebnis „blockiert“ keinen Antragstext, sondern die nötigen Korrekturen.
5. `node dashboard/cli.mjs lint "<pfad>"` ausführen.
