# Rev17 — Entrega

Base: Rev16 (v1.1.0, auditado). Autorização: "Aprovação arquitetural e autorização de implementação —
Rev17", seção 17, encerrando a revisão cruzada com Sexta-feira (ChatGPT) e o usuário. Prioridades
mantidas na ordem acordada: (1) Segurança, (2) Consistência de estados/resultados, (3) Justiça dos
relógios, (4) Recuperação de falhas legítimas, (5) Desempenho. Objetivo: eliminar invalidações
indevidas de lances legítimos sob latência/instabilidade de rede, sem reduzir a capacidade de
detectar e bloquear inconsistências reais.

## 0. Revisão corretiva — resposta aos achados da revisão cruzada independente

Após a entrega inicial, uma revisão cruzada independente ("Revisão cruzada independente — Rev17")
confirmou o fingerprint do pacote, o hash das regras, a integridade do ZIP e as 35 verificações
unitárias originais, mas levantou 7 achados numerados (R17-01 a R17-07) e 4 observações
complementares, concentrados na integração entre `decideReconciliation()` e seus chamadores em
`chess-game.js`/`onlineLobby.js`. Cada achado foi verificado diretamente no código antes de
qualquer correção — nem todos eram bugs; alguns já estavam cobertos por um mecanismo pré-existente
da Rev16 que a revisão não tinha visibilidade para confirmar sem o código completo. Resultado:

| Achado | Prioridade | Veredito | O que mudou |
|---|---|---|---|
| R17-01 — interação liberada mesmo com falha de restauração | Alta | **Confirmado, corrigido.** | `reconcileUnconfirmedOwnMove()`: o ramo `recovered` agora verifica o retorno de `restoreLastConfirmedOnlineState()`; se `false`, nunca chama `clearOnlineSyncBlock()` nem exibe a mensagem de recuperação — permanece bloqueado com motivo `falha-na-restauracao`. |
| R17-02 — conectividade registrada mas não usada na decisão | Alta | **Confirmado, corrigido.** | `decideReconciliation()` ganhou o parâmetro `connectivitySufficient` (necessário, nunca suficiente): quando não há evidência de conexão estável antes/depois da leitura, os desfechos `confirmed`, `confirmed-advanced`, `recovered` e `timeout` são rebaixados para `blocked`. `reconcilePublication()` calcula esse valor a partir do mesmo rastreamento de `.info/connected` que já existia (só diagnóstico antes). |
| R17-03 — indexação da timeline na confirmação retroativa | **Alta — era o achado mais grave.** | **Confirmado, corrigido.** `extractTimelineStateAtPly()` usava `expanded[ply - 1]`, um índice de array, quando o array é alinhado pelo campo `ply` de cada entrada (a partir do primeiro lance, a timeline inclui uma âncora de ply 0), o que buscava sistematicamente a entrada do ply ANTERIOR ao pretendido. Na prática isso fazia `confirmed`/`confirmed-advanced` quase nunca disparar corretamente — e, pior, fazia `confirmed-advanced` cair em `invalidate` (invalidação indevida de partidas legítimas), o oposto exato do objetivo da Rev17. Corrigido para localizar a entrada pelo seu próprio campo `ply`. | Ver detalhe técnico na seção 0.1. |
| R17-04 — confirmação retroativa após avanço do adversário | Alta | **Investigado a fundo; risco não reproduzível no código atual, mas reforçado por defesa em profundidade.** | Ver seção 0.2 — explicação com evidência de código de por que o mecanismo pré-existente de fila (`context.incoming`/`onlinePendingOutcome`) já impede essa concorrência. `applyRetroactivelyConfirmedOwnMove()` ganhou, ainda assim, um guard explícito (`ply <= onlinePly` → não aplica) como segunda camada de proteção. |
| R17-05 — ausência de backoff limitado | Média | **Implementado.** | `reconcileUnconfirmedOwnMove()` agora tenta até 2 reconciliações adicionais (1500ms, 3000ms) quando o veredito fica `blocked`, cada uma uma leitura + decisão completas e independentes — nunca um temporizador que libera algo sozinho. |
| R17-06 — proteção contra operações assíncronas obsoletas | Alta | **Investigado; coberto pelo mecanismo pré-existente, documentado com evidência.** | Ver seção 0.2. |
| R17-07 — liberação do bloqueio antes do processamento de outcome | Alta | **Parcialmente confirmado (ordem), reordenado por robustez.** | `applyOnlineOutcome()` agora é chamado ANTES de `clearOnlineSyncBlock()` no ramo `foreign-outcome`. Confirmado por leitura de código que `applyOnlineOutcome()` é síncrona (sem await interno) e que `onlinePendingOutcome` nunca era tocado por este ramo — ver seção 0.3. |
| 10.1 — fingerprint e import estático de módulo sem o export | — | **Limitação real, documentada, não corrigida.** | Ver seção 0.4 — é uma falha de transição única (Rev16→Rev17), não um problema contínuo entre builds que já têm o mecanismo. |
| 10.2 — terminologia "leitura autoritativa" | — | **Corrigido.** | Comentários ajustados para "leitura de reconciliação" nos dois arquivos. |
| 10.3 — identidade divergente pode ser reconexão legítima | — | **Investigado; comportamento atual já é o correto.** | Ver seção 0.5. |
| 10.4 — histórico indisponível tratado como fraude | Alta (parte do R17-03) | **Confirmado, corrigido junto com R17-03.** | `decideReconciliation()` agora distingue `timelineEntryFound` (entrada existe e diverge → `invalidate`) de entrada ausente/indecodificável (→ `blocked`, nunca `invalidate`). |

Todos os 7 testes unitários novos para `connectivitySufficient`/`timelineEntryFound` foram
adicionados a `tests/online-reconciliation.mjs` (35 → 40 verificações). `npm test` completo
re-executado após todas as correções: saída 0, sem divergências.

**Limite honesto de cobertura**: as correções de R17-01 (checagem de retorno de
`restoreLastConfirmedOnlineState()`) e R17-04 (guard de `applyRetroactivelyConfirmedOwnMove()`) vivem
em funções internas de `chess-game.js`, que não são exportadas nem desacopladas do DOM/Firebase —
não há, no conjunto de testes atual, nenhum arquivo capaz de testá-las isoladamente sem um ambiente
de navegador real (o próprio `tests/README.md` do projeto já afirma isso sobre a camada de
integração online). Essas duas correções foram verificadas por leitura de código, não por um teste
automatizado específico; os testes de integração que a revisão cruzada pediu para R17-01 e R17-04
("reconciliação retorna recovered mas a restauração falha", "adversário já respondeu antes de
reconcilePublication() retornar") exigiriam um harness de navegador (Playwright) simulando
Firebase, o que está além do que o conjunto de testes Node atual do projeto cobre. Reportamos essa
lacuna explicitamente em vez de alegar uma cobertura que não existe.

### 0.1 — Detalhe técnico do R17-03 (o achado mais grave)

A partir do primeiro lance publicado, `appendCompactOnlineTimeline()` grava uma âncora do ply 0 (a
posição inicial) ANTES da entrada do próprio lance. Numa partida sem buracos, isso faz com que
`match.timeline[k].ply === k` para todo k — índice de array e campo `ply` coincidem por construção,
nunca por garantia estrutural. `extractTimelineStateAtPly(freshMatch, ply)` indexava
`expanded[ply - 1]`, obtendo sistematicamente a entrada do ply ANTERIOR ao solicitado. Como
`proposedState` é sempre a posição DEPOIS do nosso lance, comparar contra a posição de ANTES do
lance praticamente nunca bate — fazendo `timelineEntryMatchesProposal` ser quase sempre `false`
mesmo quando o lance estava genuinamente confirmado. Efeitos:
- `'confirmed'` (ply igual) quase nunca disparava — caía em `'blocked'`/`inconclusivo` (conservador,
  mas inutilizava boa parte do mecanismo de recuperação).
- `'confirmed-advanced'` (ply remoto maior) caía em `'invalidate'` — **invalidação indevida de
  partidas legítimas em que o adversário já respondeu**, o oposto exato do que a Rev17 existe para
  resolver.

Corrigido localizando a entrada pelo próprio campo `ply` (`expanded.find(e => e.ply === ply)`),
sem depender de nenhuma convenção implícita de indexação — correto também se o formato da timeline
mudar no futuro (compactada, legada, com buracos).

### 0.2 — R17-04 e R17-06: por que a concorrência descrita não ocorre pela via principal (com evidência)

Os dois achados descrevem o mesmo risco: o listener em tempo real aplicar um estado/outcome mais
recente ENQUANTO a reconciliação do próprio lance está em andamento (durante o `await
onlineReconcile(...)`), fazendo a reconciliação sobrescrever esse estado mais novo com um veredito
calculado a partir de uma leitura mais antiga.

Isso é estruturalmente impedido por um mecanismo que já existia na Rev16, inalterado pela Rev17 —
mas que a revisão cruzada, sem acesso ao arquivo completo, não tinha como confirmar:

- `onState` (callback do listener da sala, em `setupOnlineLobby`): `if (context) { if (!context.incoming || ply >= context.incoming[1]) { context.incoming = [state, ply, timeline, match]; } return; }` — enquanto existe um contexto de publicação própria ativo (`onlinePublication.current()`), QUALQUER estado recebido é só enfileirado em `context.incoming`, nunca aplicado na hora.
- `onOutcome`: mesmo padrão — `if (onlinePublication.current()) { onlinePendingOutcome = { outcome, departureKind }; return; }`.
- O contexto de publicação própria só é finalizado em `finishOnlinePublication(context)`, chamado no `finally` de `publishOnlineTurn()` — ou seja, DEPOIS que `reconcileUnconfirmedOwnMove()` (chamada dentro do `try`, antes do `finally`) já retornou. É só nesse momento, já fora da reconciliação, que `context.incoming` e `onlinePendingOutcome` são de fato aplicados (`applyIncomingOnlineState`/`resolvePendingOnlineOutcomeIfReady`).

Logo, durante toda a execução de `reconcileUnconfirmedOwnMove()` — incluindo o `await
onlineReconcile(detail)` e, agora, as retentativas de backoff — `onlinePly`/`onlineShadow` não
podem avançar pela via do listener normal. Os únicos outros eventos assíncronos que alteram estado
global relevante (sair da sala, revanche, reconexão, adversário saindo) incrementam
`onlineMatchGeneration`, e o guard já existente logo após o `await`
(`generation !== onlineMatchGeneration || onlineMatchInvalidated`) descarta corretamente esses
casos. `applyOnlineOutcome()` também já é idempotente por construção (`if (... ||
onlineOutcomeApplied || ...) return;`, com a flag marcada antes de qualquer efeito), então mesmo
que o mesmo outcome seja oferecido duas vezes (uma pela reconciliação, outra depois por
`resolvePendingOnlineOutcomeIfReady`), a segunda chamada é inofensiva.

Não corrigimos código para um risco que, com evidência direta, não existe pela via principal — mas
adicionamos defesa em profundidade mesmo assim: `applyRetroactivelyConfirmedOwnMove()` agora recusa
aplicar um ply que não seja estritamente mais avançado que `onlinePly` (`ply <= onlinePly` → não
aplica, só registra `reconciliation-confirmed-superseded`), caso essa premissa deixe de valer no
futuro por qualquer mudança não relacionada a este mecanismo de fila.

### 0.3 — R17-07: ordem de operações no ramo `foreign-outcome`

Confirmado por leitura direta: `applyOnlineOutcome()` não tem nenhum `await` interno — processa o
outcome de imediato (efeitos de UI, relógio, estatísticas) ou retorna sem fazer nada (guard de
`onlineOutcomeApplied`/tipo não reconhecido), nunca "adia" o processamento sozinha (a deferência
só acontece ANTES de chegar em `applyOnlineOutcome`, no callback `onOutcome`, por
`onlinePendingOutcome` — e neste ponto da reconciliação isso já não se aplica, porque estamos
lidando com um outcome já lido autoritativamente). Mesmo assim, reordenamos: `applyOnlineOutcome()`
agora roda ANTES de `clearOnlineSyncBlock()`, para que a garantia fique explícita no código e não
dependente apenas da ausência de await interno. Confirmamos também que `onlinePendingResult` (nosso
resultado local otimista) é a única coisa limpa neste ramo — `onlinePendingOutcome` (resultado
remoto genuinamente pendente) nunca é tocado aqui.

### 0.4 — 10.1: risco real de falha de carregamento na transição Rev16→Rev17

Confirmado como uma limitação real: `chess-game.js` usa imports estáticos nomeados
(`import { BUILD_FINGERPRINT as ... } from './onlineLobby.js'` etc.). Em ESM nativo, se um dos
cinco módulos em cache for uma cópia PRÉ-Rev17 (que não exporta `BUILD_FINGERPRINT` nenhum), a
resolução do grafo de módulos falha no carregamento (erro de binding ausente), antes de qualquer
código rodar — ou seja, o próprio mecanismo de diagnóstico, nesse cenário específico, impede o
diagnóstico de rodar, em vez de só reportar a divergência. Isso só pode acontecer na transição
única de um cache totalmente anterior à Rev17 para a Rev17; a partir da Rev17 em diante, qualquer
divergência futura entre builds (todos já exportando `BUILD_FINGERPRINT`, com valores diferentes)
é detectada normalmente, sem esse risco. Resolver isso de forma genérica exigiria reestruturar o
carregamento dos cinco módulos para imports dinâmicos com tratamento de erro — uma mudança de
arquitetura muito além do escopo desta revisão corretiva (violaria "não realizar refatorações não
relacionadas"). Documentamos a limitação em vez de expandir o escopo sem autorização: ao publicar a
Rev17 pela primeira vez, recomenda-se invalidar o cache do navegador (ex.: mudança de nome/versão
do arquivo, ou cabeçalhos de cache apropriados) para evitar esse cenário de transição específico.

### 0.5 — 10.3: identidade divergente não distingue reconexão legítima — por que o comportamento atual já é correto

`isOwnPlayer(player, uid)` (em `onlineLobby.js`) exige `player.uid === uid && player.sessionId ===
sessionId`, onde `sessionId` é a sessão do PRÓPRIO cliente que está rodando esta reconciliação. Uma
reconexão legítima NESTA mesma aba atualiza o `sessionId` local e o da sala juntos, continuando a
bater. Quando `isOwnPlayer` falha durante a reconciliação de um lance desta aba, significa que o
`sessionId` gravado na sala para este lado não é mais o desta aba — ou seja, outra sessão (outra
aba, outro dispositivo) já assumiu esse lugar, legitimamente ou não. Para a aba que está no meio de
uma reconciliação nessa situação, a única ação segura é parar de agir como se ainda fosse dona da
partida — continuar e eventualmente liberar uma nova tentativa manual poderia produzir dois clientes
tentando publicar lances para o mesmo lado. `'invalidate'` continua sendo o desfecho correto aqui;
não alteramos este comportamento.

## 1. O que foi implementado

### 1.1 Proposta 1 — Identificação do build efetivamente executado

- `BUILD_FINGERPRINT` embutido como constante literal, independentemente, em cada um dos cinco
  módulos críticos (`chess-game.js`, `drawRules.js`, `onlineLobby.js`, `onlinePublication.js`,
  `onlineTimeline.js`) — nunca importado de um único arquivo compartilhado, para que um
  carregamento MISTO (alguns módulos em cache antigo) produza uma divergência detectável entre os
  cinco valores reportados em runtime.
- `scripts/build-fingerprint.mjs`: calcula o fingerprint em tempo de EMPACOTAMENTO (nunca em
  runtime via `fetch()`, que não tem garantia de refletir o módulo já carregado) como SHA-256 sobre
  uma representação canônica — ordenação determinística dos cinco arquivos, caminho e tamanho em
  bytes de cada um antes do seu conteúdo (evita ambiguidade de concatenação) — com o marcador
  `__PENDING_BUILD_FINGERPRINT__` presente (nunca sobre o conteúdo já com o hash final: sem
  dependência circular). Dois modos: `write` (calcula e substitui o marcador nos 5 arquivos) e
  `verify` (normaliza o hash embutido de volta ao marcador, recalcula e confirma a integridade —
  testado manualmente com adulteração proposital de um dos 5 arquivos: `verify` detectou a
  divergência corretamente em todos os 5, e voltou a `OK` depois do arquivo restaurado).
- `chess-game.js` importa o `BUILD_FINGERPRINT` dos outros quatro módulos sob apelidos e, num bloco
  de nível de módulo (antes do `DOMContentLoaded`), compara os cinco valores: se divergirem, registra
  `instrumentLog('build-fingerprint-mismatch', ...)` e `console.warn`. **Identificação estritamente
  local/diagnóstica — nenhum campo novo foi publicado no Firebase**, por decisão explícita da
  revisão cruzada ("não aprovamos ainda a publicação de um novo campo no Firebase"). O fingerprint
  nunca é usado como autenticação/proteção contra cliente modificado.
- `instrumentLog('diagnostic-init', ...)` (em `onlineLobby.js`, logo após a sincronização do
  `serverTimeOffset`) reporta `buildFingerprint`, `publicationTimeMargin`,
  `publicationRetryMargins` e `maxPublicationAttempts` por referência às constantes reais em
  execução — nunca uma descrição mantida à mão.
- O hash de `database.rules.json` continua rastreado separadamente, como "versão esperada das
  regras" — nunca prova do que está de fato implantado no console do Firebase (só uma auditoria
  direta confirma isso).

### 1.2 Proposta 2 — Margem adaptativa de publicação

**Fora do escopo desta Rev17**, por decisão explícita da revisão arquitetural. As margens
progressivas da Rev16 (1500/2250/2750 ms) foram preservadas exatamente como estavam — nenhum valor,
fórmula ou condição de reset foi alterado. Mantida apenas como ideia experimental futura, sem
nenhuma implementação.

### 1.3 Proposta 3 — Recuperação não destrutiva de publicações esgotadas

Núcleo da Rev17. Quando `publishState()` já esgotou a publicação original e as duas recuperações
temporais automáticas (retentativas com margens 2250/2750 ms, inalteradas), e o resultado final não
é `'committed'`:

- **`onlineReconciliation.js`** (novo, puro/síncrono, sem I/O): `decideReconciliation(...)` recebe
  os dados já lidos pelo chamador e devolve um veredito (`blocked | obsolete | invalidate |
  foreign-outcome | confirmed | confirmed-advanced | timeout | recovered`). Propriedade estrutural
  central, garantida pela própria função (não por um caso especial no chamador): `'recovered'` e
  `'timeout'` só podem ser retornados quando `cause === 'permission-denied'` — logo uma publicação
  `uncertain` (que nunca carrega essa causa) estruturalmente nunca pode liberar uma nova jogada.
- **`publishState()`** (em `onlineLobby.js`) ganhou um 5º parâmetro opcional `detail` (compatível
  com todos os chamadores existentes que o omitem) preenchido com `{ cause, initial, nextPly,
  proposedState }` a cada retorno. `cause` distingue uma rejeição definitiva do servidor
  (`permission-denied`) de um aborto estrutural local (round mudou, turno errado, sequência de ply
  inválida, relógio não iniciado, compactação falhou, etc.) — só a primeira é candidata a
  recuperação.
- **`reconcilePublication(detail)`** (novo, exportado de `onlineLobby.js`): faz exatamente UMA
  leitura autoritativa, calcula se a timeline remota confirma a proposta no ply esperado, chama
  `decideReconciliation(...)` e registra instrumentação (`reconciliation-start/read/<outcome>`).
- **Separação entre invalidação e bloqueio de sincronização**: `onlineMatchInvalidated` (preservado
  integralmente, para inconsistência estrutural comprovada) e o novo `onlineSyncBlocked`
  (local-only) são estados INDEPENDENTES. `onlineSyncBlocked` nunca define `gameOver`, nunca chama
  `stopClock()`, nunca descarta um resultado pendente legítimo, nunca escreve no Firebase e nunca
  permite cancelamento remoto unilateral — e, crucialmente, **nunca bloqueia
  `applyOnlineOutcome()`** (que continua gated só por `onlineMatchInvalidated`, exatamente como
  antes). Isso elimina a divergência diagnosticada antes da autorização: um cliente que invalidava
  localmente deixava de processar um resultado de timeout legítimo do adversário porque
  `invalidateOnlineMatch()` também bloqueava `applyOnlineOutcome()` — o novo estado de bloqueio de
  sincronização nunca repete esse efeito colateral.
- Ponto único de controle: `beginOnlinePublication()` ganhou `if (onlineSyncBlocked) return null;`
  — como todas as três vias de início de publicação (clique manual, execução de premove, primeira
  publicação da partida) passam por essa função, um único guard basta.
- O relógio durante o bloqueio de sincronização reaproveita integralmente
  `syncAuthoritativeOnlineClock()` sempre que há dado confirmado disponível; nunca finge um valor
  confirmado quando não há; um timeout genuíno continua resolvendo pelo mecanismo existente,
  mesmo durante o bloqueio.
- **`reconcileUnconfirmedOwnMove(...)`** (reescrita em `chess-game.js`) despacha o veredito:
  `foreign-outcome` → `applyOnlineOutcome()` existente; `confirmed`/`confirmed-advanced` →
  `applyRetroactivelyConfirmedOwnMove()` (replica os efeitos exatos do caminho de sucesso normal);
  `recovered` → restaura o último estado confirmado e libera uma nova tentativa MANUAL (nunca
  republica automaticamente); `timeout` → sincroniza o relógio e aguarda o mecanismo existente;
  `obsolete` → desfaz só a indicação visual; `invalidate` → preserva a invalidação de segurança
  existente; `blocked` (padrão) → mantém bloqueado sem presumir nada.
- Textos de interface exatamente como mandatado: "Sincronizando partida..." durante a
  reconciliação; "Movimento não sincronizado. Não foi possível publicar seu movimento. Tente
  novamente." após recuperação bem-sucedida; "Não foi possível confirmar a sincronização desta
  partida." após falha de sincronização inconclusiva/esgotada. Reaproveitado o elemento
  `#online-room-status` já existente — nenhuma UI nova construída.
- Rastreamento de `.info/connected` (reaproveitando o listener já existente de `startPresence()`,
  sem nova assinatura) é usado apenas como evidência diagnóstica auxiliar nos logs de
  reconciliação — **nunca como fator decisório** do veredito, por insistência explícita da revisão
  cruzada (conectividade não é prova de atualidade da leitura).
- Proteção contra operação assíncrona obsoleta: reaproveita o contador `onlineMatchGeneration` já
  existente (incrementado em `resetOnlineShadow()` e no handler `onLeave`) — nenhum contador novo
  foi introduzido.
- Pontos de reset: `onlineSyncBlocked`/`onlineSyncBlockedKind` são zerados nos mesmos locais onde
  `onlineMatchInvalidated` já era zerado (`resetOnlineShadow()` e o handler `onLeave`), garantindo
  que uma nova sala/rodada nunca herde um bloqueio de sincronização obsoleto.
- Instrumentação completa: `reconciliation-start`, `reconciliation-read`,
  `reconciliation-<outcome>`, `reconciliation-restore-start`/`reconciliation-restore-end` (nos três
  pontos onde o estado local é restaurado: caminho de compatibilidade defensiva, `recovered` e
  `invalidate`), `reconciliation-recovered-ui`, `reconciliation-blocked-ui`,
  `build-fingerprint-mismatch`, `diagnostic-init`.

## 2. Arquivos alterados (vs. Rev16)

| Arquivo | Natureza da mudança |
|---|---|
| `src/script/systems/onlineReconciliation.js` | **Novo.** Árvore de decisão pura da reconciliação. |
| `src/script/systems/onlineLobby.js` | `BUILD_FINGERPRINT`; rastreamento de conectividade; `diagnostic-init`; `publishState` com 5º parâmetro `detail` e rastreamento de causa por guard; `extractTimelineStateAtPly` (**corrigido na revisão corretiva — R17-03, indexação por índice de array trocada por busca pelo campo `ply`**, retorna `{found,state}`); `reconcilePublication` (novo, exportado; **revisão corretiva — agora calcula `timelineEntryFound` e `connectivitySufficient`, R17-02/R17-03**). |
| `src/script/systems/onlinePublication.js` | Só `BUILD_FINGERPRINT`. `runPublicationTransaction`, `samePublishedState`, `canRebaseInitialClock`, `confirmsPublishedState` inalterados. |
| `src/script/systems/onlineTimeline.js` | Só `BUILD_FINGERPRINT`. `expandOnlineTimeline`/`appendCompactOnlineTimeline` inalterados. |
| `src/script/core/drawRules.js` | Só `BUILD_FINGERPRINT`. Regras de empate inalteradas. |
| `src/script/chess-game.js` | `BUILD_FINGERPRINT` + verificação cruzada de divergência entre módulos; `onlineSyncBlocked`/`onlineSyncBlockedKind` e `onlineReconcile` (estado novo); `blockOnlineSync`/`clearOnlineSyncBlock`/`isOnlineSyncBlocked`; gate único em `beginOnlinePublication`; gates adicionais nos pontos de entrada de interação (clique, arraste, premove, roque chess960 via clique); `applyRetroactivelyConfirmedOwnMove` (novo; **revisão corretiva — R17-04, guard `ply <= onlinePly` para nunca regredir estado**); `reconcileUnconfirmedOwnMove` reescrita (**revisão corretiva — R17-01: checa retorno de `restoreLastConfirmedOnlineState()` no ramo `recovered` antes de liberar; R17-05: backoff limitado de até 2 tentativas; R17-07: `applyOnlineOutcome()` antes de `clearOnlineSyncBlock()`**); `publishOnlineTurn` passa `detail`; resets de estado em `resetOnlineShadow`/`onLeave`. `applyOnlineOutcome()` **intencionalmente inalterado** (continua gated só por `onlineMatchInvalidated`). `publishOnlineTurnInitial()` **intencionalmente inalterado** (fora de escopo). |
| `src/script/systems/onlineReconciliation.js` | **Revisão corretiva** — dois novos parâmetros de entrada em `decideReconciliation()`: `timelineEntryFound` (R17-03/10.4: distingue entrada ausente de divergência comprovada) e `connectivitySufficient` (R17-02: necessário, nunca suficiente, para `confirmed`/`confirmed-advanced`/`recovered`/`timeout`). Propriedade estrutural original (recovered/timeout só com `permission-denied`) preservada integralmente. |
| `scripts/build-fingerprint.mjs` | Empacotamento/verificação do fingerprint de build (sem alterações na revisão corretiva). |
| `tests/premove-publication-regression.mjs` | Varredura de fronteira (seção 1) estendida das 1 margem (1500ms) para as 3 margens realmente usadas (1500/2250/2750ms), contra o motor de regras real. Sequência de premove (seção 2) mantida em 1500ms (premove é sempre primeira tentativa). |
| `tests/online-reconciliation.mjs` | 35 → **40** verificações unitárias puras após a revisão corretiva: +5 cobrindo `connectivitySufficient`/`timelineEntryFound` (R17-02/R17-03). |
| `package.json` | `test:security` passa a incluir `tests/online-reconciliation.mjs`. |

**Não tocados:** `database.rules.json` (confirmado por hash, ver seção 4), `audit-emulator/*`
(exceto a execução dos testes já existentes), `index.html`, `assets/`, qualquer tipo de resultado
oficial novo persistido no Firebase, escopo de transação, estrutura de armazenamento.

## 3. Resultados reais de testes (executados nesta sessão, não presumidos)

```
node tests/modules.mjs                         → 43 módulos próprios, 1 script de terceiro, 0 falhas
node --test tests/regression.mjs               → TAP, todos os subtestes "ok"
npm run test:security:
  tests/publication-gate.mjs                   → 12 + 13 + 16 verificações aprovadas
  tests/authoritative-clock.mjs                → OK
  tests/timeout-rules.mjs                      → OK
  tests/premove-publication-regression.mjs     → 821 cenários, 0 divergências (3 margens × 9 controles de tempo)
  tests/online-reconciliation.mjs              → 40 verificações aprovadas (35 originais + 5 da revisão corretiva)
tests/online-timeline.mjs                      → round-trip, prefixo divergente, referência inválida, legado: OK
tests/position-key.mjs                         → OK (361 pares comparados)
tests/initial-clock-rebase.mjs                 → OK
tests/retry-margin.mjs                         → 42.006 comparações algébricas, regras preservadas
npm run test:extended:
  tests/perft.mjs                              → OK
  tests/validate.mjs                           → TODOS OS TESTES PASSARAM
```

`npm test` (= test:quick && test:extended) completo, saída 0, sem nenhuma divergência.

`scripts/build-fingerprint.mjs verify` → `OK — pacote íntegro`. Testado manualmente contra
adulteração de 1 dos 5 arquivos após o empacotamento: detectou corretamente a divergência nos 5
arquivos, voltou a `OK` após restauração.

### Bateria NÃO executada nesta sessão

`npm run test:emulator` (auditoria real no Firebase Emulator, `audit-emulator/`) **não foi
executada**. Java está presente no ambiente, mas `npm install` em `audit-emulator/` falhou por
ausência de acesso de rede ao registro do npm (`ENOTFOUND registry.npmjs.org`) — este ambiente de
implementação não tem acesso de rede irrestrito. As regras do Firebase em si não foram alteradas
(hash idêntico ao de Rev16, ver seção 4), e a lógica nova (`onlineReconciliation.js`,
`onlineSyncBlocked`) é inteiramente local/cliente — não há nenhuma mudança a auditar no lado das
regras —, mas a auditoria integrada real (via Emulator, incluindo os cenários de corrida completa
entre início/desconexão/timeout que o próprio README do `audit-emulator` já lista como não
cobertos) continua pendente e deve ser executada num ambiente com acesso à internet (ex.: Termux
num dispositivo com rede, ou qualquer máquina com `npm install` funcional), seguindo
`audit-emulator/README.md`.

## 4. Hashes

```
BUILD_FINGERPRINT (SHA-256 dos 5 módulos críticos, pacote final após a revisão corretiva):
  26cd501484a7f9b7350062449937f744fe3ec5281b57c816678041421152a757

database.rules.json (raiz):
  269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68

audit-emulator/database.rules.json:
  269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68
```

Os dois hashes de `database.rules.json` são idênticos entre si e ao valor esperado mandatado na
autorização (`269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`) — confirma que
nenhuma regra foi tocada.

## 5. Limitações conhecidas / decisões / riscos residuais

- **Backoff limitado** (adicionado na revisão corretiva, R17-05): até 2 retentativas adicionais de
  reconciliação (1500ms, 3000ms) quando o veredito fica `'blocked'`, cada uma uma leitura+decisão
  completas e independentes. Esgotadas as retentativas, o jogador permanece bloqueado até sair da
  sala ou até um resultado legítimo chegar pelo listener normal — nenhum temporizador libera nada
  sozinho, e a propriedade estrutural de `decideReconciliation()` (recovered/timeout só com
  `permission-denied`) é reavaliada do zero a cada tentativa.
- A falha de carregamento de módulo na transição específica Rev16→Rev17, sob cache misto, é uma
  limitação real e documentada do mecanismo de fingerprint — ver seção 0.4.
- **Nenhuma UI nova dedicada** para "sincronização impossível": reaproveitado o elemento de texto
  `#online-room-status` já existente, conforme autorizado ("não precisa de 4 UIs complexas
  separadas, pode reaproveitar componentes existentes desde que os efeitos internos estejam
  corretos").
- O texto "Movimento não sincronizado..." definido após `'recovered'` não é explicitamente limpo no
  próximo lance bem-sucedido — resíduo cosmético menor, não uma questão de corretude (o próximo
  evento de jogo real substitui o texto do status normalmente).
- O fingerprint de build é **só diagnóstico local** — nunca autenticação, nunca prova de que o
  servidor está executando determinado código, nunca grava nada no Firebase.
- A bateria do Firebase Emulator não pôde ser executada neste ambiente (seção 3) — pendente de
  execução num ambiente com rede antes de qualquer deploy em produção, conforme já recomendado para
  revisões anteriores.
- Nenhuma regra do Firebase foi alterada; a recuperação não destrutiva depende inteiramente da
  reconstrução local a partir de uma leitura autoritativa já permitida pelas regras existentes —
  nenhuma permissão nova foi concedida a nenhum lado.
- `publishOnlineTurnInitial()` (publicação do ply 0) foi deixada fora de escopo intencionalmente —
  mantém sua própria reconciliação mais simples baseada em `confirmsPublishedState`, já existente.

## 6. Como testar na prática

```
npm test                 # suíte local completa (quick + extended)
npm run test:quick       # inclui a nova tests/online-reconciliation.mjs e a extensão de margens
node scripts/build-fingerprint.mjs write   # embute o fingerprint final antes de publicar/servir
node scripts/build-fingerprint.mjs verify  # confirma a integridade do pacote já empacotado
```

Para testar manualmente a recuperação não destrutiva: forçar uma rejeição `permission_denied` num
lance legítimo sob latência (ex.: via proxy/throttling de rede simulando perda momentânea de
conectividade durante a publicação) e confirmar que, com o estado remoto intacto, a interface exibe
"Sincronizando partida...", depois "Movimento não sincronizado... Tente novamente." — sem
invalidar a partida inteira — e que o jogador consegue tentar o lance novamente manualmente.

## Adendo — Rev17 Fix (revisão cruzada)

- R17-07: outcome concorrente retido até finalizar o contexto de publicação e processar o estado recebido. O bloqueio é removido pelo processamento efetivo do resultado, não pelo simples retorno da função.
- R17-08: comparação de timeline exige entrada e proposta utilizáveis; comparação indisponível permanece bloqueada.
- R17-09: bloqueio terminal restaura localmente o snapshot confirmado quando disponível, preservando a possibilidade de receber avanços posteriores. Outcomes durante bloqueio exigem ply confirmado correspondente e restauração bem-sucedida; arquivamento bloqueado enquanto não resolvido. Se não houver histórico suficiente, permanece bloqueado em vez de arquivar dados otimistas. Não há escrita remota de restauração.
- R17-10: uncertain explícito na decisão e no chamador; causa residual não autoriza recuperação ou timeout por esse caminho.
- Alterações funcionais: chess-game.js, systems/onlineLobby.js, systems/onlineReconciliation.js. Testes: tests/online-reconciliation.mjs (43 verificações). Os demais módulos críticos tiveram somente atualização do fingerprint.
- npm run test:quick: exit 0; 821 cenários de publicação sem divergências, 43 verificações de reconciliação. Fingerprint verify OK. Regras intactas.
- Não executados nesta revisão: test:extended, Firebase Emulator, navegador e testes integrados dos efeitos reais de outcome/arquivamento. As correções de integração precisam de revisão cruzada e validação prática. Não é uma release estável.
- Fingerprint desta entrega: 728b48108cc7b3c0c694946ca2500dff66f66a665131204b6b721cfbb7466e1c.
