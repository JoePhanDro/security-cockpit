# Threat-Modeling-Methodik (Cockpit-Standard)

Leitfragen (Threat Modeling Manifesto): Woran arbeiten wir? Was kann schiefgehen?
Was tun wir dagegen? Haben wir gut genug gearbeitet?

## Ablauf

1. **Scope & Annahmen**: System, Version, Geschäftszweck, Datenklassifizierung, Annahmen, Out-of-Scope.
2. **Modell (DFD)**: Elemente mit stabilen IDs
   - `E-n` External Entity · `P-n` Prozess · `D-n` Datenspeicher · `F-n` Datenfluss · `TB-n` Trust Boundary
   - je Datenfluss: Quelle → Ziel, Protokoll, AuthN, Verschlüsselung, Daten(klassen), kreuzt welche TB.
3. **Threats**: STRIDE pro Element
   - External Entity: S, R · Prozess: S, T, R, I, D, E · Datenspeicher: T, R, I, D · Datenfluss: T, I, D
   - Jede Threat: `T-n`, Kategorie, betroffene Elemente, Szenario (1–3 Sätze), MITRE ATT&CK-Technik falls sinnvoll,
     Likelihood/Impact nach `risk-methodik.md`.
   - Fokus auf Flüsse, die Trust Boundaries kreuzen. Lieber 15 gute als 60 generische Threats.
4. **Controls**: `C-n`, vorhanden/geplant, welche Threats sie adressieren, Owner, `due`.
5. **Ergebnis**: Restrisiken → Kandidaten für das Risk Register (`60-Risks/`), fehlende Detections → KQL-Backlog.

## Ablage

- `65-ThreatModels/TM-<system>.md` – lesbare Fassung (Template `_Templates/threatmodel.md`), **führend**.
- `65-ThreatModels/TM-<system>.cdx.json` – Export für Precogly (siehe `tmbom-hinweise.md`).
- `65-ThreatModels/TM-<system>.mmd` optional – Mermaid-DFD (Obsidian rendert ```mermaid direkt in der Notiz).

## Qualitätskriterien

- Jede Threat ist an mindestens ein Element gebunden und hat eine Bewertung.
- Jede Threat mit L×I ≥ 10 hat entweder ein Control oder einen Risiko-Kandidaten.
- Annahmen sind explizit; „offen:“-Punkte sind aufgelistet.
