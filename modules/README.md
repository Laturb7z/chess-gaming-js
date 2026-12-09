# Testes e auditorias

Ferramentas de validação do Chess Gaming JS, destinadas a verificar as regras do xadrez, a segurança e a estabilidade do PvP Online.

## Estrutura

- `tests/`: testes locais de lógica, regressão e regras.
- `audit-emulator/`: auditoria Firebase e integração entre clientes Node.js e Chromium.
- `scripts/`: geração e verificação do fingerprint dos módulos críticos.

## Testes locais

Requerem Node.js 22. Execute na raiz do projeto, sem instalar dependências adicionais nessa pasta.

| Comando | Finalidade |
| --- | --- |
| `npm test` | Suíte local completa |
| `npm run test:quick` | Regressões rápidas |
| `npm run test:modules` | Validação dos módulos JavaScript |
| `npm run test:security` | Publicações, relógios e reconciliação |
| `npm run test:extended` | Perft e validação de estados |
| `npm run test:browser-unit` | Testes locais da infraestrutura de navegador |

## Firebase Emulator

Requer Node.js 22 e Java 21. Utilize exclusivamente o projeto local `demo-chess-audit`, nunca o Firebase de produção.

```bash
npm --prefix modules/audit-emulator ci
npm run test:emulator:preflight
npm run test:emulator
npm run test:emulator:integrated
```

O preflight não substitui a execução integrada. O harness Node e a auditoria de navegador possuem lockfiles próprios. Preserve ambos e utilize `npm ci` para instalações reproduzíveis.

## Auditoria de navegador

Utiliza Chromium, Playwright, SDK Firebase e dois contextos independentes com emuladores locais. O workflow instala dependências por `npm ci`, verifica o fingerprint e executa a auditoria em um namespace de rede Linux isolado, restrito ao loopback.

No GitHub Actions, o workflow manual `Browser audit — Phase 1` (`.github/workflows/browser-audit.yml`) foi executado na branch `audit/browser-rev17` durante o desenvolvimento. Consulte `combined.json` no artifact `browser-audit-test` e os logs e códigos de saída no artifact `audit-integrated-differential`. O job diferencial utiliza quatro instâncias descartáveis do Emulator, isoladas entre si. Os conjuntos históricos de regras existem exclusivamente para comparação local; não são candidatos à implantação.

A auditoria coleta eventos estruturados do console por cliente, sem depender de controles de diagnóstico na interface.

Os controles de indisponibilidade dos emuladores são executados separadamente e incorporados ao resultado consolidado. O código de saída final é 0 para aprovação completa, 1 para falha e 2 para cobertura inconclusiva ou incompleta.

## Cobertura

- Movimentos legais e ilegais, xadrez clássico e Chess960.
- Validação de estados, regras Firebase e proteção dos relógios.
- Publicação de lances, premoves, rejeições e reconciliação.
- Promoção, roque, revanche e operações obsoletas.
- Encerramento, estatísticas, arquivamento e exportação PGN.
- Isolamento, independência dos clientes e integridade dos módulos.

## Identificadores dos testes

As letras agrupam os cenários por finalidade; os números distinguem casos, não versões do projeto. `ply` significa meio-lance (movimento de um jogador). Os grupos PB, F, C, D e B3-browser compõem os 45 resultados do navegador.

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
| `A2` | Duas publicações concorrentes do mesmo ply; apenas uma confirmada |
| `A3` | Rodada inválida recusada pela guarda da aplicação antes da transação |
| `A3.1` | Rejeição temporal real com offset controlado e recuperação com orçamento positivo |
| `A3.2` | Expiração real antes do primeiro lance das brancas |
| `A3.2b` | Expiração real das pretas após o primeiro lance confirmado |
| `A4` | Continuidade de lances alternados e orçamentos corretos |

### B — reconciliação e conectividade no Node.js

| ID | Verificação |
| --- | --- |
| `B1` | Reconciliação sem contexto permanece bloqueada |
| `B2` | Entrada uncertain sintética bloqueada; controle definitivo recuperável |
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

### F — controles funcionais e mecanismos de teste no navegador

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
| `C3.1-inflight` | Interrupção correlacionada a publicação real em voo |
| `C3.2-uncertain` | Publicação uncertain, bloqueio e progresso posterior do listener |
| `C3.3-late-confirmation` | Confirmação tardia sem republicação |
| `C4.1-natural-outcome` | Resultado legítimo do adversário durante leitura retida |
| `C4.1-natural-advance` | Avanço legítimo do adversário durante reconciliação |
| `C4.2-snapshot-order` | Entrega controlada fora de ordem sem regressão do estado |
| `C4.3-admin-invalid` | Estado inválido inserido pelo administrador local é rejeitado pelo cliente |
| `C5-click-drag-premove` | Bloqueio de clique, arraste e premove; relógio continua |
| `C5-promotion-castling` | Bloqueio e controle positivo de promoção e roques clássico/Chess960 |
| `C6-rematch` | Revanche com nova rodada e preservação do arquivo anterior |
| `C6-stale-round` | Snapshot de rodada anterior não produz efeitos |
| `C6-stale-room` | Callback de sala anterior não produz efeitos |
| `C6-stale-publication` | Resposta obsoleta de leitura de reconciliação não afeta a nova sala |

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
| `D5-duplicate-delivery` | Entrega duplicada de resultado não duplica estatísticas nem arquivo |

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
| `R1` | Limitação residual: estado semanticamente inválido pode satisfazer regras estruturais; exige validação independente no cliente |

## Resultados

| Verificação | Resultado |
| --- | --- |
| Validação de sucessores legítimos | 96.945 aceitos, sem rejeições indevidas na execução de referência |
| Auditoria de navegador | 45/45 PASS consolidado, código de saída 0 na #34 |
| Integrada — original | 18/18, código de saída 0 na #34 |
| Integrada — Fase 1 | 30/30, código de saída 0 na #34 |
| Integrada — Fase 2A | 40/40, código de saída 0 na #34 |
| Integrada — Fase 2B | 42/42, código de saída 0 na #34 |
| Total consolidado | 175/175 (resultados comparativos, não testes independentes únicos) |
| Suíte estendida | Mensagem final de sucesso registrada no Termux; código de saída original não preservado |

O [relatório histórico de referência](audit-emulator/browser/evidence/browser-audit-reference.zip) é anterior à #34. Os artifacts da #34 e os relatórios históricos `FASE1-SCHEMA-CLOSURE.md`, `FASE2A-SCHEMA-CLOSURE.md` e `FASE2B-SCHEMA-CLOSURE.md` são preservados separadamente no arquivo de revisão, fora da raiz da distribuição. Referências a esses nomes em testes e scripts remetem aos documentos arquivados. A reexecução verde foi informada pelo operador, sem inspeção de seus artifacts individuais. Os resultados da #34 correspondem ao candidato validado no Emulator, não à implantação em produção. A revisão independente posterior confirmou a integridade e reproduziu as suítes rápida e estendida (exit 0). A revalidação integrada no Termux obteve 42/42. Em 09/12/2026, os logs pós-implantação fornecidos pelo operador registraram 9/9 escritas indevidas rejeitadas; a validação funcional em produção foi confirmada pelo operador. Essas evidências não verificam independentemente o hash remoto nem a compatibilidade integral das salas legadas. A limpeza de produção foi adiada.

### Validação estrutural

As Fases 1, 2A e 2B ampliam o fechamento dos registros e a validação de seus tipos internos. As suítes locais de schema integram `npm run test:security`. Os controles integrados verificam também compatibilidade e recuperação de dados legados sintéticos. A cobertura não comprova toda a consistência referencial, cardinalidade ou conteúdo semântico dos estados e históricos; não autoriza limpeza administrativa em produção.

### Condições excepcionais

| Cenário | Resultado | Escopo (`approvalScope`) |
| --- | --- | --- |
| `C3.2-uncertain` | PASS | `controlled-fresh-handshake` |
| `C3.3-late-confirmation` | PASS | `controlled-fresh-handshake` |
| `B3-browser` | PASS | `controlled-fresh-handshake` |
| `C4.1-natural-advance` | PASS | `controlled-fresh-handshake` |

Os quatro resultados compartilham um experimento de reconexão com sessão independente controlada. O avanço do adversário ocorre naturalmente pelos canais normais do jogo, mas o antecedente do bloqueio é experimental. Os subexperimentos full-close e half-open com retomada convencional permanecem inconclusivos nos quatro cenários. A aprovação não comprova a recuperação de toda desconexão real nem sua frequência em produção.

## Manutenção e organização

O utilitário `scripts/legacy-room-cleanup.mjs` é um registro histórico da Fase 1, não validado nem autorizado para uso em produção. A recuperação administrativa foi exercitada apenas nos cenários sintéticos do Emulator. A limpeza automática de salas antigas fica fora do escopo desta versão.

A organização final mantém os testes, as fixtures, os lockfiles e a instrumentação necessária ao harness. Os cinco módulos críticos permanecem byte a byte iguais aos aprovados na revisão independente; a telemetria dispensável da análise arquivada foi removida em módulo separado.

## Integridade do build

Verificação dos cinco módulos críticos:

```bash
node modules/scripts/build-fingerprint.mjs verify
```

Após alterá-los, regenere o fingerprint:

```bash
node modules/scripts/build-fingerprint.mjs write
```

Atualize o valor esperado em `modules/audit-emulator/browser/safety.mjs` e execute novamente a verificação e `npm run test:browser-unit`. As duas cópias das regras Firebase devem permanecer idênticas.

## Limitações

Os testes abrangem cenários definidos de funcionamento, sincronização e segurança, incluindo condições excepcionais controladas. Não garantem cobertura de todas as posições, variantes ou condições de rede.

A validação independente no cliente complementa as regras do Firebase, mas não substitui um motor de xadrez autoritativo no servidor.
