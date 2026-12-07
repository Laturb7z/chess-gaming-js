# Fix9 — sessão de transporte nova como experimento complementar

## Evidência de entrada

O artefato `browser-audit-phase1 (8).zip` da Fix8 contém 41 PASS, zero FAIL, quatro INCONCLUSIVE e exit code 2. No experimento half-open, a publicação foi realmente enviada e classificada uncertain, a leitura do ply 2 foi retida e a sala ainda estava ready antes da retomada. O upstream antigo fechou às 1796643881232, após a abertura do novo às 1796643881230; o SDK observou conexão às 1796643881241, geração 3. A sala acabou interrupted/abandon no ply 2. A proximidade temporal é evidência de associação, não prova de causalidade ou de defeito de produção.

## Novo controle

Preserva o full-close original e a tentativa de retomada da Fix8, inclusive seus resultados. Somente quando a tentativa complementar permanece inconclusiva e nenhum FAIL foi registrado, inicia uma nova partida independente com a opção `freshHandshake` no proxy local. O proxy remove exclusivamente o parâmetro `ls` da URL de saída no primeiro e demais handshakes posteriores à interrupção dessa tentativa (se existir); não modifica frames, dados, credenciais, SDK, mensagens de resultado, estado de presença, registros onDisconnect, regras nem código de produção. O destino é validado pela allowlist antes e depois da transformação; continua exclusivamente o emulador local, no namespace isolado. O upstream antigo fica retido conforme o mecanismo já existente, no máximo 35 segundos, com liberação no cleanup. Isso adia a detecção do fechamento pelo servidor durante a janela experimental e não representa uma reconexão espontânea de produção.

A alternativa só prossegue se o novo hello real contiver um identificador de sessão diferente do hello inicial (comparação em memória, nunca exportada), se ambos os upstreams permanecerem abertos, não houver erro ou fechamento solicitado, o SDK confirmar uma geração de conexão nova e estável e a sala continuar ready sem outcome. A presença continua sob as regras reais. Caso o emulador não aceite a sessão nova, feche a anterior, ou produza abandono, o controle não aprova por presunção.

## Critérios preservados

Exige o mesmo fluxo da Fix8: publicação realmente uncertain, correlacionada ao envio real e à interrupção antes da confirmação no cliente; leitura real do ply 2 retida enquanto desconectado; reconexão real; movimento Nf3 legítimo do adversário durante bloqueio, chegando pelo listener após o bloqueio; rejeição da primeira leitura por conectividade insuficiente; nova leitura estável após backoff na geração atual, com timeline correspondente e confirmed-advanced no ply 3; convergência de tabuleiro e histórico; nenhuma republicação do ply 2, recuperação indevida, invalidação ou arquivo prematuro; continuidade real com Nc6 no ply 4 e sessão ainda ativa. Nenhum critério anterior foi removido. O controle original permanece separado, nenhum FAIL é mascarado e uma aprovação da nova sessão recebe escopo `controlled-fresh-handshake`. Não prova que o SDK de produção naturalmente usa esse handshake ou que a retomada natural sem proxy seja recuperável. C4.1/B3 continuam sujeitos à revisão independente quanto ao escopo experimental.

## Validação

25 testes locais passaram (late 19, safety 4, relógio/PGN 2) em Node 22.16.0. Novos testes: transformação de URL e isolamento, critérios positivos e negativos da sessão distinta, transporte simulado e privacidade da comparação de sessão, combinação de resultados preservando FAIL. Sem execução integrada de Chromium/Firebase nesta entrega. Produção, regras, lockfile e workflow preservados.
