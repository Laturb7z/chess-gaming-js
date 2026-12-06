# Rev17-Audit-Fix

Baseline de produção congelada. Esta revisão corrige o gate circular, o contrato de publicação, critérios de sucesso, contexto de reconciliação e códigos de saída. Cada cenário usa novos processos. P08 cria uma sala local e verifica UIDs distintos, papéis e eventos de conexão; P10 só é emitido depois. A sonda TCP isolada não comprova identidade do serviço. A barreira de rede continua best-effort.

A1/A2/A4 verificam resultado committed e leitura pelo outro cliente, incluindo ply, estado e orçamento. Fixtures e4/e5 validadas pelo moveValidator real, não snapshots completos de chess-game.js. A3 testa guard estrutural, não esgotamento de margens: permanece pendente. B1 exige motivo exato; B2 usa contexto válido sintético e controle positivo. B3 expõe goOffline/goOnline mas não comprova falha durante publicação; B4 permanece não implementado. Grupos C/D continuam pendentes de navegador. Nenhuma aprovação integrada é declarada.

## Execução (Termux)

Na raiz extraída, execute `node --version`, `npm --version`, `java -version`, `node scripts/build-fingerprint.mjs verify`. Depois:

```bash
cd audit-emulator
npm install
set -o pipefail
npm run audit:preflight 2>&1 | tee preflight-fix.log
npm run audit 2>&1 | tee audit-anterior.log
npm run audit:rev17 2>&1 | tee audit-rev17-fix.log
```

Preflight isolado retorna 2 enquanto P08 não for executado pelo coordenador. Exit 0 significa cobertura completa, 1 falha, 2 pendência. Não ignorar falhas. O README e COVERAGE originais descrevem a entrega anterior; este adendo prevalece nos pontos alterados.

## Verificações locais

Node 22.16.0; sintaxe dos módulos, fixtures legais, preflight local (6 PASS, 3 registros pendentes incluindo P04/P05 combinado, exit 2), fingerprint e hashes. SDK/Emulator não executados. A integração pode revelar outros problemas. Não executar contra produção.
