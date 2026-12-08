# Fase 2B — tipos e registros internos de state e timeline

## Base e escopo

Base reconstruída localmente a partir do pacote CI-GroupD-FixReview-AuditWorkflow, patches RC19, RC20-RC22, Fase2A e patches documentais de evidências das Fases 1 e 2A. A identidade da regra Fase 2A confere com o hash aprovado na #32. Não é uma comparação integral com a árvore remota nem uma leitura do backup local do operador. A captura da tentativa 2 da #32 confirma os dois jobs verdes; os artifacts da primeira tentativa foram consultados novamente (18/30/30 PASS e três códigos 0; browser exit 0). Nenhum novo acesso remoto ou deploy foi realizado.

A mudança de regras é restrita a `match/state` e `match/timeline` e seus descendentes. Mantém a expressão monotônica de `match/state/gameOver`, as expressões `.write` e demais validações preexistentes. Os campos superiores continuam opcionais; campos null e coleções vazias são omitidos pelo RTDB. Onde um registro de peça, lance, captura, en passant ou delta existe, são exigidos os campos mínimos do formato. Não se exige `promoted` nem `san` (podem estar ausentes em formatos antigos). Os snapshots históricos não herdam a monotonicidade de gameOver.

| Registro | Tratamento |
|---|---|
| state e estado de replay | registros não escalares, flags booleanas, variante e cores enumeradas, posição 960 inteira de 0 a 959, resultado enumerado, textos, contadores inteiros não negativos, tempos numéricos não negativos |
| pieces | coleção de registros type/color/row/col/promoted; coordenadas inteiras 0..7, type texto, cor enumerada, promoted booleano se presente |
| moveHistory e cauda do delta | coleção de registros color/notation/san; color e notation obrigatórios, san opcional |
| capturedPieces | mapa white/black, registros type/image textuais |
| enPassantTarget | quatro coordenadas inteiras 0..7, quando existente |
| clockState | remainingTime white/black numérico não negativo, clockRunning booleano, activePlayer enumerado, incrementTime numérico não negativo; não substitui âncora/orçamentos autoritativos |
| positionHistory e sua cauda | coleção de textos |
| timeline/ply e historyLengths | inteiros não negativos |
| historyDeltas | registro exige base/length/tailLength, inteiros; base >= -1, comprimentos >= 0, tail tipado conforme o histórico |
| piecesPacked | string, não valida o JSON interno |

Os registros internos conhecidos rejeitam campos extras. Os mapas de coleções usam wildcard para validar valores, mas não restringem ainda as chaves a índices canônicos nem garantem sequência densa. Não há validação de cardinalidade, comprimento total de payload, referências entre snapshots, igualdade de tailLength com quantidade real de itens, exclusividade pieces/piecesPacked, integridade semântica da posição ou legalidade dos lances. R1 continua conhecido. Esses limites permanecem explícitos; parte das invariantes já é checada pelo compactador/expansor e pelo validador local, não pelo servidor. Não declarar esta fase como eliminação completa de R1 nem como compatibilidade comprovada com todos os dados históricos reais.

As fixtures do harness antes usavam registros artificiais {san,from,to}; agora produzem {color,notation,san}, como registerMove em gameHistory.js. Três interpretadores locais também usavam strings e currentPlayer='x' como placeholders; foram alinhados ao formato legítimo, sem alterar expectativas, expressões de regras ou a classificação das baterias anteriores. A suíte Fase 2A permanece disponível contra a fixture exata da geração 2A; a nova suíte confere o candidato e seu espelho. Os testes Fase 2A/2B integram test:security. Não foram alterados módulos de aplicação, lockfiles nem dependências.

## Grupo F (Emulator real, preparado mas não executado nesta rodada)

F1–F8: escritas de cliente autenticado em salas sintéticas distintas; mesmos dados nos dois modos. Exigir aceitação e persistência na Fase 2A, rejeição e preservação no candidato. Conferir SDK e leitura administrativa independente no Emulator. F9 usa o publicador real. F10 é controle legítimo. F11/F12 exercitam somente o candidato, com semeadura administrativa, rejeição da publicação, remoção exclusivamente do campo semeado e nova publicação aceita na mesma sala. Não se usa bypass na publicação do cliente.

| ID | Prova | Fase 2A | Fase 2B |
|---|---|---|---|
| F1 | Tipo incorreto em currentPlayer2 | aceita | rejeita |
| F2 | Coordenada de peça fora do tabuleiro | aceita | rejeita |
| F3 | Coordenada inválida de en passant | aceita | rejeita |
| F4 | Tipo inválido em remainingTime | aceita | rejeita |
| F5 | Campo extra em registro de captura | aceita | rejeita |
| F6 | Campo extra em registro de lance na cauda | aceita | rejeita |
| F7 | Comprimento negativo de delta | aceita | rejeita |
| F8 | piecesPacked não textual | aceita | rejeita |
| F9 | Campo extra no registro do lance publicado | aceita | rejeita |
| F10 | Snapshot completo e historyLengths legado; compactação e dois lances | aceita | aceita |
| F11 | Snapshot com campo desconhecido, limpeza seletiva e recuperação | — | rejeita, limpa, aceita |
| F12 | Snapshot com checkmateTitle de tipo inválido, limpeza seletiva e recuperação | — | rejeita, limpa, aceita |

F11/F12 representam dados sintéticos específicos, não inventário de produção, e não autorizam nenhuma migração real. A preparação administrativa reutiliza o ambiente local do Grupo D e o cleanup do coordenador. As esperas existentes verificam a convergência de clientes sem repetir escritas. A prova de recuperação depende de o compactador preservar o campo histórico contaminado até a limpeza, e de o orçamento e a conexão continuarem válidos durante o teste; confirmar isso pelo CI.

## CI e identidade

O workflow mantém caminho `.github/workflows/browser-audit.yml`, nome, dois jobs, lockfiles e isolamento de rede. O job integrado acrescenta a fixture byte a byte da Fase 2A e uma quarta execução isolada. Meta (não resultado medido): original 18, Fase 1 30, Fase 2A 40 (inclui F1–F10), candidato 42 (inclui F1–F12), browser 45; total 175 resultados consolidados. Não confundir esse total com cenários independentes únicos.

- Original: `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`.
- Fase 1: `55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1`.
- Fase 2A: `0dd3c597fccce06df4e4ca028ea0a1a2ead0425e020e43bc4877ab706a7948ed`.
- Candidato Fase 2B: `452cbd2f9a5f0a668a876996e1bea3995f8a135ab2071c1022fa80718448dede`.
- BUILD_FINGERPRINT: `52c17426a5a1781d2b241d93357d2b2e53fe4968a75605d2bcd69f462318ae1c` (inalterado).

## Verificações executadas localmente

- npm run test:quick: exit 0, incluindo test:security, ST (22/22), E (8/8), Fase 2A (5/5), Fase 2B (14/14) e browser unitário (27/27).
- node --test modules/audit-emulator/harness/scenarios/common.test.mjs: 3/3.
- node --check: 12 MJS modificados/adicionados; Bash -n e parsing YAML aprovados.
- build-fingerprint.mjs verify: exit 0; hashes e espelho conferidos.
- Não executados: Firebase Emulator, CI remoto e suíte estendida nesta rodada. A matriz F local avalia expressões .validate e normalização de fixtures; não demonstra autorização .write nem o comportamento do servidor. F11/F12 ainda sem execução real. Não afrouxar critérios de saída para aprovar o CI.
- Nenhuma alteração na main, audit/browser-rev17 ou produção foi realizada remotamente. Não executar legacy-room-cleanup.mjs em produção. Manter backup da Fase 2A e revisar os novos artifacts antes de avançar.

## Evidências da execução #33 e correção RC-23

Artifacts recebidos do operador, correspondentes à captura da execução #33 (commit abreviado `1bce829`):

- `audit-integrated-differential (4).zip`: SHA-256 `75d6cfa8471cafe944eea7d9ee142f75e24771b3e605284c78ff73762168b041`.
- `browser-audit-test (4).zip`: SHA-256 `cfd9f010e738f171c0ccbd6b67d18b735ae92c742389c98c0950e4f5720c354d`.

Os quatro logs integrados terminam com exit 0: original 18/18, Fase 1 30/30, Fase 2A 40/40 e Fase 2B 42/42. F1–F10 foram exercitados nos dois últimos modos e F11/F12 passaram no candidato, incluindo semeadura, rejeição, limpeza seletiva e recuperação na mesma sala sintética. Não houve ERROR/FAIL/INCONCLUSIVE nos quatro logs integrados. O browser terminou com exit 1: 41 PASS, quatro FAIL, sem IDs ausentes, duplicados ou inesperados. Total: 171/175 resultados consolidados. `report.json` registra o hash da Fase 2B e o fingerprint esperados, sem violações de isolamento.

Os quatro FAIL (`C3.2-uncertain`, `C3.3-late-confirmation`, `B3-browser`, `C4.1-natural-advance`) compartilham a mesma execução `controlled-half-open`, etapa `opponent-advance`. O transporte antigo encerrou remotamente de forma limpa (código 1005); o novo handshake reconectou. Antes do clique, a observação registra sala ready, ply 2, sem outcome e sem overlay. Após o timeout de clique de 30000 ms, a sala está interrupted, terminal, não rejoinable, interruptedBy black, departureKind disconnected, outcome abandon/black, com match preservado. O overlay das brancas mostra vitória por abandono e intercepta o clique em g1. Não houve registro de nova publicação das brancas nem evento receive-outcome nesse trecho. O `full-close` também ficou inconclusivo; a tentativa complementar fresh não foi executada porque half-open retornou FAIL.

RC-23: o ramo interrupted com abort/abandon em `onlineLobby.js` invoca onOutcome e retorna antes do instrumentLog('receive-outcome') localizado no fluxo normal. Portanto o evento exigido por lostAdvanceWindow não é emitido nesse ramo. A correção altera somente o harness: mantém as evidências de fechamento remoto limpo, estado terminal específico, match intacto, UI compatível e ausência de nova publicação/invalidação; acrescenta caminho alternativo de comprovação pelo estado anteriormente recebido na mesma sala/rodada e arquivo real das brancas (`1-0`, motivo abandono, histórico e estatísticas exatos, sem duplicação). A coleta de arquivo é limitada a cinco segundos, sem repetição de escrita, clique ou alteração de estado. Se a prova faltar, o timeout continua FAIL. A perda comprovada da janela é INCONCLUSIVE, não PASS, e apenas no experimento convencional. O fresh-handshake continua obrigado a comprovar reconciliação, avanço e convergência reais; FAIL não pode ser mascarado. Não se altera a regra de consolidação nem se afirma que a política de reconexão esteja livre de limitações.

Validação local RC-23: `npm run test:quick` exit 0; browser unitário 28/28 (novo teste positivo e controles negativos para arquivo ausente/incompatível, histórico, rodada, sala, resultado contraditório, publicação indevida e invalidação); common.test.mjs 3/3; sintaxe MJS e fingerprint verificados; hashes das regras e fixtures inalterados. O novo teste usa arquivo sintético, não um arquivo recuperado da #33, pois aquele artifact não coletou essa informação. O novo caminho precisa ser exercitado no CI real. Nenhuma mudança no workflow, regras, produção, aplicação, lockfiles ou critérios de saída. Suíte estendida e Emulator não executados localmente nesta rodada. Base reconstruída a partir dos ZIPs da conversa, não comparação integral com a branch remota. Manter registro da #33 como falha e executar novo commit na branch de auditoria. Nenhuma operação remota realizada.

## Consolidação da execução #34 e preparação do encerramento

Primeira tentativa da #34 (captura: ambos os jobs verdes, 8m03s). Evidências recebidas do operador e novamente inspecionadas:

- `audit-integrated-differential (5).zip`: SHA-256 `ed9122556c5959ba1cdca5f4db1dc6e846818e382f895b2733661cb08e4c969e`.
- `browser-audit-test (5).zip`: SHA-256 `4b3fdf6e7bc295e0ac5f40fd36747d16acf11addf541c212d5d62a7335ef1331`.
- Quatro códigos de saída integrados iguais a 0. Totais dos cenários A–F (sem os controles de preflight): original 18, Fase 1 30, Fase 2A 40, Fase 2B 42; 130/130. O Grupo F novamente aprovado, inclusive F11/F12.
- Browser: `combined.json` com exit 0, 45 PASS, zero FAIL/INCONCLUSIVE consolidados, listas de ausentes, duplicados e inesperados vazias. `job-exit-code.txt` igual a 0. Os códigos dos subexperimentos são [0,0,2]; `report.json` tem exit 2, sem violações, hash e fingerprint esperados. Os quatro resultados excepcionais têm escopo `controlled-fresh-handshake`; o `full-close` permanece inconclusivo. Não interpretar o resultado consolidado como aprovação de todos os subexperimentos ou comprovação específica do caminho alternativo de arquivamento do RC-23.
- Total consolidado 175/175, sem contar novamente preflight. São resultados de execuções comparativas, não 175 testes independentes únicos.
- O operador informou que a reexecução também passou. Os artifacts dessa segunda tentativa não foram recebidos nesta rodada; não atribuir a eles os hashes ou resultados individuais da primeira tentativa.

### Regressão local de encerramento (8 de dezembro de 2026)

Base reconstruída com os ZIPs e patches da conversa até RC-23, incluindo os patches documentais anteriores; não comparada integralmente com o HEAD remoto. `npm run test:quick` exit 0; browser unitário 28/28; `node --test modules/audit-emulator/harness/scenarios/common.test.mjs` 3/3; `build-fingerprint.mjs verify` exit 0; ambas as cópias das regras e as três fixtures conferidas. A suíte estendida teve execução limitada a 15 segundos (exit 124): perft completou as 12 posições de referência e o teste da posição inicial, todos com valores esperados. A etapa validate registrou 96.945 sucessores legítimos aceitos em 420 partidas (64 mates), zero rejeições indevidas, antes do limite. Uma execução separada de validate limitada a 18 segundos também terminou com exit 124 após o mesmo resultado parcial. Não declarar a suíte estendida aprovada; executar integralmente no Termux e preservar o log e o exit code.

### Riscos residuais e decisão de escopo

O fechamento de schema e tipos está demonstrado para a cobertura exercitada. Não equivale à validação semântica autoritativa pelo servidor (R1). Permanecem fora da garantia atual: índices e densidade de coleções, cardinalidade e limites de payload, consistência referencial de snapshots/deltas, correspondência entre comprimentos e caudas, exclusividade dos formatos de peças e conteúdo interno de piecesPacked. Não impor novas restrições nesta etapa sem mapear formatos legítimos e definir critérios de compatibilidade. Uma futura arquitetura autoritativa deve validar e persistir transições no backend confiável, com orçamento de recursos e controle de concorrência; não prometer eliminação de R1 nesta versão.

### Portões de encerramento e publicação

1. Preservar backup local do commit verde da Fase 2B e os dois artifacts da reexecução, sem tag.
2. Executar integralmente `npm run test:extended`, além das verificações rápidas, no checkout aprovado; registrar códigos de saída, logs e commit.
3. Realizar regressão funcional legítima em ambiente de testes: clássico e Chess960, ambos os lados, relógios, premove, promoção, roque, en passant, empate, timeout, reconexão, revanche, replay, arquivo e exportação PGN. Registrar os resultados e quaisquer falhas observadas.
4. Consolidar documentação e revisão independente de escopo, código, regras e evidências. Preparar plano de implantação e reversão com revisão das regras legadas e inventário administrativo autorizado; nenhum procedimento de limpeza de produção foi autorizado.
5. Não publicar release, fazer merge ou deploy até completar os portões e obter autorização. Os avisos de depreciação do workflow permanecem tarefa de manutenção separada.

Esta atualização é exclusivamente documental; não modifica regras, aplicação, workflows, critérios de saída nem dependências. Nenhuma operação remota ou produção executada.
