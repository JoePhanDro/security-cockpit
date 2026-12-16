# Risiko-Methodik nach ISO/IEC 27005:2022 (Cockpit-Standard)

> ISO/IEC 27005 gibt den **Prozess** vor, nicht die Skalen. Die Skalen und Akzeptanzkriterien unten sind ein
> Vorschlag und müssen vom Team bzw. Management festgelegt und freigegeben werden (Kontext/Kriterien, Kap. 6/7).
> Die Felder sind so gewählt, dass sie später nach ServiceNow IRM übertragbar sind.

## Prozess (ISO/IEC 27005, vereinfacht)

```
Kontext & Kriterien ─► Risikoidentifikation ─► Risikoanalyse ─► Risikobewertung ─► Risikobehandlung ─► Akzeptanz
        ▲                                                                                           │
        └──────────── Überwachung & Review  ◄────  Kommunikation & Konsultation  ◄──────────────────┘
```

1. **Kontext & Kriterien**: Scope, interne/externe Anforderungen (z. B. NIS2, DSGVO, Kundenverträge),
   Risiko-Kriterien (Skalen, Akzeptanzkriterien) – siehe unten.
2. **Identifikation** – zwei zulässige Ansätze, je Risiko im Feld `approach` angeben:
   - `event-based` (ereignisbasiert): strategische Szenarien aus **Risikoquellen** und **Ereignissen**,
     ohne Asset-Detaillierung. Gut für Management-Sicht und neue Themen.
   - `asset-based` (assetbasiert): **Asset** + **Bedrohung** + **Schwachstelle** → Szenario. Gut für technische
     Detailanalysen, Threat Models, Systeme.
3. **Analyse**: **Konsequenz** (Auswirkung) und **Likelihood** des Risikoszenarios bestimmen → **Risikoniveau**.
   Vorhandene Controls berücksichtigen (inhärent vs. aktuell vs. Rest).
4. **Bewertung**: Risikoniveau gegen **Akzeptanzkriterien** vergleichen → priorisieren.
5. **Behandlung** – Optionen nach ISO/IEC 27005:
   | `treatment` | Bedeutung |
   |---|---|
   | `modify` | Risiko modifizieren: Controls einführen/verbessern (Likelihood und/oder Konsequenz senken) |
   | `retain` | Risiko tragen (bewusste Entscheidung des Risk Owners, dokumentiert) |
   | `avoid` | Risiko vermeiden: Aktivität/System einstellen oder ändern |
   | `share` | Risiko teilen: Versicherung, Dienstleister, Vertrag – Restrisiko bleibt zu bewerten |
   Bei `modify`: notwendige Controls bestimmen und mit **ISO/IEC 27001 Annex A** abgleichen (`annex_a:`), Maßnahmen
   mit Owner und `due` im Risikobehandlungsplan (Abschnitt in der Risiko-Notiz).
6. **Akzeptanz**: Restrisiko wird vom **Risk Owner** formal akzeptiert (`accepted_by`, `accepted_on`).
7. **Überwachung & Review**: `review_date` nach Risikoniveau; Trigger für außerplanmäßigen Review:
   Incident, wesentliche Architekturänderung, neues Threat Model, neue Bedrohungslage.

## Risikoszenario (Formulierung)

- event-based: **Risikoquelle** <wer/was> **verursacht Ereignis** <was> **mit Konsequenz** <Auswirkung auf Ziele>.
- asset-based: **Bedrohung** <wer/was> **nutzt Schwachstelle** <welche> **am Asset** <welches> **aus, was zu**
  <Verlust von Vertraulichkeit/Integrität/Verfügbarkeit + geschäftliche Folge> **führt**.

## Risiko-Kriterien (Vorschlag)

### Likelihood (12 Monate)

| Wert | Bezeichnung | Orientierung |
|---|---|---|
| 1 | sehr gering | < 5 %, hochspezialisierter Angreifer, mehrere Kontrollversagen nötig |
| 2 | gering | 5–20 %, bekannte Technik, wirksame Controls vorhanden |
| 3 | mittel | 20–50 %, gängige Technik, Controls lückenhaft |
| 4 | hoch | 50–80 %, in Branche/Konzern bereits beobachtet |
| 5 | sehr hoch | > 80 %, aktiv ausgenutzt oder bereits eingetreten |

### Konsequenz

| Wert | Bezeichnung | Orientierung (höchste zutreffende Dimension zählt) |
|---|---|---|
| 1 | unwesentlich | lokaler Ausfall < 4 h, keine sensiblen Daten, kein Außenbezug |
| 2 | gering | einzelne Systeme, < 1 Tag, interne Daten |
| 3 | mittel | Fachbereich betroffen, 1–3 Tage, vertrauliche Daten, Meldepflicht möglich |
| 4 | hoch | mehrere Standorte/Produktion, > 3 Tage, Meldepflicht, Reputationsschaden |
| 5 | kritisch | großflächiger Produktionsstillstand, schwere Rechts-/Vertragsfolgen, existenzbedrohend |

### Risikoniveau & Akzeptanzkriterien

Risikoniveau = Likelihood × Konsequenz.

| Niveau | Score | Akzeptanzkriterium (Vorschlag) | Review |
|---|---|---|---|
| niedrig | 1–4 | akzeptabel, Risk Owner | 12 Monate |
| mittel | 5–9 | akzeptabel mit Begründung, Risk Owner | 6 Monate |
| hoch | 10–16 | Behandlung erforderlich; `retain` nur durch Bereichsleitung/CISO | 3 Monate |
| kritisch | 20–25 | sofortige Behandlung; `retain` nur durch Geschäftsführung | 1 Monat |

## Felder im Frontmatter (`type: risk`)

| Feld | Inhalt |
|---|---|
| `id` | `R-YYYY-NNN` |
| `approach` | `event-based` / `asset-based` |
| `risk_source`, `event` | bei event-based |
| `asset`, `threat`, `vulnerability` | bei asset-based |
| `cia` | betroffene Schutzziele, z. B. `[C, I]` |
| `owner` | Risk Owner (Person/Rolle, nicht „IT“) |
| `likelihood`, `consequence`, `score` | aktuelle Bewertung (mit bestehenden Controls) |
| `residual_likelihood`, `residual_consequence`, `residual_score` | nach geplanter Behandlung |
| `treatment` | `modify` / `retain` / `avoid` / `share` |
| `annex_a` | betroffene/geplante Controls nach ISO/IEC 27001:2022 Annex A, z. B. `[A.8.5, A.8.16]` |
| `status` | `identified` → `analysed` → `in-treatment` → `accepted` / `closed` |
| `accepted_by`, `accepted_on` | formale Akzeptanz des Restrisikos |
| `review_date` | nächster Review |
| `source` | Herkunft: `[[TM-…]]`, `[[INC-…]]`, Audit, Review … |
