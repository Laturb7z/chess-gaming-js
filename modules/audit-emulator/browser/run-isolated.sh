#!/usr/bin/env bash
set -euo pipefail
test "$(ip -o link show | wc -l)" -eq 1
export CI=true FIREBASE_CLI_DISABLE_UPDATE_CHECK=true NO_PROXY=127.0.0.1,localhost
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
cli=./node_modules/.bin/firebase
run() {
  "$cli" emulators:exec --project demo-chess-audit --only "$1" --config ../firebase.json "$2"
}
# Cada controle de indisponibilidade usa um processo de emulador separado.
mkdir -p artifacts
node --test late.test.mjs
rm -f artifacts/PB05.json artifacts/PB06.json artifacts/report.json artifacts/combined.json
set +e
run database 'AUDIT_PROBE=PB05 timeout 90s node preflight.mjs'; a=$?
run auth 'AUDIT_PROBE=PB06 timeout 90s node preflight.mjs'; b=$?
run auth,database 'AUDIT_PHASE=6 timeout 900s node preflight.mjs'; c=$?
set -e
node merge-reports.mjs "$a" "$b" "$c"
