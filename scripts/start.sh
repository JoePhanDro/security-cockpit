#!/usr/bin/env bash
# Startet das Dashboard (nur 127.0.0.1) und öffnet den Windows-Browser mit Zugriffstoken.
# COCKPIT_OPEN=0 ./scripts/start.sh  → Browser nicht automatisch öffnen
set -euo pipefail
cd "$(dirname "$0")/.."
export COCKPIT_OPEN="${COCKPIT_OPEN:-1}"
# Schnelle Diagnose ohne Cloud-Aufrufe; Fehler anzeigen, aber trotzdem starten
if ! node dashboard/cli.mjs doctor --quick > /tmp/cockpit-doctor.txt 2>&1; then
  grep -E "✘|→" /tmp/cockpit-doctor.txt || true
  echo "(vollständig: node dashboard/cli.mjs doctor)"; echo
fi
exec node dashboard/server.mjs
