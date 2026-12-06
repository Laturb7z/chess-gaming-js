# Rev17-Audit-Fix2 — complementação dos cenários A3/B3/B4

Entrega em resposta a "Rev17-Audit — Complementação dos cenários A3/B3/B4". Base de partida: o
pacote Rev17-Audit-Fix já fechado (RA17-01 a RA17-05 fechados por revisão de código; RA17-06 sem
necessidade de migração nesta rodada; RA17-07 não investigado nesta entrega — ver seção própria
abaixo). Nenhum módulo de produção, nenhuma regra do Firebase e nenhum arquivo fora de
`audit-emulator/harness/` foi tocado. Rev18 não foi iniciado. Margem adaptativa não foi
implementada.

## AVISO DE EXECUÇÃO

Idêntico ao de todas as entregas anteriores: todo o código novo foi escrito e verificado por
leitura, por `node --check` (6/6 arquivos) e por análise direta das regras reais do Firebase
(`database.rules.json`) e do código real de `onlineLobby.js`/`onlineReconciliation.js` — nunca por
execução de ponta a ponta nesta sessão, que continua sem acesso a `firebase`/Firebase Emulator reais
(sem acesso de rede para `npm install`). A aprovação definitiva de cada cenário novo (PASS real,
não apenas "implementado e analisado") depende da primeira execução real no ambiente dos
auditores, exatamente como já ocorreu para os cenários A1/A2/A4/B1/B2.

## O que mudou, por cenário

### A3 (preservado)

Sem alteração de comportamento. Só o rótulo foi reforçado para deixar inequívoco que se trata de
uma rejeição ESTRUTURAL da aplicação (round divergente), nunca de uma rejeição real do servidor —
agora que A3.1 cobre esse segundo caso, a distinção precisava ficar explícita no próprio arquivo,
não só na documentação.

### A3.1 (novo) — rejeição recuperável real sob condição temporal sinteticamente induzida

Mecanismo novo na shim do Database (`firebase-shim-database.mjs`, seção 1): intercepta
exclusivamente o `ref()`/`onValue()` que `onlineLobby.js` usa para `.info/serverTimeOffset` e, só
enquanto `setOffsetInjection(ms)` estiver ativo, entrega ao callback real de produção um valor
sintético no lugar do valor reportado pelo Emulator. Nenhuma regra, transação ou `publishState()` é
alterada — é o mesmo cálculo real de margem/orçamento de produção, só que alimentado com uma
estimativa de tempo de servidor deliberadamente divergente da realidade no lado do cliente.

A direção e a magnitude do deslocamento (`-6000ms`) não foram escolhidas por tentativa e erro: vêm
de uma leitura direta das regras reais de validação de `budgetWhite`/`budgetBlack`
(`database.rules.json`), que limitam o novo orçamento gravado a uma janela
`[cálculo-com-now-real - 3000ms, cálculo-com-now-real]`. Um `serverTimeOffset` negativo maior, em
módulo, que a maior margem real (2750ms) faz o cliente propor, nas três tentativas, um orçamento
acima do limite superior dessa janela — uma rejeição `permission-denied` genuína do servidor em
todas as três, sem nunca acionar o guard de "orçamento esgotado" do próprio laço de retry (que usa
a mesma estimativa corrompida, na mesma direção permissiva). O raciocínio completo está comentado
em `scenarios/group-a.mjs`, junto do cenário.

Classificação: `synthetic-temporal-condition-real-transaction`. Critério de aprovação: PASS só
quando a cadeia completa (três margens reais, rejeição `permission-denied` real, estado remoto
intacto, `reconcilePublication()` real retornando `recovered`, republicação e continuidade
confirmadas) for de fato observada; caso contrário, `inconclusive`, nunca forçado.

### A3.2 (novo) — expiração real do orçamento (caminho de timeout)

Caminho de código deliberadamente DIFERENTE de A3.1: aqui o orçamento de fato se esgota — sem
nenhuma condição induzida — e `publishState()` é chamado depois disso. Usa um orçamento real curto
(8000ms/incremento 0), configurável por variável de ambiente só para este cenário
(`AUDIT_INITIAL_TIME_MS`/`AUDIT_INCREMENT_TIME_MS`, lidas por `client-worker.mjs`; ver
`coordinator.mjs`, `spawnPair(extraEnv)`) — nenhum outro cenário usa essas variáveis, e o padrão
permanece 300000ms/5000ms.

**Achado de fronteira, registrado honestamente**: a execução real deste cenário pode revelar que
`publishState()`, por si só, não impede a submissão de um lance após expiração real do orçamento do
lado que move (o pior que a regra faz é gravar o orçamento como `0`, um valor válido). A prevenção
dessa interação específica pertence à camada de `chess-game.js` (Grupo C/D), fora do alcance deste
harness em Node — a mesma fronteira já documentada para os Grupos C/D, agora com uma linha nova na
tabela de cenários obrigatórios (ver `GROUPS-C-D-SPEC.md`, adendo desta entrega). Quando esse for o
resultado real observado, o cenário relata `inconclusive` com essa explicação, nunca um `fail` nem
um `pass` indevido.

### B3 — desconexão real sincronizada com a entrada real em `runTransaction`

Mecanismo novo na shim (seção 2): `runTransaction()` da shim sinaliza, via `shimEvents()`, o
instante exato em que o código de produção está prestes a invocar o `runTransaction()` real do SDK,
e aguarda um release explícito antes de repassar a chamada — nunca substitui o resultado da
transação nem fabrica uma rejeição do SDK. O cenário aguarda esse sinal real, só então chama
`goOffline()` real e libera o portão: o que acontece depois é o comportamento real do SDK contra o
Emulator estando offline, registrado sem presumir qual será.

Classificação: `synthetic-sync-real-operations`. PASS quando o SDK real rejeita/aborta com um erro
real; `inconclusive` quando a janela de entrada não é alcançada a tempo, ou quando o SDK real espera
a reconexão e confirma a transação (comportamento real, só que fora do caminho que este cenário
pretende exercitar).

### B4 — mudança real de conectividade entregue durante a janela de uma leitura real

Mecanismo novo na shim (seção 3): `get()` da shim obtém o resultado REAL de uma leitura contra o
Emulator (conteúdo nunca alterado) e, quando armado, retém só a ENTREGA desse resultado já obtido
até um release explícito. `connectionGeneration` continua privada a `onlineLobby.js` — nunca é lida
diretamente por este harness. O cenário prova o EFEITO real e observável de uma mudança de
conectividade real ocorrida durante essa janela: o próprio `decideReconciliation()` real
(`onlineReconciliation.js`, inalterado) rebaixa o desfecho para `blocked`/`conectividade-insuficiente`
quando `connectivitySufficient` é falso — confirmado por leitura direta dessa função nesta entrega
(ver trecho citado em `scenarios/group-b.mjs`).

Inclui o controle **B4-controle**, exigido pela autorização: mesma sincronização de entrega, sem
nenhuma mudança de conectividade, esperando `outcome: 'recovered'` — isola a causa do bloqueio de
B4 na instabilidade induzida, não na própria sincronização.

Classificação de ambos: `synthetic-sync-real-operations` (B4) / `real-read` (B4-controle).

### RA17-06 e RA17-07

- RA17-06 (aviso de depreciação de `module.register()`): sem necessidade de migração nesta rodada,
  conforme instruído — nenhuma mudança feita.
- RA17-07 (`npm test` não encerrando limpamente): NÃO investigado nesta entrega, conforme instruído
  ("investigar separadamente, caso seja possível reproduzir"). Nenhum `process.exit(0)` foi
  introduzido para mascarar o sintoma, e nenhuma causa foi atribuída ao Node ou ao npm sem
  evidência — o achado permanece em aberto, como relatado.

## Lista exata de arquivos modificados/adicionados nesta entrega

Modificados (todos dentro de `audit-emulator/harness/`, confirmado por `diff -rq` contra o pacote
Rev17-Audit-Fix — nenhum outro arquivo do pacote difere):

- `client-worker.mjs` — orçamento/incremento configuráveis por variável de ambiente (só para A3.2);
  seis novos handlers IPC (`set-offset-injection`, `clear-offset-injection`, `arm-transaction-gate`,
  `release-transaction-gate`, `arm-read-gate`, `release-read-gate`, `shim-events`); comentário do
  protocolo IPC atualizado.
- `coordinator.mjs` — `spawnPair()` aceita um `extraEnv` opcional, usado só por A3.2.
- `firebase-shim-database.mjs` — três mecanismos novos, todos aditivos (ver seções 1-3 no próprio
  arquivo): injeção de `serverTimeOffset`, portão de entrada em `runTransaction`, portão de entrega
  em `get()`; log próprio da shim (`shimEvents()`).
- `scenarios/common.mjs` — três helpers novos: `raw()` (variante permissiva de `call()`),
  `waitForShimEvent()`, `waitReconnected()`. Nenhuma função pré-existente foi alterada.
- `scenarios/group-a.mjs` — A3 preservado (rótulo reforçado); A3.1 e A3.2 adicionados.
- `scenarios/group-b.mjs` — B1/B2 preservados sem alteração; B3 reescrito com o novo mecanismo de
  sincronização; B4 e B4-controle adicionados.

Documentação atualizada:

- `COVERAGE.md` — taxonomia PASS/FAIL/INCONCLUSIVE/NOT_IMPLEMENTED; linhas novas para
  A3.1/A3.2/B3/B4/B4-controle; critérios objetivos de aprovação desta entrega.
- `GROUPS-C-D-SPEC.md` — adendo com o achado de fronteira de A3.2 (nova linha na tabela de cenários
  obrigatórios do Grupo C/D).
- `AUDIT-FIX2.md` (este arquivo) — novo.

Nenhum outro arquivo (incluindo todos os módulos de produção, `database.rules.json`,
`preflight.mjs`, `supervise.mjs`, `network-barrier.mjs`, `config.mjs`, `register-loader.mjs`,
`firebase-loader.mjs`, `firebase-shim-app.mjs`, `firebase-shim-auth.mjs`, `dom-stub.mjs`,
`probe-tcp.mjs`, `README.md`) foi tocado.

## Integridade preservada (reconfirmada nesta sessão)

- `BUILD_FINGERPRINT` (`src/script/chess-game.js`): `728b48108cc7b3c0c694946ca2500dff66f66a665131204b6b721cfbb7466e1c` — idêntico.
- SHA-256 de `database.rules.json` (raiz e `audit-emulator/`): `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68` — idêntico, e os dois arquivos continuam byte a byte idênticos entre si.
- `diff -rq` contra o pacote Rev17-Audit-Fix: nenhuma diferença fora dos seis arquivos listados acima.
- `node --check`: 6/6 arquivos novos/modificados válidos sintaticamente.

## Atualização no Termux SEM reinstalar dependências

Como o Rev17-Audit-Fix já está instalado, nenhuma dependência mudou (nenhum `package.json` foi
tocado) — basta substituir os seis arquivos modificados e adicionar os dois novos, preservando
`node_modules/` e tudo o mais:

```
# a partir da raiz do projeto já instalado no Termux:
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/client-worker.mjs                 audit-emulator/harness/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/coordinator.mjs                    audit-emulator/harness/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/firebase-shim-database.mjs         audit-emulator/harness/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/scenarios/common.mjs               audit-emulator/harness/scenarios/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/scenarios/group-a.mjs              audit-emulator/harness/scenarios/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/scenarios/group-b.mjs              audit-emulator/harness/scenarios/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/COVERAGE.md                        audit-emulator/harness/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/GROUPS-C-D-SPEC.md                 audit-emulator/harness/
cp Chess-Gaming-JS-Rev17-Audit-Fix2/audit-emulator/harness/AUDIT-FIX2.md                      audit-emulator/harness/

# nenhum npm install é necessário (nenhuma dependência nova). Execução igual à da entrega anterior:
cd audit-emulator
npm run audit:preflight
npm run audit:rev17
```

Se preferir, descompacte o zip inteiro sobre a instalação existente (ele contém a árvore completa,
não só o delta) — o resultado final é idêntico, só que copia também os arquivos que já eram
idênticos entre as duas entregas.

## Fechamento desta entrega

Não consideramos a auditoria integrada aprovada só com esta entrega — A3.1/A3.2/B3/B4/B4-controle
continuam, como todos os cenários anteriores, "implementados, não executados" até a próxima rodada
real no Termux. Rev17-Fix permanece congelada e aprovada por revisão cruzada; a infraestrutura de
auditoria (Rev17-Audit-Fix) permanece a base aceita. Não iniciamos Rev18. Não implementamos margem
adaptativa. Nenhum módulo de produção nem regra do Firebase foi alterado.
