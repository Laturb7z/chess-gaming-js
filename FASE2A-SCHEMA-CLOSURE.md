# Fase 2A — fechamento dos registros de state e timeline

Base reconstruída localmente: CI-GroupD-FixReview-AuditWorkflow + RC19-Patch + RC20-RC22-Patch + Evidencias-CI-Patch. Não é confirmação do conteúdo atual da branch remota; o patch documental da Fase 1 não é incluído novamente neste ZIP. A captura da reexecução #31 confirma dois jobs verdes; os artifacts dessa segunda tentativa não foram reanalisados.

## Escopo

As duas cópias de regras recebem apenas alterações em `match/state` e `match/timeline/$entry`. `captureGameState()` produz 29 campos e o estado atual publicado por `publishState()` conserva esses campos. `onlineTimeline.js` suporta snapshots completos, `piecesPacked` (replay), `historyLengths` legado, `historyDeltas` antigo e incremental. Não impor presença adicional: RTDB elimina valores null e coleções vazias; parte das fixtures do harness também usa estados mínimos.

| Nó | Campos permitidos / tratamento |
|---|---|
| match/state | 29 campos de captureGameState (ver gameState.js); gameOver mantém a expressão preexistente |
| timeline/$entry | ply, state, historyLengths, historyDeltas; preserva validação anterior de ply/state |
| timeline/$entry/state | mesmos 29 campos e piecesPacked; sem copiar a regra monotônica de gameOver do estado corrente para snapshots históricos |
| historyLengths | moveHistory, positionHistory |
| historyDeltas | moveHistory, positionHistory |
| cada delta | base, length, tailLength, tail |

Todos esses registros têm `$other/.validate: false`. Campos conhecidos têm `.validate: true` onde não havia validação anterior. Não é uma validação de tipos, limites, integridade referencial ou semântica de xadrez. A lista de entradas continua dinâmica. `piecesPacked` é texto serializado e não pode ser tratado como registro RTDB. Não foram fechados os registros internos de peças, lances, capturas, relógio, en passant e caudas de histórico. Esses pontos, assim como índices e invariantes de comprimento/referência, ficam para a Fase 2B após a prova real da Fase 2A. A legalidade dos lances continua dependente da validação local (R1). Nenhuma proteção anterior foi removida.

## Identidade

- Original: `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`.
- Fase 1: `55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1`.
- Fase 2A: `0dd3c597fccce06df4e4ca028ea0a1a2ead0425e020e43bc4877ab706a7948ed`.
- BUILD_FINGERPRINT: `52c17426a5a1781d2b241d93357d2b2e53fe4968a75605d2bcd69f462318ae1c` (inalterado).

## Auditoria

O workflow existente mantém nome, caminho, dois jobs, lockfiles e isolamento de rede. O job integrado executa três instâncias descartáveis sequenciais. Os modos e respectivos hashes são verificados explicitamente. O original executa a regressão histórica A/B/C (18 cenários); a Fase 1 e o candidato Fase 2A executam A/B/C/D/E (30 cenários cada). Falhas continuam produzindo código de saída diferente de zero, e os controles posteriores rodam após sucesso dos pré-requisitos mesmo que o primeiro modo falhe. O browser roda com o candidato Fase 2A (meta histórica 45 cenários consolidados, com a ressalva dos controles de handshake).

| Cenário E | Fase 1 (esperado) | Fase 2A (esperado) |
|---|---|---|
| E1 campo extra no estado corrente | aceita | rejeita |
| E2 campo extra na entrada da timeline | aceita | rejeita |
| E3 campo extra no estado de replay | aceita | rejeita |
| E4 campo extra no mapa historyDeltas | aceita | rejeita |
| E5 campo extra no registro delta moveHistory | aceita | rejeita |
| E6 campo extra no mapa historyLengths | aceita | rejeita |
| E7 publicação real com campo extra | aceita | rejeita |
| E8 sequência legítima e timeline compactada | aceita | aceita |

E1–E6 são escritas diretas autenticadas no Emulator em salas sintéticas; E7 usa o publicador real, E8 usa dois lances reais do harness. Cada controle negativo usa uma sala separada. Os estados antes/depois são comparados e falhas não relacionadas a permission_denied não são convertidas em sucesso. A matriz local utiliza expressões extraídas das regras e fixtures sintéticas; não substitui a validação real. E7 local modifica somente o estado corrente para isolar a validação; E7 real também passa pelo compactador, que pode propagar o campo ao replay. A cobertura dos dois é complementar.

## Resultados executados localmente

- `npm run test:quick`: exit 0 (inclui matriz ST 22/22, controles locais E1–E8 e browser unitário 27/27).
- `node --test modules/tests/schema-phase2a.test.mjs`: 5/5 (identidade e escopo, produtor real com DOM simulado, formatos do compactador/expansor, todos os registros fechados e seleção de modo).
- Sintaxe MJS e Bash, YAML parseado, fingerprint e hashes conferidos.
- Não executados: Emulator real, CI remoto e suíte estendida. O ambiente local não contém node_modules do Emulator. Não foram modificadas branches, dependências nem código de aplicação.

## Pendências e operação

Aguardam a primeira execução real da Fase 2A: os três modos integrados, browser, compatibilidade real de variantes e estados terminal/reconexão abrangidos pelo harness anterior, e eventuais divergências. Ainda faltam controles específicos de snapshots legados no Emulator e de recuperação de salas já contaminadas no novo escopo. Campos desconhecidos em snapshots antigos podem sobreviver à compactação incremental e impedir publicações; não presumir que a política da Fase 1 se aplica automaticamente ao estado corrente, que pode ser substituído. Fazer testes sintéticos de persistência, rejeição, limpeza seletiva e retomada antes de qualquer decisão operacional. Não executar legacy-room-cleanup.mjs em produção. Nenhum deploy foi autorizado. A Fase 2A não é a conclusão da Fase 2; Fase 2B e avaliação de migração continuam pendentes. Não encaminhar para revisão externa como entrega final ainda.
