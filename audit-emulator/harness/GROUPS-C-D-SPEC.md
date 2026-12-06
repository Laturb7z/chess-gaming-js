# Especificação dos Grupos C e D — harness de navegador (fundidos com a validação prática)

Por acordo explícito (autorização Rev17-Audit, seção 5), estes grupos NÃO são reimplementados em
Node. Esta especificação existe para que a etapa de validação prática posterior (dois clientes
reais, seção 7 da entrega anterior) os cubra de forma rastreável — nenhum requisito foi removido,
só transferido para o ambiente tecnicamente apropriado.

## Por que Node não serve para estes dois grupos

`chess-game.js` é um único `document.addEventListener('DOMContentLoaded', ...)` de ~4850 linhas.
Toda a lógica relevante (`context.incoming`, `onlinePendingOutcome`, `applyOnlineOutcome`,
`finishOnlinePublication`, `restoreLastConfirmedOnlineState`) vive em variáveis/funções locais a
essa closure, sem nenhuma exportação além de `BUILD_FINGERPRINT`. Reproduzir esse comportamento em
Node exigiria ou (a) alterar `chess-game.js` para expor essas internals como API de teste — não
autorizado, e evitável — ou (b) reimplementar a máquina de estados em paralelo — exatamente o que
a autorização proíbe ("não queremos uma implementação paralela que possa passar nos testes
enquanto o código efetivamente utilizado apresenta comportamento diferente"). A única forma
honesta de testar isso é rodando `chess-game.js` de verdade, num DOM real, com dois clientes.

## Pré-requisitos da infraestrutura

- Dois **contextos de navegador independentes** (não duas abas do mesmo contexto) — Playwright
  `browser.newContext()` x2, cada um com seu próprio armazenamento/sessão, evitando o
  compartilhamento que duas abas do mesmo contexto teriam.
- Firebase Emulator real (Auth + Database) — pode reaproveitar a mesma infraestrutura de
  `firebase.json`/`package.json` desta entrega.
- Como `index.html`/`chess-game.js` não têm hoje nenhum caminho para o Emulator (mesmo achado do
  Grupo A/B), os dois contextos de navegador precisam ser apontados para uma cópia servida
  localmente do app com a MESMA técnica de interceptação — só que no navegador isso é
  `page.route()` do Playwright interceptando a URL do CDN e servindo os arquivos do pacote
  `firebase` com `connectAuthEmulator`/`connectDatabaseEmulator` já chamados, equivalente em
  espírito às shims deste harness, nunca modificando `chess-game.js`/`onlineLobby.js`.
- Playwright já está pré-instalado neste ambiente de geração (não no Termux dos auditores) —
  a autorização já reconhece isso na seção 5: "sua execução no Android/Termux não deve ser
  presumida como disponível." Se inviável no Termux, a alternativa documentada é executar num
  computador compatível ou complementar com testes manuais controlados.

## Cenários obrigatórios (seção 5 da autorização) e onde cada um bate no código

| Cenário | Onde em `chess-game.js` | O que observar |
|---|---|---|
| Concorrência entre listener e reconciliação | `onState` (linha ~4310-4320), `context.incoming`, `reconcileUnconfirmedOwnMove` caso `'foreign-outcome'` | ordem de aplicação: `applyIncomingOnlineState` antes de `resolvePendingOnlineOutcomeIfReady` (ver `finishOnlinePublication`, linhas ~298-312) |
| Confirmação tardia | `onlinePendingOutcome`, `resolvePendingOnlineOutcomeIfReady` chamado de `onState` | outcome represado é aplicado só quando `onlinePly` alcança o ply do outcome |
| Restauração real do tabuleiro | `restoreLastConfirmedOnlineState` (linha 575) | board renderizado reflete exatamente o último snapshot confirmado, nunca um estado otimista |
| Falha de restauração | mesma função, caminho `!confirmed` | interação permanece bloqueada com mensagem diagnosticável, nunca libera por suposição |
| Liberação efetiva da interação | `clearOnlineSyncBlock()`/`blockOnlineSync()` refletidos na UI real (botões, tabuleiro arrastável) | **isto é especificamente o que o Grupo A, rodando só em Node, nunca pode comprovar** |
| Cancelamento de premoves | `premove.clear()` em `invalidateOnlineMatch`/outros caminhos | fila de premoves esvaziada nos momentos corretos |
| Callbacks obsoletos | checagens `generation !== onlineMatchGeneration` espalhadas por `chess-game.js` | callback tardio de uma rodada/sala antiga não altera a sessão atual |
| Resultados concorrentes | `applyOnlineOutcome`, `onlineOutcomeApplied` | dois outcomes quase simultâneos nunca aplicam duas vezes |
| Timeout durante bloqueio | `applyOnlineOutcome` branch `onlineSyncBlocked` (R17-09) | outcome só aplicado quando `confirmedPly === onlinePly` e restauração bem-sucedida |
| Histórico definitivo / PGN | geração de PGN a partir do estado final | nenhum lance não confirmado aparece — **cenário mais importante, por causa do R17-09** |
| Arquivamento | `archivePendingFinishedGame`, guard `onlineSyncBlocked` | nunca arquiva enquanto bloqueado |
| Estatísticas | `setGameResult`, guard `onlineSyncBlocked && !onlineOutcomeApplied` | nunca contabiliza resultado não aplicado |
| Ausência de duplicação de resultados | combinação dos guards acima | um único resultado final por partida, em ambos os clientes |

## Roteiro mínimo para reprodução do R17-09 de ponta a ponta

1. Cliente A (branco) faz um lance; a publicação não confirma dentro do prazo (injetar
   `page.route()` bloqueando/atrasando a escrita, ou desconectar via DevTools Protocol).
2. A reconciliação de A termina em `blocked` (`blockOnlineSync`) — tabuleiro de A permanece no
   último estado confirmado, interação bloqueada.
3. A partida continua ativa no servidor (emulator) — cliente B (preto) não é afetado.
4. Avançar o relógio/orçamento até um timeout legítimo do lado errado ser publicável por B.
5. Cliente A, ainda bloqueado, recebe o outcome de timeout via `onOutcome`.
6. Verificar: `onlinePly` de A alcança o ply real do servidor via `context.incoming` →
   `applyIncomingOnlineState` ANTES do outcome ser aplicado (ponto central do redesenho do
   R17-09/R17-10 já verificado por leitura de código na revisão cruzada anterior).
7. Verificar no PGN final exportado por A: nenhum lance do passo 1 (nunca confirmado) aparece.
8. Verificar que A e B convergem para o mesmo resultado final exibido.

Esta especificação não substitui a execução real — é o roteiro para que, quando o ambiente de
navegador estiver disponível, nada destes doze itens seja esquecido nem reinterpretado.

## Adendo Fix3 — expiração

A regra match/.validate exige orçamento anterior restante estritamente positivo para avançar ply. A aceitação de orçamento novo igual a zero não elimina essa condição. A3.2 verifica rejeição e timeout no Emulator; eventual commit tardio é FAIL, não limitação da UI. C/D ainda deve verificar bloqueio de interação e resultado visual.
