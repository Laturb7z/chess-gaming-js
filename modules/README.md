# Chess Gaming JS — v1.2.0 | Stability Update

## Testes e auditorias

Documentação técnica dos testes das regras do xadrez, da segurança e da estabilidade do PvP Online. Consulte o [README principal](../README.md) e o [CHANGELOG](../CHANGELOG.md) para as funcionalidades e o histórico de versões.

## Estrutura

- `tests/`: testes locais de lógica, regressão e regras
- `audit-emulator/`: auditoria Firebase e integração entre clientes Node.js e Chromium
- `scripts/`: geração e verificação do fingerprint dos módulos críticos, inspeção e comparação de backups de salas e limpeza seletiva no Emulator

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
| `npm run test:rooms:emulator` | Integração de manutenção de salas no Emulator (requer dependências e Java) |
| `npm run test:browser-unit` | Testes locais da infraestrutura de navegador |
| `node --test modules/tests/online-terminal-confirmation.mjs` | Confirmação REST de resultados, também incluída na suíte rápida |

## Confirmação de resultados online

Os resultados recebidos pelo listener ou durante a reconciliação são verificados por uma leitura REST autenticada da sala, independente do cache do SDK. A confirmação considera a criação da sala, a rodada, o ply, os jogadores, as sessões e o resultado.

São feitas até três tentativas, com limite de quatro segundos por tentativa, incluindo autenticação e leitura da resposta, e intervalos de 400 e 1200 ms. A confirmação é silenciosa, com opção de tentar novamente apenas em caso de falha persistente. A reconexão do SDK também pode retomar a confirmação. Nenhum resultado provisório é salvo.

A invalidação ocorre apenas no cliente afetado. Ao sair de uma partida invalidada após lances jogados, o adversário recebe a vitória por abandono, com registro único, análise, exportação PGN e retorno ao menu, sem revanche. Antes do primeiro lance, a partida é abortada sem resultado. O timeout confirmado mantém a prioridade.

Em navegador real, foram testados os resultados legítimos, a invalidação durante a partida, a correção do AbortError e os diálogos de invalidação e abandono. As estatísticas, o arquivamento e a exportação PGN no fluxo de saída após invalidação também foram validados em testes práticos.

O teste original de segurança foi repetido em produção, com escrita indevida rejeitada pelas regras do Firebase.

A investigação inicial registrou 8/8 verificações sintéticas e 8/8 verificações REST no Emulator. Os testes de confirmação terminal também cobrem o tratamento da saída, a confirmação do resultado e as ações do painel.

A auditoria de navegador e a auditoria integrada foram aprovadas na build final da v1.2.0. A correção da presença na saída voluntária também foi validada em partida real. Os dados estão na seção [Resultados](#resultados).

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
| `audit_preflight_integrated` | Auditoria integrada, diferencial de quatro conjuntos de regras e manutenção local de salas | `integrated-audit-test` |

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

### Auditoria consolidada da v1.2.0

A auditoria final registrada nos artifacts deste pacote obteve 175/175 resultados aprovados, sendo 45 de navegador e 130 integrados. Os dois jobs da [execução 44](https://github.com/Laturb7z/chess-gaming-js/actions/runs/49228577037) terminaram com sucesso.

| Verificação | Resultado |
| --- | --- |
| Auditoria de navegador | 45/45, código de saída 0 |
| Integrada — original | 18/18, código de saída 0 |
| Integrada — Fase 1 | 30/30, código de saída 0 |
| Integrada — Fase 2A | 40/40, código de saída 0 |
| Integrada — Fase 2B | 42/42, código de saída 0 |
| **Total consolidado** | **175/175** |

O total consolidado inclui resultados comparativos dos quatro conjuntos de regras, sem contabilizar os controles de preflight. Não representa 175 testes independentes únicos.

### Validação local da v1.2.0

| Verificação | Resultado |
| --- | --- |
| Suíte rápida | Aprovada, código de saída 0 |
| Confirmação terminal e saída voluntária | 31/31 |
| Infraestrutura de navegador — testes unitários | 28/28 |
| Manutenção de salas — testes locais | 21/21 |
| Perft clássico e Chess960 | 12/12 |
| Partidas simuladas | 420 |
| Sucessores legítimos | 96.945 aceitos, sem rejeições indevidas |
| Adulterações genéricas nos testes de estados | 83.185/83.185 rejeitadas |
| Suíte estendida | Aprovada, código de saída 0 |
| Verificação do fingerprint | Aprovada |

### Verificações complementares anteriores

| Verificação | Resultado |
| --- | --- |
| Revalidação integrada no Termux | 42/42 |
| Validação pós-implantação | 9/9 escritas indevidas rejeitadas em produção |
| Presença na saída voluntária | Validada em partida real |

Na v1.2.0, a suíte rápida e a suíte estendida foram concluídas localmente, ambas com código de saída 0. A auditoria final no GitHub Actions também aprovou a suíte rápida e a manutenção no Emulator, incluindo classificação, backup, exclusão condicional e preservação após alteração concorrente.

### Evidências

Os dois artifacts de teste correspondem à auditoria final da v1.2.0 (execução 44, commit `ead548941ce22832caf47a40a9010dc8b9f6987d`). O arquivo de referência histórico permanece separado.

- [browser-audit-test.zip](audit-emulator/browser/evidence/browser-audit-test.zip): 45 resultados aprovados, sem resultados ausentes, duplicados ou inesperados. PB05 e PB06 foram aprovados nas execuções complementares.
- [integrated-audit-test.zip](audit-emulator/evidence/integrated-audit-test.zip): 130 resultados aprovados nos grupos A–F. Os quatro conjuntos de regras terminaram com código de saída 0. P08 e P10 passaram com os emuladores ativos.

O relatório consolidado de navegador tem código de saída 0. A execução principal registrou 43 aprovações e dois casos não executáveis (PB05 e PB06), ambos aprovados nas execuções complementares. Não houve violações de isolamento registradas. Na auditoria integrada, os controles P08 e P10 foram aprovados com os emuladores ativos, após a etapa preliminar sem emuladores. O fingerprint e o hash das regras nos relatórios de navegador correspondem à build final.

**BUILD_FINGERPRINT da v1.2.0:**

```
a2bd7d430ac437af63411082ed7112855de49de375a0388ea0da322b0836ebdf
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

## Integridade da build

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
