# Especificação técnica — Grupos C e D (navegador real) — v3

Incorpora CD-01 a CD-07 da revisão cruzada da v2. Como na v2: **nenhum código foi escrito, nenhuma
dependência instalada, nenhum teste executado.** Onde eu (Claude) discordo ou refino um ponto da
revisão do ChatGPT, isso é dito explicitamente, com a justificativa técnica — esta não é uma
transcrição da crítica recebida, é uma avaliação independente que a incorpora.

Concordo com o veredito geral: a arquitetura v2 estava certa na direção, errada em tratar
`page.route()` como barreira suficiente, e otimista demais em assumir que a ordem de implementação
podia pular direto para os cenários críticos sem antes provar o ambiente em condições normais.

---

## 1. CD-01 — Isolamento de rede do navegador (resolvido)

Pesquisei a API real do Playwright em vez de assumir; o ponto do ChatGPT está correto e eu estava
errado em tratar `page.route()` como suficiente na v2.

**Fato confirmado**: `page.route()`/`context.route()` interceptam apenas tráfego HTTP/HTTPS. O
Firebase Realtime Database SDK, depois do handshake inicial, mantém uma conexão **WebSocket**
persistente — `page.route()` não vê esses frames. Isso significa que a interceptação de
`.info/serverTimeOffset` proposta na v2 via `page.route()` simplesmente não funcionaria, porque
esse valor trafega dentro da mesma conexão persistente, não como uma requisição HTTP isolada.
Concordo integralmente: era uma lacuna real da v2, não uma correção cosmética.

### 1.1 Mecanismo revisado (dois componentes, propósitos diferentes)

**(a) Barreira de isolamento de rede — `browserContext.routeWebSocket()` + `browserContext.route()`, nunca `page.route()` isoladamente.**
Confirmado por leitura da documentação oficial: `browserContext.route()` é registrado no nível do
`BrowserContext`, antes de qualquer `page.goto()`/`context.newPage()` — portanto cobre a navegação
inicial, não só requisições subsequentes (responde ao item 1 do pedido). `browserContext.routeWebSocket()`
(API estável desde a versão 1.48 do Playwright — fixar essa versão ou posterior na implementação)
permite registrar um padrão de URL e, por padrão, a conexão roteada **não** se conecta ao servidor
real a menos que o handler chame explicitamente `ws.connectToServer()` — o que dá um ponto de
controle real para permitir só os destinos esperados (`ws://127.0.0.1:<porta-do-emulador>/...`) e
recusar qualquer outro destino antes de qualquer frame trafegar.
- Lista restrita de destinos: implementar como uma função única de decisão (uma allowlist, não uma
  blocklist) usada tanto pelo `route()` HTTP quanto pelo `routeWebSocket()` — qualquer host fora de
  `127.0.0.1`/`localhost` nas portas configuradas dos Emulators e do servidor estático local é
  recusado (HTTP: `route.abort()`; WebSocket: nunca chamar `connectToServer()`, fechar com
  `ws.close()`).
- Service Workers: `browser.newContext({ serviceWorkers: 'block' })` — confirmado como opção real
  de `browser.newContext()`/`playwright.config` `use.serviceWorkers`. Bloqueado por padrão em todos
  os contextos de auditoria; se o projeto algum dia registrar um Service Worker, isso teria que ser
  revisto explicitamente, não ignorado silenciosamente.
- Encerramento imediato da bateria diante de qualquer tentativa de acesso a destino proibido:
  qualquer chamada ao handler de rota/WebSocket que caia no ramo "fora da allowlist" deve lançar
  (`throw`) dentro do processo de teste, não apenas logar — propagando para uma falha dura do job
  inteiro, nunca um `console.warn` que pode passar despercebido.

**(b) Adaptador de comportamento — equivalente ao shim Node, carregado como módulo, não como manipulação de frame.**
Em vez de tentar interpretar o protocolo de wire proprietário do Firebase para injetar um
`serverTimeOffset` sintético dentro de frames WebSocket (frágil, não documentado, acoplado à versão
interna do SDK), a via tecnicamente mais sólida é replicar exatamente o padrão já auditado e
aprovado em `firebase-shim-database.mjs`: servir, através da MESMA interceptação de rede do item
(a), um módulo JavaScript que importa o SDK real (`firebase/database`) e reexporta versões
envolvidas de `onValue`, `get`, `runTransaction` — idêntico em espírito ao shim Node, só que
carregado no grafo de módulos do navegador em vez do Node. O SDK real, a conexão WebSocket real e
as regras reais continuam exatamente como estão; só a camada de JavaScript que o app importa é
redirecionada para essa versão instrumentada, nunca o arquivo `chess-game.js`/`onlineLobby.js` em
si. O ponto (b) é o mecanismo correto para controlar o offset/retenção de leituura (ver §5, CD-04);
o ponto (a) é o mecanismo correto para isolamento de rede. Não confundir os dois papéis: (a) nunca
fabrica comportamento de SDK, só decide o que pode e o que não pode sair da página.

### 1.2 Preflight específico do navegador (proposta de identificadores)

Reaproveitando a convenção `P0x` do harness Node, mas com namespace próprio para não colidir:

| ID | Verifica | Tipo |
|---|---|---|
| PB01 | Inicialização sem o adaptador (b) carregado → falha explícita, nunca silenciosa | negativo |
| PB02 | Adaptador (b) incompleto/corrompido → falha explícita no carregamento | negativo |
| PB03 | Tentativa de `fetch`/XHR para um endpoint remoto proibido → `route.abort()` confirmado + exceção propagada | negativo |
| PB04 | Tentativa de conexão WebSocket para um destino proibido → nunca chega a `connectToServer()`, erro propagado | negativo |
| PB05 | Auth Emulator indisponível → inicialização falha explicitamente, nunca modo degradado silencioso | negativo |
| PB06 | Database Emulator indisponível → idem | negativo |
| PB07 | Namespace incorreto → detectado e rejeitado antes de qualquer cenário (reaproveita a mesma lição da Fix4: verificar explicitamente, nunca presumir) | negativo |
| PB08 | Import de módulo desconhecido/não mapeado pela interceptação → falha explícita | negativo |
| PB09 | Duas identidades de Auth distintas, confirmadas | positivo |
| PB10 | Isolamento de `localStorage`/`sessionStorage`/IndexedDB entre os dois `BrowserContext` (gravar em um, confirmar ausência no outro) | positivo |
| PB11 | P11-navegador: gravação real inválida rejeitada por `permission_denied` real, estado antes/depois idêntico, nos dois contextos | positivo (controle negativo de regras) |
| PB12 | Integridade dos módulos de produção servidos: hash dos arquivos `.js` servidos pelo servidor local idêntico ao hash dos mesmos arquivos no pacote de origem — garante que a interceptação de rede não alterou `chess-game.js`/`onlineLobby.js` por engano | positivo |
| PB13 | Inicialização válida ocorre exclusivamente contra destinos locais (nenhuma tentativa, nem bem-sucedida nem recusada, para um host externo durante um fluxo normal) | positivo |

Não altera P01–P11 do harness Node — namespace `PBxx` deliberadamente distinto.

---

## 2. CD-02 — GitHub Actions como ambiente primário (aceito, com arquitetura detalhada)

Concordo com a decisão: o usuário já desenvolve a partir do Android/Termux e já usa GitHub Actions
no próprio repositório — não há necessidade de tornar Playwright executável diretamente no Termux
para fechar esta auditoria, e insistir nisso seria otimizar para o ambiente errado.

### 2.1 Arquitetura proposta

```yaml
# .github/workflows/browser-audit.yml — novo, nunca edita workflows existentes
on: workflow_dispatch   # disparo manual apenas, nesta fase
```

- Runner: `ubuntu-latest` (ou uma tag fixa, ex. `ubuntu-24.04`, fixada explicitamente em vez de
  flutuante, para reprodutibilidade — a escolha exata deve ser validada no momento da implementação,
  não travada hoje nesta especificação).
- Versões fixadas explicitamente (Node, Java — exigido pelo Firebase Emulator Suite —, Firebase
  CLI, pacote `firebase` do SDK, Playwright e seu navegador) — cada uma travada por número exato,
  nunca por tag `latest`/`^`, com o número exato a ser definido no momento da implementação (não
  aqui, para não congelar uma versão que pode já estar desatualizada quando a implementação
  realmente ocorrer).
- `npx playwright install --with-deps chromium` (só Chromium, não os três navegadores — reduz
  tempo de job e superfície).
- Firebase Auth + Database Emulator reais, mesma técnica de carregamento explícito de regras com
  verificação de hash já auditada na Fix4.
- Servidor HTTP local servindo o projeto com a interceptação (b) da seção 1.1 já embutida.
- Preflight do navegador (§1.2) antes de qualquer cenário C/D.
- Execução **serial** dos cenários nesta primeira fase — evita concorrência acidental entre
  cenários que usariam a mesma porta/Emulator, aceitando o custo de tempo total maior em troca de
  determinismo; paralelização fica para uma fase futura, só depois de comprovada a estabilidade
  serial.
- Timeout por cenário e por job inteiro, com encerramento seguro dos processos (Emulators,
  servidor local, processos Chromium órfãos) num `finally`/`after each` equivalente — mesmo
  princípio de "fail-closed, nunca processo órfão" já auditado em `supervise.mjs` no harness Node.
- Publicação de artefatos do job **mesmo quando há falha ou cenário inconclusivo** — `if: always()`
  no step de upload, nunca condicionado a sucesso.

### 2.2 Artefatos

Relatório estruturado por cenário (mesmo formato JSON já usado no harness Node, por consistência),
log integral do navegador (`page.on('console')`/`page.on('pageerror')` capturados em arquivo),
log dos Emulators (mesmo padrão do `database-debug.log` já auditado), diagnósticos de publicação
(reaproveitando a instrumentação real já existente em `onlineLobby.js`), screenshots nos pontos
definidos por cada cenário, Playwright traces (`context.tracing.start/stop`) quando aplicável,
evidência do estado remoto (leitura administrativa pós-cenário), PGNs/FENs exportados, evidência de
armazenamento local (dump de `localStorage` relevante, ex. `REGISTERED_GAMES_KEY`), fingerprint e
hash das regras efetivamente carregados, versões efetivas de cada dependência (registradas no
início do job, não assumidas da configuração).

Nunca incluir credenciais nem tokens nos artefatos — identidades são só do Auth Emulator local,
sem nenhum segredo real; o workflow não deve declarar nem consumir nenhum `secrets.*` do Firebase
de produção. Permissões do job (`permissions:` no YAML) mínimas — leitura do repositório, escrita
só de artefatos, nada de `contents: write` ou acesso a outros workflows.

Resultado do job nunca colapsa inconclusivo→sucesso: o relatório final do job deve listar
separadamente contagens de PASS/FAIL/INCONCLUSIVE/NOT_EXECUTABLE/NOT_IMPLEMENTED, e o `exit code`
do job segue a mesma semântica de três níveis já estabelecida no harness Node (0/1/2).

---

## 3. CD-03 — Concorrência real versus alteração administrativa (C4 subdividido)

Concordo com a distinção. Reconheço que a v2 tratou C4 de forma genérica demais, equiparando
implicitamente "escrita via Admin SDK" a "concorrência legítima entre jogadores" — são coisas
diferentes e a aprovação de uma não pode emprestar credibilidade à outra.

### C4.1 — Concorrência natural
Só publicações legítimas dos dois clientes reais, listeners reais, sem nenhuma escrita
administrativa. Cobre: listener antes/durante/depois de uma reconciliação real, confirmação tardia
do próprio lance, avanço legítimo do adversário durante um bloqueio — tudo produzido por ações reais
dos dois `chess-game.js`, nunca por uma injeção externa.

### C4.2 — Entrega controlada de snapshots reais (retenção, não fabricação)
Viável tecnicamente, e pelo mesmo mecanismo já aprovado em B4 no harness Node: o adaptador (b) da
seção 1.1 pode envolver o callback real de um listener (`onValue` do caminho da sala) do mesmo jeito
que `armReadGate()`/`releaseReadGate()` já fazem com `get()` no Node — retendo a ENTREGA de um
snapshot já real ao código de produção, nunca alterando seu conteúdo. Isso permite produzir, de
forma real (não fabricada), uma entrega atrasada ou uma entrega fora de ordem (segurando um snapshot
mais antigo e liberando-o depois de um mais novo já ter passado) — sempre:
- registrando a ordem original de recebimento pelo SDK e a ordem experimental de entrega ao app;
- identificando explicitamente, no relatório do cenário, que a condição é "entrega sinteticamente
  controlada", nunca travestida de comportamento natural do SDK;
- nunca alterando o conteúdo do snapshot nem fabricando um resultado de transação;
- se o cenário duplicar deliberadamente uma entrega (duas chamadas do callback de produção com o
  mesmo snapshot), isso também é rotulado como sintético, nunca apresentado como "evento duplicado
  real observado espontaneamente".

### C4.3 — Alteração administrativa (isolada, não usada como prova de C4.1/C4.2)
Reservado para quando houver justificativa específica de testar um estado remoto incompatível ou
adulterado (ex.: verificar que o cliente rejeita/invalida corretamente um estado que nenhuma regra
legítima produziria). Regras:
- cenário e sala inteiramente separados dos demais — nunca escrever um estado administrativo
  regressivo numa sala usada por outro cenário;
- resultado nunca contado como evidência de concorrência legítima;
- aprovação de C4 como um todo exige evidência do caminho efetivamente exercitado em cada
  subcenário, não apenas ausência de regressão visual agregada — C4.1, C4.2 e C4.3 são aprovados/
  reportados individualmente, nunca como uma média ou um "C4: PASS" único que esconda qual
  modalidade foi de fato exercitada.

---

## 4. CD-04 — Coordenação de C1 e observabilidade do bloqueio (revisado com evidência de código)

Fui ler o código que faltava (`reconcileUnconfirmedOwnMove`, `chess-game.js:880-975`) para responder
com precisão, em vez de assumir.

**Achado que confirma e fortalece o ponto do ChatGPT**: o próprio código já impõe exatamente a
disciplina que foi pedida — `reconcileUnconfirmedOwnMove`, no ramo `case 'recovered'` (linhas
948-968), só chama `clearOnlineSyncBlock()` (que de fato libera a interação) **depois** de
`restoreLastConfirmedOnlineState()` ter retornado `true`; se a restauração falhar, o código
permanece bloqueado com `blockOnlineSync('sincronizacao-impossivel','falha-na-restauracao')`,
nunca libera por presunção. Ou seja: a garantia que C1 precisa comprovar não é "a reconciliação
retornou `recovered`" (isso é só um evento de `onlineLobby.js`, como o ChatGPT aponta corretamente)
— é que **a interação real da UI só é liberada depois da restauração efetiva**, e o código já
implementa essa ordem corretamente. O teste C1 deve verificar essa ordem causal real (ex.:
confirmar via DOM que a interação continua bloqueada até o instante em que o snapshot restaurado
aparece renderizado, nunca antes), não apenas o valor final de `outcome`.

**Sobre o offset sintético em C1**: concordo que `page.route()` não serve (ver §1) — o mecanismo
correto é o adaptador (b) da seção 1.1, análogo ao shim Node (`set-offset-injection`/
`clear-offset-injection`), carregado como módulo no navegador, nunca manipulação de frame
WebSocket. O adaptador não fabrica respostas de publicação/reconciliação — só corrompe o valor de
`serverTimeOffset` entregue ao `onValue()` real, exatamente como já auditado e aprovado no Node.

**Lista de exigências de C1** (incorporando literalmente as adicionadas pelo ChatGPT, já
compatíveis com o que a v2 tinha): três rejeições reais, mesmo `pubId`, margens exatas
(1500/2250/2750), orçamento positivo, estado remoto preservado, offset real restaurado,
reconciliação automática pelo próprio fluxo de `chess-game.js` (não uma chamada administrativa
isolada), restauração efetiva da posição confirmada por DOM, histórico confirmado restaurado
(`gameHistory.getMoveHistory()` — ver §6), ausência de `gameOver` indevido, novo lance legítimo
possível após a liberação real da interação, continuidade do adversário.

**Separação dos dois testes de premove**: concordo, e a leitura de `premove.js` confirma que é
possível diferenciar com evidência real, não só inferência:
1. *Premove existente limpo pelo bloqueio*: `premove.clear()` emite um evento diagnosticável real
   (`onDiagnostic('premove-clear', {count})`, `systems/premove.js:62-67`) — o teste deve confirmar
   que esse evento ocorre com `count > 0` exatamente no momento de `blockOnlineSync()`.
2. *Nova tentativa durante o bloqueio nunca é enfileirada*: confirmado por leitura que `canQueue()`
   (`chess-game.js:4672`) inclui `!isOnlineSyncBlocked()`, e que os pontos de entrada de premove em
   `premove.js` (`handlePosition`, `queueDrag`) checam `canQueue()` antes de chegar a `queue()` —
   logo, o teste correto para este caso é simular a interação real (clique/arraste) durante o
   bloqueio e confirmar que a contagem de premoves na fila nunca aumenta e nenhum evento de
   execução correspondente ocorre depois da liberação — nunca inferir isso só pela ausência de
   execução ao final, como a v2 propunha implicitamente.

---

## 5. CD-05 — Critérios de C3 e fechamento de B3 (C3 subdividido, adotado)

Concordo com a subdivisão e com o ponto central: uma transação em voo seguida de qualquer
resultado tratado corretamente não fecha, por si, o caminho `uncertain`.

### C3.1 — Instabilidade durante publicação
Observar a operação real em voo (evidência: frame(s) da conexão WebSocket real do cliente,
via `context.routeWebSocket()` em modo de observação/passagem — nunca bloqueando por padrão —
correlacionados no tempo com o evento de instrumentação real `publish-start`/`publish-callback` já
existente em produção) e aplicar a condição de rede induzida nessa janela. Registrar o resultado
real do SDK — `committed`, `rejected` ou `uncertain` — sem presumir qual deles ocorrerá.
**Concordo explicitamente** com o ponto do ChatGPT: a existência de tráfego WebSocket genérico não
comprova que a transação de interesse estava em voo — a correlação correta é sempre pelo evento de
instrumentação SEMÂNTICO da produção (que sabe o que está fazendo), usando o frame de rede só como
evidência corroborante de atividade real, nunca como classificador primário. Isto é tecnicamente
honesto porque o protocolo de wire do Firebase RTDB não é documentado publicamente o bastante para
eu afirmar que um frame específico corresponde a uma escrita específica sem essa correlação pelo
lado da aplicação.

### C3.2 — Publicação uncertain
Fecha só quando o fluxo real de publicação retorna, de fato, uma classificação `uncertain` (não
forçada). Verificar: bloqueio apropriado, ausência de recuperação indevida, ausência de
republicação automática, preservação do estado remoto, continuidade dos mecanismos de sincronização
(listener continua recebendo estados do adversário).

### C3.3 — Confirmação tardia
Exige uma publicação efetivamente indefinida (bloqueada, caminho `uncertain`) seguida de uma
confirmação legítima que chega depois (ex.: o servidor efetivamente processou a escrita e o cliente
descobre isso só numa reconciliação posterior — caminho `confirmed`/`confirmed-advanced` já lido em
`reconcileUnconfirmedOwnMove`, linhas 937-947). Verificar aplicação correta via
`applyRetroactivelyConfirmedOwnMove`, sem duplicação nem regressão de ply.

**Sobre B3**: concordo que C3.1 isoladamente, mesmo com sucesso, não fecha B3 nem C3.2 — só C3.2
fecha a lacuna estrutural de B3 (caminho `uncertain` genuinamente exercitado com uma transação
realmente enviada ao servidor antes da desconexão, algo que o harness Node, por desenho, não
alcança). Também concordo em não prometer que a emulação de rede necessariamente fará o SDK
rejeitar uma operação pendente — se o SDK preferir aguardar a reconexão e confirmar, isso deve ser
registrado como o comportamento real observado, nunca forçado a virar `uncertain` artificialmente.
Nenhuma fabricação de erro é aceitável aqui, pelos mesmos motivos já aplicados a B3/B4 no Node.

---

## 6. CD-06 — Leitura completa dos módulos pendentes (concluída nesta rodada)

Li o que faltava: `reconcileUnconfirmedOwnMove` (chess-game.js:880-975, detalhado acima),
`restoreGameState` (chess-game.js:2879-2968), `gameHistory.js` (localizado `setRecords`/
`getMoveHistory`), `premove.js` (`clear()`, `queue()`, `canQueue`, `handlePosition`). Não li em
profundidade `gameStorage.js` nesta rodada — marcado como pendente residual (ver §9).

**Achado principal, que responde diretamente à pergunta de D2**: `restoreGameState()`, chamado por
`restoreLastConfirmedOnlineState()`, executa `gameHistory.setRecords(state.moveHistory,
state.capturedPieces)` (linha 2941-2944) — isto é uma **substituição integral** do histórico local
pelo histórico do snapshot confirmado, não uma edição incremental. Isso é evidência direta (não
apenas plausibilidade) de que, depois de uma restauração bem-sucedida, `gameHistory.getMoveHistory()`
não pode reter um lance rejeitado residual — o mecanismo existe e faz exatamente o que seria
necessário. **Isto não é, por si, prova de que D2 vai passar**: ainda é preciso verificar
empiricamente (a) o momento exato em que `restoreGameState` é chamado em relação a qualquer
exportação de PGN que o usuário possa disparar no meio do processo, e (b) se existe alguma janela
entre a rejeição e a restauração em que uma exportação de PGN poderia capturar o estado
intermediário — isso não foi determinado pela leitura e deve ser um dos itens de evidência
obrigatória de D2, não presumido como seguro.

Concordo que isto **não é uma declaração de defeito de produção** — é só a localização exata do
mecanismo relevante, com um ponto residual de incerteza (a janela temporal) que C/D deve fechar com
evidência real, não com leitura de código.

**Pontos da lista pedida já respondidos por esta leitura**:
1. Histórico otimista → confirmado: substituição integral via `setRecords`.
2. Snapshots de replay: `onlineReplaySnapshots` é mantido à parte (array próprio, atualizado em
   `appendOnlineReplaySnapshot`, não lido em detalhe nesta rodada).
3. Peças capturadas: `state.capturedPieces` é passado junto no mesmo `setRecords` — mesma garantia
   de substituição integral que o histórico de lances.
7. Exportação de PGN ao vivo: sempre disponível (não há guard de "publicação pendente" visível em
   `exportPGN()` nas linhas lidas) — **isto é um ponto a verificar ativamente em D2**: o botão de
   exportar PGN pode, em princípio, ser clicado por um usuário real durante uma publicação pendente;
   o teste deve exercitar exatamente esse caso (exportar durante o bloqueio) e não presumir que
   nunca acontece.
8. Resposta direta: não encontrei, na leitura feita, nenhum guard específico de
   "exportação bloqueada durante publicação pendente" em `gameExport.js` — ponto de atenção real
   para D2, não uma lacuna da minha leitura por si só.
9. PGN ao vivo vs. arquivado: confirmado — `analysisMode && officialFinalState` usa o PGN
   arquivado; caso contrário, usa o histórico vivo (`gameHistory.getMoveHistory()`).
10. Premove existente limpo durante bloqueio: respondido no §4 (evento `premove-clear`).

Itens ainda pendentes de leitura antes da implementação (não resolvidos nesta rodada):
`gameStorage.js` por completo; a implementação de `appendOnlineReplaySnapshot`; o que
`archivePendingFinishedGame` grava exatamente em relação a `officialFinalState` versus o replay
online; como `currentGameId` se relaciona exatamente com `resultRegistered`/
`isGameResultRegistered` no fluxo de reconexão (linha 2960-2965 mostra que `resultRegistered` é
recalculado a partir de `isGameResultRegistered(currentGameId)` na restauração — relevante para D5,
ainda não totalmente seguido até o fim).

Não há, nesta leitura, nenhuma variável privada exposta nem proposta de expô-la — todas as
evidências acima vêm de eventos de diagnóstico já reais e existentes (`premove-clear`,
`reconciliation-*`) ou de observação de DOM/armazenamento externos, nunca de acessar uma variável
de closure diretamente.

---

## 7. CD-07 — Ordem de implementação em fases (adotada)

A reordenação proposta está correta: D1/C5 dependem de conseguir estabelecer e observar um
bloqueio real de forma confiável, o que por sua vez depende de provar primeiro que o ambiente
funciona em condições normais. A v2 pulava essa etapa intermediária. Adoto a estrutura de fases:

**Fase 0 — Especificação revisada** (esta rodada: CD-01 a CD-07 resolvidos ou encaminhados; leitura
de módulos — residual em `gameStorage.js`; versões e arquitetura do CI especificadas em §2;
critérios de evidência atualizados em §8).

**Fase 1 — Infraestrutura de navegador**: servidor local, adaptador (b)/shim-módulo, barreira de
rede (a), preflight `PB01`-`PB13`, dois contextos, workflow do GitHub Actions disparável
manualmente, coleta de artefatos. Nenhum cenário C/D é considerado aprovado nesta fase — só a
infraestrutura em si.

**Fase 2 — Controles positivos**: criação/entrada em sala, identidades independentes, partida
normal completa (sem nenhuma condição induzida), publicações legítimas, sincronização de tabuleiro,
relógios, um resultado legítimo do início ao fim, exportação de PGN de uma partida normal,
arquivamento e estatísticas de uma partida normal. Estabelece que o ambiente funciona antes de
introduzir qualquer falha — nenhum destes é um cenário C/D propriamente dito, são o equivalente a
A1/A2/A4 do Grupo A, mas no navegador.

**Fase 3 — Condições experimentais isoladas**: injeção temporal controlada (confirmar que o
adaptador (b) funciona e é observável antes de usá-lo num cenário completo), observação de
rejeições reais isoladamente, retenção controlada de callbacks reais (C4.2) isoladamente,
observação de conectividade via `routeWebSocket`, identificação de bloqueio real isoladamente,
recuperação real isoladamente — cada mecanismo provado em separado antes de compor um cenário C/D
inteiro com ele.

**Fase 4 — Cenários críticos**: C1, C5, D1, D2, D3, D5.

**Fase 5 — Concorrência e ciclo de vida**: C4 (as três subdivisões), C6, D4.

**Fase 6 — Condições de reprodução difícil**: C2, C3 (as três subdivisões), cobertura complementar
de B3.

Nenhum cenário de uma fase posterior pode ser declarado aprovado se depender de uma condição ainda
não comprovadamente reproduzível numa fase anterior — a ordem interna dentro de cada fase pode ser
refinada depois da leitura completa pendente (`gameStorage.js` e os itens residuais do §6).

---

## 8. Complementos ao template de evidência (adotados)

Ao template de 17 campos da v2, acrescentar:
- Evidência de que a pré-condição experimental realmente ocorreu (não só a condição final).
- Identidade da sala e do round envolvidos.
- Identidade da publicação (`pubId` ou equivalente), quando aplicável.
- Fingerprint efetivamente carregado em cada um dos dois clientes (não presumido do ambiente).
- Hash das regras efetivamente carregado.
- Correlação temporal entre eventos (instrumentação de produção × frames de rede × ações do teste).
- Controle positivo equivalente (a versão "sem condição induzida" do mesmo cenário, quando fizer
  sentido, como já existe para B4/B4-controle).
- Limite de tentativas de reprodução (quantas vezes o teste tenta antes de declarar INCONCLUSIVE —
  nunca infinito, nunca permissivo o bastante para mascarar uma condição genuinamente não
  reprodutível).
- Critério explícito de NOT_EXECUTABLE (ambiente/condição impossível de montar com segurança) e de
  NOT_IMPLEMENTED (código do cenário ainda não escrito) — distintos entre si e de INCONCLUSIVE
  (condição tentada mas não comprovada nesta execução).

Um cenário com múltiplas modalidades (como C5: clique, arraste, premove, promoção, roque) reporta
o resultado de cada modalidade individualmente — "C5: PASS" só é válido se todas as modalidades
tiverem sido exercitadas e aprovadas; se só clique e arraste foram cobertos, o relatório diz isso
explicitamente, nunca generaliza.

Não exigir ausência absoluta de tráfego de rede durante um bloqueio — sincronização e recebimento
de resultados legítimos devem continuar funcionando (é, aliás, parte do que C1/C3 precisam
comprovar). O que deve ser bloqueado, e verificado como bloqueado, é especificamente a publicação
de um NOVO movimento.

---

## 9. Limitações residuais desta fase

- `gameStorage.js` (239 linhas) ainda não lido.
- `appendOnlineReplaySnapshot` e a relação completa entre `officialFinalState`, replay online e
  arquivamento ainda não seguidos até o fim.
- A relação exata entre `currentGameId`/`resultRegistered`/`isGameResultRegistered` no fluxo de
  reconexão (chess-game.js:2960-2965) precisa de mais uma leitura focada antes de D5 ser
  implementado.
- O mecanismo do adaptador (b) (shim-módulo no navegador) é, nesta fase, uma proposta de design
  consistente com o padrão já aprovado no Node — ainda não escrito nem testado; sua viabilidade
  prática (ex.: como interceptar especificamente o import do pacote `firebase` que `onlineLobby.js`
  usa, sem tocar o arquivo) precisa ser confirmada na Fase 1, não presumida como certa aqui.
- `context.routeWebSocket()` foi confirmado como API real e estável (desde a v1.48), mas o
  comportamento exato do Firebase JS SDK ao ter sua conexão WebSocket roteada por essa API (em
  modo passagem, sem bloquear) não foi testado — deve ser o primeiro item verificado na Fase 1,
  antes de depender dele para qualquer cenário.
- A viabilidade real do Android/Termux como executor automatizado continua não comprovada
  empiricamente (herdada da v2) — irrelevante agora que o GitHub Actions é o ambiente primário
  (CD-02), mas ainda vale para o roteiro manual complementar.

## 10. Preservação da baseline

Fingerprint: `728b48108cc7b3c0c694946ca2500dff66f66a665131204b6b721cfbb7466e1c`.
SHA-256 das regras: `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`.
Preserva integralmente: Rev17-Fix (congelada), Rev17-Audit-Fix4 (baseline aprovada, B3 ressalvado),
P01–P11 do harness Node, Grupos A/B, auditorias das Etapas 1 e 2, evidência prática dos 300 plies,
workflows existentes do repositório. Nenhuma Fix5 preventiva, nenhuma Rev18, nenhuma margem
adaptativa, nenhuma alteração de regras ou produção. Nenhum cenário C/D foi aprovado ou reprovado
nesta rodada — esta é só a especificação revisada, como pedido.
