#!/usr/bin/env bash
# Executa harness/coordinator.mjs uma vez, em modo baseline (original),
# phase1 e phase2a (controles aprovados) ou corrected (candidato Fase 2B), dentro
# de um Firebase Realtime Database Emulator LOCAL e descartável.
#
# Cada chamada deste script inicia (via `firebase emulators:exec`) uma
# instância NOVA e isolada do Emulator, que é encerrada ao final da execução
# — não há reaproveitamento de estado entre uma chamada "baseline" e uma
# chamada "corrected" subsequente, mesmo rodando no mesmo runner de CI:
# nenhum dado da execução baseline sobrevive para a execução corrigida.
#
# Uso:
#   ./run-differential.sh baseline     # regras de fixtures/database.rules.baseline.json
#   ./run-differential.sh phase1       # fixture da Fase 1 aprovada
#   ./run-differential.sh phase2a      # fixture da Fase 2A aprovada
#   ./run-differential.sh corrected    # regras candidatas Fase 2B
set -euo pipefail
mode="${1:?uso: run-differential.sh baseline|phase1|phase2a|corrected}"
case "$mode" in
  baseline)  unset AUDIT_PHASE1_BASELINE AUDIT_PHASE2A_BASELINE; export AUDIT_RULES_FILE="$(pwd)/fixtures/database.rules.baseline.json" ;;
  phase1) unset AUDIT_PHASE2A_BASELINE; export AUDIT_PHASE1_BASELINE=1 AUDIT_RULES_FILE="$(pwd)/fixtures/database.rules.phase1.json" ;;
  phase2a) unset AUDIT_PHASE1_BASELINE; export AUDIT_PHASE2A_BASELINE=1 AUDIT_RULES_FILE="$(pwd)/fixtures/database.rules.phase2a.json" ;;
  corrected) unset AUDIT_RULES_FILE AUDIT_PHASE1_BASELINE AUDIT_PHASE2A_BASELINE ;;
  *) echo "modo desconhecido: $mode (use baseline|phase1|phase2a|corrected)" >&2; exit 64 ;;
esac

export CI=true FIREBASE_CLI_DISABLE_UPDATE_CHECK=true NO_PROXY=127.0.0.1,localhost
unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy

mkdir -p artifacts
cli=./node_modules/.bin/firebase
set +e
"$cli" emulators:exec --project demo-chess-audit --only auth,database --config firebase.json \
  "node harness/coordinator.mjs" > "artifacts/differential-${mode}.log" 2>&1
code=$?
set -e
printf '%s\n' "$code" > "artifacts/differential-${mode}-exit-code.txt"
echo "[run-differential] modo=${mode} exit=${code} — log em artifacts/differential-${mode}.log"
exit "$code"
