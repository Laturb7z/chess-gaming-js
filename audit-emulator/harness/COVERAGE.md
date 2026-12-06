# Matriz de cobertura — Chess-Gaming-JS-Rev17-Audit

## Rev17-Audit-Fix2 — taxonomia de status dos cenários A3.1/A3.2/B3/B4

Por pedido explícito ("Rev17-Audit — Complementação dos cenários A3/B3/B4"), os quatro cenários
novos (e o controle B4-controle) usam uma taxonomia de quatro valores, distinta do par
`pass`/`fail` usado nos cenários já aprovados:

- **PASS** — a condição pretendida foi de fato reproduzida E o comportamento observado foi o
  correto (ex.: três margens reais exauridas, rejeição genuína, recuperação real confirmada).
- **FAIL** — a condição pretendida foi reproduzida, mas o comportamento observado foi incorreto.
  Bloqueia aprovação.
- **INCONCLUSIVE** — a condição pretendida não pôde ser reproduzida de forma determinística nesta
  execução (ex.: o ponto de observação real não foi alcançado a tempo; o SDK real tomou um caminho
  diferente do esperado, como aguardar reconexão e confirmar em vez de rejeitar). Nunca tratado como
  reprovação nem como aprovação — apenas como "não comprovado nesta execução".
- **NOT_IMPLEMENTED** — nenhum código ainda tenta exercitar o cenário.

Nenhum destes quatro cenários força artificialmente o número de tentativas, o desfecho ou a
classificação — cada `run()` relata exatamente o caminho real que o SDK/Emulator seguiu, mesmo
quando esse caminho não é o pretendido pelo cenário.

Níveis (autorização, seção 10):
- **Nível 1** — testes unitários (função pura, sem Emulator).
- **Nível 2** — integração real com o Firebase Emulator (sem navegador).
- **Nível 3** — integração completa no navegador (closures de `chess-game.js`, DOM real).

Nenhuma linha abaixo atribui Nível 3 a algo que só exercita `onlineLobby.js` ou
`decideReconciliation()` — exatamente a instrução da seção 10.

| Cenário | Grupo | Arquivo | Módulo real exercitado | Nível | Dependências | Critério de aprovação | Situação da execução | Limitações |
|---|---|---|---|---|---|---|---|---|
| Infra P01 | Infra | `harness/preflight.mjs` | `register-loader.mjs`, resolução ESM do Node | — | Node ≥ 20.6 | Importação do CDN bloqueada sem `AUDIT_EMULATOR=1` | **Executado — PASS** | nenhuma |
| Infra P02 | Infra | `harness/preflight.mjs` | idem | — | Node ≥ 20.6 | Loader inerte sem `AUDIT_EMULATOR=1` bloqueia antes de importar produção | **Executado — PASS** | nenhuma |
| Infra P03 | Infra | `harness/preflight.mjs` / `config.mjs` | `assertLocalHost`/`assertLocalPort` | — | Node | Host/porta não locais rejeitados | **Executado — PASS** | vetor de ataque via env var já eliminado por design (sem env var de host/porta) |
| Infra P04/P05 (detecção) | Infra | `harness/preflight.mjs` / `probe-tcp.mjs` | sonda TCP | — | Node | Reporta corretamente indisponibilidade | **Executado — PASS** (reportou indisponível, como esperado sem Emulator) | consequência completa (nenhuma op. de produção) não comprovável sem `firebase`+Emulator |
| Infra P06 | Infra | `harness/preflight.mjs` / `config.mjs` | `validateLocalOnly` | — | Node | Config local coerente | **Executado — PASS** | nenhuma |
| Infra P07 | Infra | `harness/preflight.mjs` / `firebase-loader.mjs` | hook `resolve()` real | — | Node ≥ 20.6 | Importação de CDN não mapeada falha explicitamente, sem rede | **Executado — PASS** | nenhuma |
| Infra P08 | Infra | `client-worker.mjs` (x2) | `setupOnlineLobby()` real x2 | 2 | `firebase` (npm) + Auth+DB Emulator | Dois contextos independentes conectados só ao Emulator | **Não executável aqui** | — |
| Infra P09 | Infra | `harness/preflight.mjs` / `supervise.mjs` | supervisor real (filhos fictícios) | — | Node | Morte inesperada → encerramento seguro, sem órfãos | **Executado — PASS** | filhos fictícios, não clientes reais (ver P08 para a versão com clientes reais, pendente) |
| Infra P10 | Infra | `harness/preflight.mjs` | agregação de P01-P09 | — | — | `goAhead=true` só com todas as checagens reais passando | **Executado — reporta corretamente `goAhead:false`, pendente de P04/P05/P08** | esperado até o ambiente ter `firebase`+Emulator |
| A1 | A | `scenarios/group-a.mjs` | `setupOnlineLobby`, `publishState` | 2 | `firebase`+DB Emulator | `publishState` retorna uma classificação string válida para um lance legítimo | **Implementado, não executado** | — |
| A2 | A | `scenarios/group-a.mjs` | `publishState` (concorrência real) | 2 | idem | Exatamente uma publicação concorrente prevalece | **Implementado, não executado**; classificação fina marcada `not_executable` mesmo após rodar, por falta de leitura administrativa do estado final | instrumentação de tentativas/margens não exposta ainda |
| A3 | A | `scenarios/group-a.mjs` | `publishState`, `reconcilePublication` | 2 (síntese) | idem | Rejeição determinística + classificação de reconciliação obtida | **Implementado, não executado** | `classification: synthetic-injection` — usa `round` divergente, uma rejeição ESTRUTURAL da aplicação, nunca um permission-denied real do servidor (ver A3.1) |
| A3.1 (Rev17-Audit-Fix2) | A | `scenarios/group-a.mjs` | `publishState`, `reconcilePublication`, transação real, regras reais | 2 | `firebase`+DB Emulator | Três margens reais (1500/2250/2750ms) exauridas, rejeição real `permission-denied`, estado remoto intacto, `reconcilePublication()` real retorna `recovered`, republicação e continuidade confirmadas | **Implementado, não executado** | `classification: synthetic-temporal-condition-real-transaction` — só o `serverTimeOffset` entregue ao cliente é sinteticamente corrompido (shim do Database); PASS/INCONCLUSIVE conforme a cadeia completa ser ou não observada (nunca forçada) |
| A3.2 (Rev17-Audit-Fix2) | A | `scenarios/group-a.mjs` | `publishState`, expiração real do orçamento | 2 | idem | Primeira tentativa real já rejeitada, sem recuperação indevida, sem repetição artificial | **Implementado, não executado** | `classification: real-transaction` — orçamento real curto (8000ms/0, só para este cenário); commit após expiração estimada é FAIL; exige timeout remoto |
| A4 | A | `scenarios/group-a.mjs` | `publishState` (dois lados) | 2 | idem | Sequência branco→preto sem erro | **Implementado, não executado** | não verifica ausência de duplicação de orçamento por leitura administrativa (pendente) |
| B1 | B | `scenarios/group-b.mjs` | `reconcilePublication` (sem contexto) | 2 | idem | `outcome: 'blocked'` quando não há publicação em voo | **Implementado, não executado** | — |
| B2 | B | `scenarios/group-b.mjs` | `reconcilePublication` → `decideReconciliation` real | 2 (síntese) | idem | Nunca `recovered`/`timeout` quando `uncertain:true` | **Implementado, não executado** | `classification: synthetic-injection` — reproduz o campo de entrada do R17-10, não a corrida original |
| B3 (Rev17-Audit-Fix2) | B | `scenarios/group-b.mjs` | `runTransaction` real, `goOffline`/`goOnline` reais | 2 | idem | Desconexão real coordenada exatamente na entrada real de `runTransaction()`, sem substituir o resultado; classificação/estado remoto registrados | **Implementado, não executado** | `classification: synthetic-sync-real-operations` — o ponto de sincronização é real (sinal de entrada na shim), a desconexão é real; PASS só com uncertain e reconciliação verificada, INCONCLUSIVE se a janela não for alcançada ou o SDK aguardar e confirmar |
| B4 (Rev17-Audit-Fix2) | B | `scenarios/group-b.mjs` | `get` real, `reconcilePublication` → `decideReconciliation` real, `goOffline`/`goOnline` reais | 2 | idem | `decideReconciliation()` real rebaixa para `blocked`/`conectividade-insuficiente` quando a conectividade muda durante a janela de entrega de uma leitura real | **Implementado, não executado** | `classification: synthetic-sync-real-operations` — a barreira controla só a ENTREGA de um resultado já real, nunca seu conteúdo; `connectionGeneration` nunca é lida diretamente, só o efeito observável; exige o controle B4-controle para isolar causalidade |
| B4-controle (Rev17-Audit-Fix2) | B | `scenarios/group-b.mjs` | idem, sem mudança de conectividade | 2 | idem | Mesma sincronização de entrega; `outcome: 'recovered'` (sem instabilidade) | **Implementado, não executado** | `classification: real-read` — prova que o bloqueio de B4 vem da instabilidade induzida, não da própria sincronização |
| 43 verificações de `decideReconciliation` | B (decisão pura) | `tests/online-reconciliation.mjs` | `decideReconciliation` real | 1 | nenhuma | 0 falhas | **Executado na revisão cruzada anterior** (reaproveitado como evidência, não reexecutado nesta entrega) | não é Nível 2 nem 3 — cobre só a árvore de decisão pura |
| Grupo E (fixtures/integration) | E | `fixtures.mjs`, `integration.mjs` | regras do RTDB + transações reais | 2 | `firebase`+DB Emulator | 0 falhas, divergências esperadas = 0 | **Preservado; reexecução EXIGIDA pela autorização antes da aprovação estável, não feita nesta entrega** | — |
| Grupos C e D (completos) | C, D | — | closures de `chess-game.js`, DOM real | 3 | navegador real (Playwright ou manual), 2 contextos independentes | ver especificação separada | **Fundidos com a validação prática posterior, por acordo explícito** | não reimplementados em Node, por decisão conjunta |

## Critérios objetivos de aprovação desta entrega específica

- Todo arquivo novo passa `node --check` (17/17 confirmado nesta sessão).
- Nenhum arquivo da lista "byte a byte idêntico" da autorização foi tocado (ver verificação na
  seção 9 do README e o relatório de integridade anexado a esta entrega).
- `preflight.mjs` não reporta nenhum `fail` nesta sessão (reportou `pass` ou
  `not_executable`, nunca `fail`) — condição mínima para considerar a infraestrutura
  "corretamente fail-closed", ainda que incompleta por falta de dependências.
- Nenhum cenário de A/B é reportado como `pass`/`fail` de execução real nesta entrega — todos
  os status de cenário presentes neste pacote refletem implementação, não execução.

## Critérios objetivos de aprovação — Rev17-Audit-Fix2 (cenários A3.1/A3.2/B3/B4)

- Todo arquivo novo/modificado passa `node --check` (6/6 confirmado nesta sessão: `client-worker.mjs`,
  `coordinator.mjs`, `firebase-shim-database.mjs`, `scenarios/common.mjs`, `scenarios/group-a.mjs`,
  `scenarios/group-b.mjs`).
- Nenhum arquivo fora de `audit-emulator/harness/` foi tocado (confirmado por `diff -rq` contra a
  base Rev17-Audit-Fix já fechada) — fingerprint de produção (`728b48...7466e1c`) e hash das regras
  (`269b326c...6bd2da68`) continuam idênticos.
- Os quatro mecanismos novos da shim do Database (injeção de `serverTimeOffset`, portão de entrada
  em `runTransaction`, portão de entrega em `get()`) são aditivos: nenhuma função pré-existente da
  shim teve sua assinatura ou comportamento padrão (sem armar nada) alterada.
- A aprovação de A3.1/B3/B4 nesta entrega é por REVISÃO DE CÓDIGO e análise das regras reais do
  Firebase (documentada nos comentários de `scenarios/group-a.mjs`/`group-b.mjs`), não por execução
  — a execução real contra o Emulator fica, como sempre, a cargo do ambiente dos auditores.
- PASS definitivo de A3.1/A3.2/B3/B4/B4-controle só é declarado após a primeira execução real
  reportar a cadeia completa esperada (ver taxonomia acima); um relato `inconclusive` não bloqueia a
  aprovação da infraestrutura em si, apenas registra que aquela condição específica não foi
  comprovada naquela execução.

## Fix3 — critérios prevalecentes

A3.1 exige três erros reais e margens observadas, restauração do offset, estado intacto antes/depois, orçamento estimado positivo e dois lances posteriores. A3.2 exige rejeição, estado intacto e timeout confirmado. B3 desconecta antes da chamada SDK, reconecta independentemente da conclusão; não prova desconexão no meio de transação já enviada. B4 exige eventos novos false/true antes de liberar leitura e controle recovered. Nenhum cenário novo executado nesta sessão.
