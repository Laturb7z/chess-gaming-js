# Auditoria de navegador — fases 5 e 6 (entrega de implementação)

Baseline: 27 PASS na execução #15, artefato `browser-audit-phase1 (11).zip`, código final 0. A produção (CD-12/CD-13), regras e lockfile permanecem intactos. O runner agora usa `AUDIT_PHASE=6` e timeout externo de 900 s. A definição do workflow não muda.

## Cenários novos

- C4.1-natural-outcome: desistência legítima do adversário durante retenção de leitura real da reconciliação. C4.1-natural-advance: tentativa condicional de avanço legítimo durante uma publicação efetivamente uncertain; exige evento do listener dentro da janela e convergência.
- C4.2-snapshot-order: retenção de snapshot real de ply 1 e entrega depois do ply 2. Ordem registrada sem modificar o conteúdo. É uma condição experimental, não uma afirmação de desordem espontânea do SDK.
- C4.3-admin-invalid: sala dedicada criada para o caso; escrita administrativa somente no namespace local com regras desabilitadas para esse contexto. Verifica rejeição do cliente a estado incompatível; não comprova concorrência natural nem aceitação pelas regras.
- C6-rematch: nova rodada, orçamentos iniciais, novo histórico, continuidade e arquivo anterior preservado. C6-stale-round e C6-stale-room: callback real retido entregue após mudança de rodada e após saída/entrada em nova sala, respectivamente. C6-stale-publication permanece NOT_IMPLEMENTED: não equivale a callback de listener; precisa de resposta pendente de publicação/reconciliação atravessando transição legítima de geração.
- D4: empate por acordo, mate legítimo, abandono e aborto por desconexão real, empate por tempo e impossibilidade de mate. O último usa sequência cooperativa de 34 meios-lances, validada pelo motor real, tempo 2+1 e expiração real das brancas; as pretas têm apenas o rei. D1 cobre timeout comum, F2 cobre desistência.
- C2-restore-failure: NOT_EXECUTABLE. Snapshot privado ausente não foi reproduzido sem modificar produção. Não é permitido adulterar a closure do jogo.
- C3.1-inflight, C3.2-uncertain, C3.3-late-confirmation e B3-browser: tentativa isolada com correlação semântica da publicação e escrita real no socket local. A resposta real correspondente é observada, retida pela interrupção do socket e não entregue ao cliente. O SDK decide a classificação, não o adaptador. O teste não fabrica exceções, não altera respostas ou dados, não garante uma escrita confirmada nem um retorno uncertain. Se o protocolo não corresponder, o SDK resolver normalmente ou a janela não for comprovada, os caminhos não exercitados permanecem INCONCLUSIVE. Não são registrados frames, tokens ou dados brutos do protocolo.

## Limitações

Os novos cenários ainda não foram executados no Chromium com os emuladores reais nesta entrega. C6-stale-publication e C2-restore-failure continuam explicitamente pendentes; reconexão durante operação obsoleta de publicação não está comprovada. C4.1-natural-advance depende de reprodução real de uncertain e confirmação tardia. C4.2/C6-stale-round/C6-stale-room verificam entrega controlada, não a ordem natural do protocolo. Nenhuma conclusão sobre defeitos de produção é feita antes da execução. O teste administrativo fica isolado dos demais e não toca Firebase de produção. As variantes e resultados cobertos não constituem prova de ausência absoluta de defeitos.

## Relatório e execução

São exigidos 45 IDs distintos: 27 anteriores e 18 novos. Código 0 somente com todos PASS; código 1 para FAIL, violação, relatório incompatível ou processo com código inesperado; código 2 para cobertura incompleta. Cenários obrigatórios ausentes são marcados NOT_EXECUTABLE. `late.test.mjs` valida sequência, IDs e consolidação com dados de teste sintéticos; não substitui a execução integrada. Não remover os registros pendentes para obter verde.
