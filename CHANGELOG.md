# Changelog

## v1.1.1 — Stability Update (pré-release)

### Estabilidade do PvP Online

- Classificação de rejeições e publicações incertas, com margens de 1500, 2250 e 2750 ms conforme o estado remoto
- Compactação de estados, timeline e chaves de posição. Identificação de builds mistos por fingerprint
- Recuperação de estados confirmados, limpeza de premoves e descarte de operações antigas, sem republicação automática de operações incertas
- Sincronização do relógio durante bloqueios, PGN com lances confirmados e contabilização de resultados validados
- Confirmação REST autenticada de resultados, sem fallback para o cache do SDK, com até três tentativas
- Confirmação silenciosa, com opção de tentar novamente apenas em caso de falha persistente
- Correção do cancelamento prematuro da confirmação durante atualizações da mesma rodada
- Invalidação local de resultados divergentes, sem registro de resultados provisórios
- Correção do AbortError após leituras REST concluídas, mantendo o timeout
- Retorno ao menu após invalidação. Vitória por abandono para o adversário após saída confirmada e lances jogados, com análise, PGN e sem revanche. Aborto sem resultado antes do primeiro lance

### Segurança do PvP Online

- Endurecimento das regras do Firebase, com restrição dos campos aceitos no controle de tempo, partida, estado e histórico online, além da validação de tipos e limites internos
- Preservação do relógio autoritativo e da validação independente de lances no cliente
- Controles de compatibilidade e recuperação seletiva de dados legados sintéticos no Emulator

### Testes, auditoria e organização

- Testes e auditorias em `modules/`, com lockfiles próprios
- Workflow manual `browser/audit test`, na branch `audit/browser-master`, com os jobs `audit_preflight_browser` e `audit_preflight_integrated`
- Remoção de ferramentas públicas de depuração, mantendo a instrumentação de auditoria
- Redução de comentários extensos e remoção da telemetria de desempenho da análise arquivada, mantendo o cache, a análise e os avisos de erro
- Atualização do fingerprint dos cinco módulos críticos, com as regras da Fase 2B preservadas

### Validação e limitações

- Auditoria anterior à confirmação REST: 175/175 resultados aprovados (45 de navegador e 130 integrados), código de saída 0
- Revalidação integrada no Termux: 42/42. Testes pós-implantação: 9/9 escritas indevidas rejeitadas
- Invalidação local, resultados legítimos, correção do AbortError e diálogos de abandono testados em navegador real
- Teste original de segurança repetido em produção, com escrita rejeitada. O hash das regras em produção não foi verificado de forma independente
- Suíte rápida aprovada no pacote final: 27/27 testes de confirmação terminal e 28/28 testes unitários de navegador
- Suíte estendida aprovada na revisão anterior. Última execução parcial por limite de tempo: 12/12 posições perft e 96.945 sucessores legítimos aceitos em 420 partidas, sem rejeições indevidas
- Nova auditoria integrada e verificação independente das estatísticas, do arquivamento e do PGN no fluxo de abandono ainda pendentes
- A invalidação local não comprova trapaça nem autoriza punição remota. A saída confirmada é tratada como abandono, mantendo a prioridade do timeout
- Limitações na correlação de identidade e na comparação de observações terminais locais
- Quatro cenários de navegador aprovados com `controlled-fresh-handshake`. Testes de reconexão convencional inconclusivos
- Residual R1: as regras Firebase não substituem a validação enxadrística autoritativa no servidor
- Recuperação de dados antigos testada com fixtures sintéticas. Limpeza de salas antigas adiada, com possibilidade de rejeição de escritas nessas salas

Mais detalhes em [modules/README.md](modules/README.md).

## v1.1.0 — 2026-12-01

### Segurança e estabilidade

- Etapa 1: proteção das regras do Firebase e validação independente dos movimentos recebidos
- Etapa 2: relógio autoritativo, proteção dos orçamentos temporais, resolução de timeout e tratamento de concorrência e cache frio
- Início do relógio no primeiro contato das brancas, inclusive após revanche; sincronização entre clientes e continuidade da contagem durante desconexões após o início
- Limpeza de mensagens de depuração e comentários redundantes, sem alterações intencionais nas regras ou nos algoritmos

### Validação e limitações

- 54 testes práticos aprovados
- Auditoria no Firebase Emulator: zero falhas detectadas e oito testes de limite temporal inconclusivos (código de saída 2). A cobertura é limitada aos cenários testados
- Margem preventiva de 1500 ms mantida. Calibração em diferentes condições de rede não concluída
- Residual R1: o validador local rejeita estados enxadristicamente inválidos, mas não impede toda persistência de estados inválidos no banco. Ainda existe risco de interrupção da partida ou divergência de resultados. A correção completa exige validação no servidor, fora do escopo desta versão
- A pasta `audit-emulator` e os testes foram preservados para reprodução das verificações
