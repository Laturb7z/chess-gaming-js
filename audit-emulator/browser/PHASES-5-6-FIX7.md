# Fix7 — estabilização D5 e diagnóstico de transporte independente

Base: Review Final Fix4 + patches Fix5 e Fix6. Artefato Fix6 original: 40 PASS, 1 FAIL (D5-duplicate-delivery), 4 INCONCLUSIVE, nenhum NOT_IMPLEMENTED/NOT_EXECUTABLE. O C2 passou sob injeção controlada pelo depurador. O relatório D5 indicou timeout em D5-delivery sem evidências parciais; não prova duplicação de arquivo ou estatísticas.

## D5

A coleta de diagnósticos via clipboard usava Promise.all em dois contextos do mesmo Chromium. É uma corrida possível, não causa comprovada do timeout. Serializamos todas as chamadas de diagnostics, inclusive a obtenção dos marcadores. A fila se recupera de erros. O D5 aguarda a posição inicial, a âncora de relógio e a publicação confirmada de e4, sem repetir o clique de destino. Verifica marcadores por sala, lado, rodada e ply. A entrega duplicada registra tentativas, retornos, identidade do snapshot e exceção síncrona do callback, sem engolir o erro. As duas entregas e pelo menos dois eventos receive-outcome de cada lado continuam obrigatórios, assim como as asserções anteriores de arquivo, estatísticas, histórico, resultado e estabilidade. O relatório preserva evidências de cada cliente mesmo quando uma asserção falha.

## Transporte

A Fix6 observou fechamento do upstream aproximadamente 306 ms após a interrupção e antes da liberação planejada de 35 s. Não sabemos se o novo handshake, a retomada de sessão, o emulador ou o transporte causaram o fechamento. A Fix7 atrasa somente o estabelecimento do primeiro socket upstream de reconexão em 1200 ms (limite 2000 ms). Mantém a fila de mensagens limitada a 2 MiB, o limite de handshake de 5 s e a retenção original de 35 s. As mensagens são retransmitidas sem alteração. O atraso permite distinguir fechamento anterior ao novo handshake de fechamento posterior, mas não prova causalidade por si só. Nenhum campo de presença, onDisconnect ou regra é alterado. Registra eventos com identificador local, horário, presença do parâmetro ls (nunca seu valor), abertura, controle de protocolo por categoria, erro, fechamento solicitado localmente e fechamento observado com código, wasClean e tamanho do motivo (não registra texto arbitrário). Limite de 128 eventos. Não se modifica o transporte full-close nem os critérios de combinação e aprovação dos quatro cenários inconclusivos. Caso o upstream seja encerrado, o resultado continua INCONCLUSIVE na ausência de violação de invariantes.

## Verificação

20 testes locais aprovados (late 14, safety 4, relógio/PGN 2); testes de transporte com sockets simulados e teste da fila com páginas simuladas. Não houve execução real de Chromium/Firebase nesta entrega. Fingerprint, regras, lockfile e produção inalterados. Não há garantia de 45 PASS; a nova execução é necessária para determinar a causa do D5 e avaliar a janela experimental de transporte.
