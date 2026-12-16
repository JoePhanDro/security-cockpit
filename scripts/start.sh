#!/usr/bin/env bash
# Startet das Dashboard (nur 127.0.0.1) und öffnet den Windows-Browser mit Zugriffstoken.
# COCKPIT_OPEN=0 ./scripts/start.sh  → Browser nicht automatisch öffnen
set -euo pipefail
cd "$(dirname "$0")/.."
export COCKPIT_OPEN="${COCKPIT_OPEN:-1}"
exec node dashboard/server.mjs
