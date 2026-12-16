---
description: Widget-Vorschlag aus natürlicher Sprache erzeugen (deklaratives YAML, Übernahme erst nach Freigabe)
agent: vault-keeper
hidden: true
---
Dateiname: **$1** – Wunsch des Nutzers: $ARGUMENTS

1. Lies `methodik/widgets.md` (Schema) und hole die vorhandenen Felder: `node dashboard/cli.mjs widget-fields`.
2. Schreibe **ausschließlich** die Datei `vault/Cockpit/_Cockpit/widget-proposals/$1` mit genau einem Objekt `widget:`
   nach Schema. Verwende nur Felder, die es laut `widget-fields` gibt. Kein anderer Dateizugriff schreibend.
3. Prüfe mit `node dashboard/cli.mjs widget-check` und korrigiere, bis die Datei gültig ist.
4. Erkläre in 2–3 Sätzen, was das Widget zeigt und welche Annahmen du getroffen hast (z. B. Status-Werte).
