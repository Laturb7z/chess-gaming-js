# Testes e auditorias

Testes das regras do xadrez, da segurança e da estabilidade do PvP Online do Chess Gaming JS.

## Estrutura

- `tests/`: testes locais de lógica, regressão e regras
- `audit-emulator/`: auditoria Firebase e integração entre clientes Node.js e Chromium
- `scripts/`: geração e verificação do fingerprint dos módulos críticos

## Testes locais

Requerem Node.js 22. Execute na raiz do projeto, sem instalar dependências adicionais nessa pasta.

| Comando | Finalidade |
| --- | --- |
| `npm test` | Suíte local completa |
| `npm run test:quick` | Regressões rápidas |
| `npm run test:modules` | Validação dos módulos JavaScript |
| `npm run test:security` | Publicações, relógios e reconciliação |
| `npm run test:extended` | Perft e validação de estados |
| `npm run test:rooms` | Inspeção e limpeza seletiva de salas (testes locais) |
| `npm run test:browser-unit` | Testes locais da infraestrutura de navegador |
| `node --test modules/tests/online-terminal-confirmation.mjs` | Confirmação REST de resultados, também incluída na suíte rápida |

## Confirmação de resultados online

Os resultados recebidos pelo listener ou durante a reconciliação são verificados por uma leitura REST autenticada da sala, independente do cache do SDK. A confirmação considera a criação da sala, a rodada, o ply, os jogadores, as sessões e o resultado.

São feitas até três tentativas, com limite de quatro segundos por tentativa, incluindo autenticação e leitura da resposta, e intervalos de 400 e 1200 ms. A confirmação é silenciosa, com opção de tentar novamente apenas em caso de falha persistente. A reconexão do SDK também pode retomar a confirmação. Nenhum resultado provisório é salvo.

A invalidação ocorre apenas no cliente afetado. Ao sair de uma partida invalidada após lances jogados, o adversário recebe a vitória por abandono, com registro único, análise, exportação PGN e retorno ao menu, sem revanche. Antes do primeiro lance, a partida é abortada sem resultado. O timeout confirmado mantém a prioridade.

Em navegador real, foram testados os resultados legítimos, a invalidação durante a partida, a correção do AbortError e os diálogos de invalidação e abandono. As estatísticas, o arquivamento e a exportação PGN no fluxo de saída após invalidação também foram validados em testes práticos.

O teste original de segurança foi repetido em produção, com escrita indevida rejeitada pelas regras do Firebase.

A investigação inicial registrou 8/8 verificações sintéticas e 8/8 verificações REST no Emulator. Os testes de confirmação terminal também cobrem o tratamento da saída, a confirmação do resultado e as ações do painel.

A auditoria de navegador e a auditoria integrada da revisão anterior foram aprovadas. A correção da presença na saída voluntária requer nova execução. Os dados estão na seção [Resultados](#resultados).

A comparação de observações terminais locais e a correlação de identidade na classificação de divergências possuem limitações conhecidas.

Não foram adicionados mecanismos de denúncia ou permissões de punição remota. Uma inconsistência local não comprova trapaça.

## Firebase Emulator

Requer Node.js 22 e Java 21. Utilize exclusivamente o projeto local `demo-chess-audit`, nunca o Firebase de produção.

```bash
npm --prefix modules/audit-emulator ci
npm run test:emulator:preflight
npm run test:emulator
npm run test:emulator:integrated
```

O preflight não substitui a execução integrada. O harness Node e a auditoria de navegador possuem lockfiles próprios. Use `npm ci` para instalar as dependências.

## Auditoria de navegador e integração

A auditoria de navegador utiliza Chromium, Playwright, SDK Firebase e dois contextos independentes com emuladores locais.

O workflow manual [browser/audit test](../.github/workflows/browser-audit.yml) instala as dependências, verifica o fingerprint e executa os testes em uma rede Linux isolada, restrita ao loopback. Para utilizar `workflow_dispatch`, o workflow precisa existir na branch padrão.

| Job | Finalidade | Artifact |
| --- | --- | --- |
| `audit_preflight_browser` | Auditoria de navegador com Chromium e Playwright | `browser-audit-test` |
| `audit_preflight_integrated` | Auditoria integrada e diferencial de quatro conjuntos de regras | `integrated-audit-test` |

Os jobs são independentes. A auditoria integrada utiliza quatro instâncias isoladas e descartáveis do Emulator para comparar as regras. As fixtures não são utilizadas em produção.

Os eventos do console são coletados por cliente, sem controles de diagnóstico na interface. Os testes de indisponibilidade dos emuladores são executados separadamente e incluídos no resultado consolidado.

Códigos de saída:

- `0`: aprovado
- `1`: falha
- `2`: cobertura inconclusiva ou incompleta

## Cobertura

- Movimentos legais e ilegais no xadrez clássico e Chess960
- Validação de estados, regras Firebase e proteção dos relógios
- Publicação de lances, premoves, rejeições e reconciliação
- Promoção, roque, revanche e operações obsoletas
- Encerramento, estatísticas, arquivamento e exportação PGN
- Isolamento de rede, independência dos clientes e integridade dos módulos

## Identificadores dos testes

As letras identificam os grupos de testes e os números identificam os casos. `ply` representa o movimento de um jogador (meio-lance). Os grupos PB, F, C, D e B3-browser somam os 45 resultados da auditoria de navegador.

### P — pré-verificação da infraestrutura Node.js

| ID | Verificação |
| --- | --- |
| `P01` | Execução bloqueada sem AUDIT_EMULATOR |
| `P02` | Execução bloqueada sem loader autorizado |
| `P03` | Rejeição de endereços e portas remotos |
| `P04/P05` | Disponibilidade TCP dos emuladores Auth e Database |
| `P06` | Coerência do projeto e namespace local |
| `P07` | Importação CDN desconhecida bloqueada |
| `P08` | Dois clientes autenticados e sala local válida |
| `P09` | Encerramento seguro após falha de processo filho |
| `P10` | Autorização dos cenários após controles obrigatórios |
| `P11` | Escrita proibida rejeitada pelas regras efetivas |

### A — publicação de estado e relógio autoritativo

| ID | Verificação |
| --- | --- |
| `A1` | Âncora do relógio e primeiro lance legal |
| `A2` | Duas publicações concorrentes do mesmo ply, com apenas uma confirmada |
| `A3` | Rodada inválida recusada pela aplicação antes da transação |
| `A3.1` | Rejeição temporal real com offset controlado e recuperação com orçamento positivo |
| `A3.2` | Expiração real antes do primeiro lance das brancas |
| `A3.2b` | Expiração real das pretas após o primeiro lance confirmado |
| `A4` | Continuidade de lances alternados e orçamentos corretos |

### B — reconciliação e conectividade no Node.js

| ID | Verificação |
| --- | --- |
| `B1` | Reconciliação sem contexto permanece bloqueada |
| `B2` | Entrada uncertain sintética bloqueada, com controle definitivo recuperável |
| `B3` | Desconexão controlada na entrada da transação, sem comprovar interrupção em trânsito |
| `B4` | Leitura retida durante mudança de geração de conexão não libera a partida |
| `B4-controle` | Leitura retida com conexão estável permite recuperação |

### PB — infraestrutura do navegador

| ID | Verificação |
| --- | --- |
| `PB01` | Adaptador Firebase ausente |
| `PB02` | Adaptador Firebase defeituoso |
| `PB03` | Requisições HTTP externas bloqueadas |
| `PB04` | WebSockets externos bloqueados |
| `PB05` | Auth Emulator indisponível |
| `PB06` | Database Emulator indisponível: comportamento natural e guarda experimental |
| `PB07` | Namespace incorreto recusado pelo adaptador |
| `PB08` | Importação CDN desconhecida bloqueada |
| `PB09` | Identidades autenticadas distintas |
| `PB10` | Armazenamentos independentes |
| `PB11` | Escritas proibidas rejeitadas nos dois clientes |
| `PB12` | Fingerprint e integridade dos módulos servidos |
| `PB13` | Ausência de violações inesperadas de rede |

### F — controles funcionais no navegador

| ID | Verificação |
| --- | --- |
| `F2-normal` | Partida normal, relógios, sincronização e encerramento |
| `F3-offset` | Injeção e restauração controladas do offset |
| `F3-read` | Retenção e entrega de leitura real |
| `F3-rejection` | Rejeições reais com margens progressivas |
| `F3-rejection-gate` | Retenção do terceiro erro real e restauração do offset antes da reconciliação |
| `F3-connectivity` | Desconexão e reconexão com mudança de geração |

### C — recuperação, concorrência e ciclo de vida no navegador

| ID | Verificação |
| --- | --- |
| `C1-recovery` | Restauração do estado confirmado e continuidade manual |
| `C1-premove-clear` | Limpeza de premoves obsoletos |
| `C2-restore-failure` | Falha de restauração injetada pelo depurador mantém o bloqueio |
| `C3.1-inflight` | Interrupção correlacionada à publicação real em voo |
| `C3.2-uncertain` | Publicação uncertain, bloqueio e progresso posterior do listener |
| `C3.3-late-confirmation` | Confirmação tardia sem republicação |
| `C4.1-natural-outcome` | Resultado legítimo do adversário durante leitura retida |
| `C4.1-natural-advance` | Avanço legítimo do adversário durante reconciliação |
| `C4.2-snapshot-order` | Entrega controlada fora de ordem sem regressão do estado |
| `C4.3-admin-invalid` | Rejeição de estado inválido pelo cliente em ambiente de teste |
| `C5-click-drag-premove` | Bloqueio de clique, arraste e premove, com continuidade do relógio |
| `C5-promotion-castling` | Bloqueio e controle positivo de promoção e roques clássico/Chess960 |
| `C6-rematch` | Revanche com nova rodada e preservação do arquivo anterior |
| `C6-stale-round` | Snapshot de rodada anterior não produz efeitos |
| `C6-stale-room` | Callback de sala anterior não produz efeitos; baixa da presença na saída voluntária |
| `C6-stale-publication` | Resposta obsoleta de reconciliação não afeta a nova sala após transição de contexto controlada |

### D — resultados, exportação, convergência e idempotência no navegador

| ID | Verificação |
| --- | --- |
| `D1-timeout-blocked` | Timeout oficial durante bloqueio e arquivo confirmado |
| `D2-pgn-blocked` | PGN ao vivo exclui movimentos não confirmados |
| `D2-archive-D3-convergence-D5-reconnect` | Arquivamento e replay (D2), convergência e exportações (D3), estabilidade após reconexão (D5) |
| `D4-draw` | Empate por acordo |
| `D4-mate` | Xeque-mate, estatísticas e arquivos convergentes |
| `D4-abandon` | Abandono após início da partida |
| `D4-abort` | Aborto sem partida contabilizada |
| `D4-insufficient-timeout` | Empate por tempo quando o adversário não pode dar mate |
| `D5-duplicate-delivery` | Duas entregas do mesmo snapshot, confirmação REST e registro único de estatísticas e arquivo |

### B3 — controle complementar no navegador

| ID | Verificação |
| --- | --- |
| `B3-browser` | Recuperação de comunicação após publicação uncertain |

### T, S2 e R — proteções temporais e estruturais

| ID | Verificação |
| --- | --- |
| `T1` | Timeout sem expiração real |
| `T2` | Aumento indevido do próprio orçamento |
| `T3` | Redução indevida do orçamento adversário |
| `T4` | Timestamp de turno incompatível com o servidor |
| `T5` | Lance após expiração do tempo |
| `T6` | Reivindicação de timeout pelo lado incorreto |
| `T7` | Timeout após resultado já confirmado |
| `T8 / S2-01` | Inflação acumulada de orçamento e limites da tolerância temporal |
| `T9, T10 / S2-02` | Rejeição de lance após expiração ou exatamente no limite zero |
| `T11 / S2-03` | Remoção indevida de campos do relógio autoritativo |
| `T12 / S2-04` | Timeout e mudança de presença com expiração comprovada |
| `T13 / S2-05` | Prioridade do timeout sobre abandono ou aborto |
| `R1` | Limitação residual da validação semântica de estados pelas regras Firebase |

## Resultados

A auditoria da revisão anterior registrou 175/175 resultados aprovados, sendo 45 de navegador e 130 integrados.

| Verificação | Resultado |
| --- | --- |
| Auditoria de navegador | 45/45, código de saída 0 |
| Integrada — original | 18/18, código de saída 0 |
| Integrada — Fase 1 | 30/30, código de saída 0 |
| Integrada — Fase 2A | 40/40, código de saída 0 |
| Integrada — Fase 2B | 42/42, código de saída 0 |
| **Total consolidado** | **175/175** |
| Suíte rápida | Aprovada, código de saída 0 |
| Confirmação terminal e saída voluntária (build atual) | 31/31 |
| Infraestrutura de navegador — testes unitários | 28/28 |
| Manutenção de salas — testes locais | 26/26 |
| Perft clássico e Chess960 | 12/12 |
| Partidas simuladas | 420 |
| Sucessores legítimos | 96.945 aceitos, sem rejeições indevidas |
| Suíte estendida — revisão anterior | Aprovada, código de saída 0 |
| Suíte estendida — revisão anterior | Última revalidação parcial por limite de tempo |
| Revalidação integrada no Termux | 42/42 |
| Validação pós-implantação | 9/9 escritas indevidas rejeitadas em produção |

O total consolidado inclui resultados comparativos dos quatro conjuntos de regras, sem contabilizar os controles de preflight. Não representa 175 testes independentes únicos.

Na última execução da suíte estendida, os testes perft e a validação dos sucessores legítimos foram concluídos antes do limite de tempo.

### Evidências

Os artifacts correspondem à auditoria anterior à correção da presença na saída voluntária, incluindo os ajustes dos cenários D5, C6 e C5.

- [browser-audit-test.zip](audit-emulator/browser/evidence/browser-audit-test.zip): 45 resultados aprovados, sem resultados ausentes, duplicados ou inesperados. PB05 e PB06 foram aprovados nas execuções complementares.
- [integrated-audit-test.zip](audit-emulator/evidence/integrated-audit-test.zip): 130 resultados aprovados nos grupos A–F. Os quatro conjuntos de regras terminaram com código de saída 0. P08 e P10 passaram com os emuladores ativos.

O artifact de navegador corresponde ao fingerprint anterior abaixo e ao hash das regras da Fase 2B. O novo build precisa ser revalidado.

**BUILD_FINGERPRINT das evidências anteriores:**

```
c8cc70c2e9b3be681a07033e2abf1b5a7728fa76a2085c71ebccd11c719b8785
```

**BUILD_FINGERPRINT atual (auditoria pendente):**

```
7b035783693bea01ed28ee59e1ef581c8f549c593572d8adc4faa74db9d61112
```

**SHA-256 das regras Firebase:**

```
452cbd2f9a5f0a668a876996e1bea3995f8a135ab2071c1022fa80718448dede
```

Os testes de integração foram realizados no Emulator, com verificações adicionais em produção. O hash das regras ativas em produção e a compatibilidade de todas as salas antigas não foram verificados de forma independente.

### Validação estrutural

A validação das regras Firebase foi ampliada em três fases:

- **Fase 1:** restrição dos campos aceitos no controle de tempo e no registro principal da partida
- **Fase 2A:** fechamento dos registros de estado, timeline e históricos, restringindo campos desconhecidos
- **Fase 2B:** validação dos tipos, campos internos e limites de peças, lances, capturas, relógios e históricos

As suítes locais fazem parte de `npm run test:security`. A auditoria integrada também inclui testes de compatibilidade e recuperação de dados antigos sintéticos.

A cobertura não abrange toda a consistência das referências, a quantidade de registros ou a legalidade dos lances.

### Condições excepcionais

| Cenário | Resultado | Escopo (`approvalScope`) |
| --- | --- | --- |
| `C3.2-uncertain` | PASS | `controlled-fresh-handshake` |
| `C3.3-late-confirmation` | PASS | `controlled-fresh-handshake` |
| `B3-browser` | PASS | `controlled-fresh-handshake` |
| `C4.1-natural-advance` | PASS | `controlled-fresh-handshake` |

Os quatro cenários foram aprovados com reconexão em uma sessão independente controlada. O avanço do adversário ocorre pelo fluxo normal do jogo, enquanto o bloqueio inicial é experimental.

Os testes de reconexão convencional (`full-close` e `half-open`) foram inconclusivos. Os resultados não garantem a recuperação em todas as condições reais de desconexão.

## Manutenção e organização

Os testes, fixtures, lockfiles e a instrumentação de auditoria foram preservados. Comentários redundantes e telemetria de desempenho desnecessária foram removidos.

### Manutenção de salas

O script `scripts/legacy-room-cleanup.mjs` inspeciona a coleção `rooms/` em backups JSON, no Firebase Emulator e em produção (somente leitura). A remoção é restrita ao Emulator local (`127.0.0.1:9000`, projeto `demo-chess-audit`). A inspeção de backups e os testes locais não exigem credenciais nem dependências adicionais na raiz.

```bash
npm run rooms:inspect -- --backup=/caminho/backup.json
npm run rooms:inspect -- --emulator
npm run test:rooms
```

Use `--rooms-only` se o JSON tiver sido exportado diretamente da coleção `rooms/`. O prazo padrão é de sete dias de inatividade (`--days=7`). A inspeção classifica cada sala como `keep` (preservar), `review` (revisar) ou `candidate` (candidata à remoção).

Salas ativas, com jogadores presentes, reconexão ou ofertas pendentes são preservadas. Salas recuperáveis podem ser candidatas após o prazo apenas se a partida estiver encerrada, a saída for explícita e ambos os jogadores estiverem desconectados, com datas e resultado coerentes. Campos desconhecidos nas estruturas fechadas pelas regras atuais e dados ambíguos exigem revisão. A classificação estrutural não executa todas as expressões de validação das regras Firebase.

Com o Emulator de teste ativo, selecione apenas os códigos elegíveis:

```bash
npm run rooms:cleanup -- --ids=ABC123,DEF456 --save="$HOME/backup-salas-emulator.json"
```

A remoção exige confirmação interativa (`LIMPAR EMULATOR`), backup da seleção em um arquivo novo, releitura e exclusão condicional por ETag. Alterações concorrentes impedem a exclusão. O limite é de 25 salas por execução. Substitua os códigos de exemplo pelos códigos do relatório.

Não use backups antigos para substituir a coleção atual. A exclusão em produção não está disponível.

### Revisão de salas antigas

Compare backups locais sem alterar o Firebase:

```bash
npm run rooms:inspect -- --legacy-review --backup=/caminho/atual.json --previous=/caminho/anterior.json
```

O backup anterior é opcional. Use o mesmo formato nos dois arquivos (`--rooms-only` para exportações da coleção). O relatório local indica a idade da última data registrada e se o registro mudou entre as exportações. Salas antigas ou inalteradas não são necessariamente inativas; a classificação de remoção não muda. Não publique backups nem o relatório com códigos de salas.

### Manutenção automatizada

O workflow [rooms/cleanup](../.github/workflows/rooms-cleanup.yml) executa testes locais diariamente e pode inspecionar as salas de produção às 06:17 UTC (03:17 em Recife), na branch `main`. O relatório contém contagens por categoria e motivo, sem códigos de salas ou dados dos jogadores. A inspeção remota fica desabilitada até a configuração explícita.

A execução manual no modo `emulator` valida a classificação, o backup, a exclusão condicional e a preservação de uma sala alterada durante a operação. O Emulator deve estar vazio e é descartado após a execução. Para executar localmente:

```bash
npm --prefix modules/audit-emulator ci
npm run test:rooms:emulator
```

Antes de ativar a inspeção remota:

1. Execute o modo `emulator` e confirme a aprovação.
2. Configure [Workload Identity Federation](https://github.com/google-github-actions/auth#setup) no Google Cloud, com uma conta de serviço dedicada, somente com a função `roles/firebasedatabase.viewer`. Restrinja a identidade federada ao repositório, à branch `main` e ao workflow `rooms-cleanup.yml`. Não conceda funções de escrita ou administração.
3. Em Settings → Secrets and variables → Actions → Variables, configure `ROOMS_WIF_PROVIDER` (identificador completo do provider) e `ROOMS_SERVICE_ACCOUNT` (e-mail da conta de serviço). Defina `ROOMS_INSPECTION_ENABLED=true` somente após validar a configuração.
4. Execute manualmente o modo `inspect` na `main` e confira o resumo da Action. Para suspender a inspeção, altere `ROOMS_INSPECTION_ENABLED` para `false`.

Não são necessárias chaves JSON permanentes. A inspeção usa um token OAuth temporário e uma leitura HTTPS da coleção `rooms/`, sem alterações no banco. A manutenção no Emulator foi validada em teste local e a autenticação de produção foi confirmada por inspeção somente leitura no GitHub Actions. A exclusão automática em produção permanece desabilitada e exige uma etapa separada de validação.

## Integridade do build

Verificação do fingerprint dos cinco módulos críticos:

```bash
node modules/scripts/build-fingerprint.mjs verify
```

Após alterações nesses módulos, regenere o fingerprint:

```bash
node modules/scripts/build-fingerprint.mjs write
```

Atualize o valor esperado em `modules/audit-emulator/browser/safety.mjs` e execute novamente a verificação e `npm run test:browser-unit`.

As duas cópias das regras Firebase devem permanecer idênticas.

## Limitações

Os testes cobrem cenários definidos de funcionamento, sincronização e segurança. Não abrangem todas as posições, variantes ou condições de rede.

Os testes sintéticos não substituem as verificações de integração e os testes em navegador real.

O residual R1 permanece como limitação arquitetural. A validação independente no cliente complementa as regras do Firebase, mas não substitui a validação enxadrística autoritativa no servidor.