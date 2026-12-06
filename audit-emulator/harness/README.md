# Chess-Gaming-JS-Rev17-Audit — harness dos Grupos A e B

Baseline congelada: Rev17-Fix aprovada na revisão cruzada.
Fingerprint esperado: `728b48108cc7b3c0c694946ca2500dff66f66a665131204b6b721cfbb7466e1c`
SHA-256 esperado das regras: `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`

## 1. O que isto é e o que não é

Esta é uma **primeira versão funcional** do harness de auditoria dos Grupos A (rejeições
definitivas / recuperação não destrutiva) e B (publicações uncertain), construído inteiramente
em cima dos módulos reais de produção (`setupOnlineLobby()`, `publishState()`,
`reconcilePublication()`, `decideReconciliation()`) — nenhuma dessas funções foi reimplementada.

**Nenhum arquivo de produção foi alterado.** Toda a infraestrutura de isolamento (loader + shims)
vive exclusivamente em `audit-emulator/harness/`.

Esta entrega **não foi executada de ponta a ponta** nesta sessão: o ambiente de geração não tem
acesso a `registry.npmjs.org` (sem `npm install` possível) nem ao Firebase Emulator rodando. Ver
a seção 4 ("o que foi e o que não foi executado") para a lista exata.

## 2. Por que existe um loader — o achado que motivou tudo isto

`src/script/systems/onlineLobby.js::services()` (produção, inalterado) importa o SDK do Firebase
**dinamicamente do CDN real** (`https://www.gstatic.com/firebasejs/10.14.1/...`), faz login
anônimo real e usa `firebaseConfig.js`, que aponta para o projeto de produção
(`chess-game-js-default-rtdb.firebaseio.com`). **Não existe, em nenhum lugar do código de
produção, uma chamada a `connectDatabaseEmulator()` ou `connectAuthEmulator()`** (confirmado por
busca em todo `src/`). Chamar `setupOnlineLobby()` sem nenhuma intervenção conectaria de verdade
ao banco de produção.

A solução adotada (Opção 1, autorizada) nunca toca `onlineLobby.js` nem `firebaseConfig.js`:
um *module customization hook* do Node (`node:module`'s `register()`, mecanismo oficial desde o
Node 20.6/21 — **não** `--experimental-loader`) intercepta especificamente as três strings de
importação do CDN que `onlineLobby.js` usa e as redireciona para três arquivos locais
(`firebase-shim-{app,auth,database}.mjs`), que por sua vez usam o pacote npm `firebase` real e
força `connectAuthEmulator()`/`connectDatabaseEmulator()` **antes** de qualquer instância de
app/auth/database ser devolvida ao chamador — portanto antes de `onlineLobby.js` poder executar
qualquer autenticação, leitura, escrita ou listener.

## 3. Arquitetura

```
coordinator.mjs            — roda o preflight; se passar, sobe os dois clientes; orquestra cenários
  └─ supervise.mjs          — spawn/supervisão de processos filhos (mesmo código usado por P09)
  └─ preflight.mjs          — P01-P10 (bateria de segurança da PRÓPRIA infraestrutura)
       ├─ probe-tcp.mjs      — sonda TCP sem dependências
       ├─ probe-import.mjs   — script-sonda usado por P01/P02/P07
       └─ dummy-child.mjs    — filho fictício usado só por P09

client-worker.mjs (x2, processos Node INDEPENDENTES — um para 'white', outro para 'black')
  └─ register-loader.mjs     — registra o hook (module.register); roda na thread principal
       └─ firebase-loader.mjs — hooks resolve()/load() (thread separada, própria do Node)
            ├─ firebase-shim-app.mjs
            ├─ firebase-shim-auth.mjs
            └─ firebase-shim-database.mjs
  └─ network-barrier.mjs     — barreira best-effort (fetch/http/https/WebSocket)
  └─ dom-stub.mjs             — DOM mínimo para setupOnlineLobby() inicializar fora do navegador
  └─ importa src/script/systems/onlineLobby.js (PRODUÇÃO, inalterado)

scenarios/group-a.mjs, scenarios/group-b.mjs — cenários, dirigidos via IPC coordenador↔clientes
```

Cada cliente é um **processo Node independente** (não duas chamadas de `setupOnlineLobby()` no
mesmo processo) — motivado pelo achado de que `servicesPromise`, `serverTimeOffset`,
`activePublicationCount`, `connectionGeneration`, `lastKnownConnected` e
`publicationInstrumentationSeq` são variáveis de nível de módulo em `onlineLobby.js`,
compartilhadas entre chamadas no mesmo processo — duas instâncias no mesmo processo contaminariam
exatamente o que os Grupos B/C precisam medir (geração de conexão, publicações pendentes). A
comunicação coordenador↔clientes é só IPC de controle (`child_process` com `stdio: [...,'ipc']`);
a sincronização da partida em si acontece exclusivamente via o Firebase Emulator real.

## 4. O que foi e o que não foi executado nesta sessão

| Componente | Status | Evidência |
|---|---|---|
| `node --check` em todos os 17 arquivos novos (`*.mjs`) | **Executado, sintaxe válida** | `node --check <arquivo>` para cada um, saída `OK` |
| `harness/preflight.mjs` (P01, P02, P03, P06, P07, P09) | **Executado de verdade, nesta sessão, sem nenhuma dependência além do Node** | Log completo abaixo (seção 6) |
| `harness/preflight.mjs` (P04/P05 — detecção) | **Executado** (sonda TCP real contra 127.0.0.1:9000/9099 — ambos reportam "indisponível", corretamente, já que nenhum Emulator está rodando aqui) | Log abaixo |
| `harness/preflight.mjs` (P04/P05 — consequência completa, P08, P10 positivo) | **Não executável aqui** — exige o pacote npm `firebase` instalado e os dois Emulators (Auth+Database) rodando | `preflight.mjs` reporta `NAO_EXECUTAVEL_AQUI`, nunca `PASS`, para esses itens |
| `client-worker.mjs`, `coordinator.mjs`, `scenarios/*.mjs` | **Escritos e verificados por leitura + sintaxe; NÃO executados** | Dependem de `firebase` (npm) + Emulators reais |
| `tests/online-reconciliation.mjs` (43 verificações da árvore de decisão pura) | **Já executado na rodada de revisão cruzada anterior** (reaproveitado aqui como evidência de cobertura do Grupo B na camada de decisão pura, não reexecutado nesta entrega) | Ver REV17_DELIVERY.md / relatório de revisão cruzada |
| Grupo E (`fixtures.mjs`/`integration.mjs`) | **Preservados, não modificados; não reexecutados nesta entrega** — autorização pede reexecução completa no Termux antes da aprovação estável | Ver seção 7 |

Nenhum resultado de cenário do Grupo A/B foi classificado como `pass`/`fail` de execução real
nesta sessão — os arquivos de cenário existem e estão prontos para rodar assim que o ambiente
permitir.

## 5. Limitações conhecidas desta primeira versão (honestas, não escondidas)

- **A2** (esgotamento das 3 tentativas): o harness ainda não instrumenta `publishState()` para
  contar tentativas/margens de fora — o cenário produz uma disputa real entre duas chamadas
  concorrentes, mas a classificação fina ("exatamente 3 tentativas, margens 1500/2250/2750ms")
  exige ler `instrumentLog`/diagnósticos (`exportPublicationDiagnostics`), não implementado ainda.
- **A3**: usa um `round` divergente para produzir uma rejeição determinística, em vez de
  reproduzir a condição de corrida natural que gera `permission_denied` real após as 3 tentativas
  — classificado `synthetic-injection`, nunca apresentado como a condição natural.
- **B3** (desconexão real via `goOffline`/`goOnline`): não implementado — `client-worker.mjs` só
  expõe a API devolvida por `onReady` (`publishState`/`reconcilePublication`/`onlineAction`), que
  não inclui a instância bruta de `database`. Precisaria de uma extensão do protocolo IPC.
- **B4** (geração de conectividade): `connectionGeneration` é uma variável de módulo privada de
  `onlineLobby.js`, não exportada — não observável a partir de fora sem alterar produção (o que
  não foi autorizado). Registrado como lacuna, não contornado.
- A barreira de rede (`network-barrier.mjs`) cobre `fetch`, `http`, `https` e `WebSocket` global —
  **não** cobre um uso direto de `node:net` por alguma dependência transitiva do pacote `firebase`.
  A defesa primária continua sendo a shim (nenhuma instância de serviço sai dela sem já estar
  conectada ao Emulator), não esta barreira.
- `browserSessionPersistence` é substituída por `inMemoryPersistence` do SDK — diferença de
  ambiente documentada (seção 6 da autorização), nunca tratada como prova do comportamento de
  persistência em navegador real.

## 6. Log real do preflight (executado nesta sessão)

```
[PASS] P01 — AUDIT_EMULATOR ausente → execução abortada
        IMPORT_BLOCKED: Only URLs with a scheme in: file and data are supported by the default ESM loader. Received protocol 'https:'
[PASS] P02 — Loader não registrado → abortado antes da importação de produção
[PASS] P03 — Endereço/porta remotos rejeitados pela validação local
[NAO_EXECUTAVEL_AQUI] P04/P05 — database=indisponível, auth=indisponível (nenhum Emulator rodando aqui)
[PASS] P06 — Configuração local coerente (projectId/namespace/databaseURL)
[PASS] P07 — Importação do CDN não reconhecida → falha explícita sem fallback de rede
[NAO_EXECUTAVEL_AQUI] P08 — exige firebase + Emulators reais
[PASS] P09 — Morte inesperada de um filho → coordenador encerra com segurança
[NAO_EXECUTAVEL_AQUI] P10 — pendente de P04/P05/P08 reais

Resultado: nenhuma falha real; checagens dependentes de dependências ausentes continuam pendentes.
EXIT CODE: 0
```

Reproduzível com: `node harness/preflight.mjs` (sem qualquer dependência npm).

## 7. Comandos para Termux

Pressupõe que vocês já têm Java e o `firebase-tools` funcionando (reaproveitar a instalação
anterior do diretório `audit-emulator`, sem reinstalar). **Verifiquem antes** (pedido explícito
da seção 7/9 da autorização — não presumimos a versão aqui):

```sh
node --version
npm --version
java -version
```

Preflight isolado (sem dependências, roda em qualquer Node ≥ 20.6, recomendado rodar primeiro):

```sh
cd audit-emulator
node harness/preflight.mjs; echo "EXIT=$?"
```

Instalação (só se `node_modules` ainda não existir neste diretório — reaproveitem se já existir):

```sh
cd audit-emulator
npm install
```

Bateria completa dos Grupos A/B (sobe Auth+Database Emulator, roda o coordenador, preserva o
código de saída com `pipefail`):

```sh
cd audit-emulator
set -o pipefail
npm run audit:rev17 2>&1 | tee rev17-audit-$(date +%Y%m%d-%H%M%S).log
echo "EXIT=$?"
```

Bateria anterior (Grupo E, preservada e **re-exigida** pela autorização antes da aprovação
estável — seção 6):

```sh
cd audit-emulator
set -o pipefail
npm run audit 2>&1 | tee grupo-e-$(date +%Y%m%d-%H%M%S).log
echo "EXIT=$?"
```

Notas de compatibilidade Node/Termux:
- `node:module`'s `register()` é estável desde o Node 20.6/21. Não testado neste Termux
  especificamente — se a versão reportada por `node --version` for anterior a 20.6, o loader não
  vai funcionar e isso deve ser reportado como impedimento concreto antes de qualquer alteração em
  `services()`/`firebaseConfig.js` (a Opção 2 continua não autorizada até então).
- Processos filhos usam `child_process.spawn` com `stdio:[...,'ipc']` — padrão do Node, sem
  dependência de shell específico do Termux.
- Portas fixas usadas: `9000` (Database Emulator, igual à bateria anterior), `9099` (Auth
  Emulator, nova — adicionada a `firebase.json`/`package.json` desta entrega, documentado abaixo).

## 8. Arquivos novos ou modificados nesta entrega

Novos (todos em `audit-emulator/harness/`, nenhum em `src/`):
`config.mjs`, `register-loader.mjs`, `firebase-loader.mjs`, `firebase-shim-app.mjs`,
`firebase-shim-auth.mjs`, `firebase-shim-database.mjs`, `network-barrier.mjs`, `probe-tcp.mjs`,
`probe-import.mjs`, `supervise.mjs`, `dummy-child.mjs`, `preflight.mjs`, `dom-stub.mjs`,
`client-worker.mjs`, `coordinator.mjs`, `scenarios/group-a.mjs`, `scenarios/group-b.mjs`, este
`README.md`, `COVERAGE.md`.

Modificados — **somente infraestrutura de auditoria, nunca produção**:
- `audit-emulator/firebase.json`: acrescentado o bloco `"auth":{"host":"127.0.0.1","port":9099}`
  (o Grupo A/B precisa do Auth Emulator; a bateria anterior, só de `database`, continua intacta e
  roda com `--only database` como antes).
- `audit-emulator/package.json`: acrescentados os scripts `audit:preflight` e `audit:rev17`; o
  script `audit` (Grupo E) permanece byte-a-byte o mesmo.

Confirmadamente **não modificados** (ver seção 9 para a verificação): todo `src/script/`,
`database.rules.json` (raiz e `audit-emulator/`), `fixtures.mjs`, `integration.mjs`, `tests/`.

## 9. Integridade da baseline

Confirme sempre antes de aprovar qualquer resultado:

```sh
node scripts/build-fingerprint.mjs verify
sha256sum database.rules.json audit-emulator/database.rules.json
```

Esperado: fingerprint `728b48108cc7b3c0c694946ca2500dff66f66a665131204b6b721cfbb7466e1c`; ambos
os hashes `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`.
