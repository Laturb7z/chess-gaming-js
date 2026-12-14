# Changelog

## v1.2.0 — Stability Update 2026-12-14

### Organização e manutenção

- Reorganização dos testes e auditorias no diretório `modules/`
- Atualização do workflow de auditoria no GitHub Actions
- Remoção de ferramentas públicas de depuração
- Limpeza de comentários redundantes e remoção de telemetria desnecessária
- Atualização do fingerprint dos módulos críticos
- Inspeção e comparação local de backups de salas, critérios de expiração e limpeza seletiva restrita ao Firebase Emulator

### Segurança e estabilidade do PvP Online

- Classificação de rejeições e publicações incertas, com margens de 1500, 2250 e 2750 ms conforme o estado remoto
- Compactação de estados, timeline e chaves de posição. Identificação de builds mistas por fingerprint
- Recuperação de estados confirmados, limpeza de premoves e descarte de operações antigas, sem republicação automática de operações incertas
- Sincronização do relógio durante bloqueios, PGN com lances confirmados e contabilização de resultados validados
- Confirmação REST autenticada de resultados, sem fallback para o cache do SDK, com até três tentativas
- Confirmação silenciosa, com opção de tentar novamente apenas em caso de falha persistente
- Correção do cancelamento prematuro da confirmação durante atualizações da mesma rodada
- Invalidação local de resultados divergentes, sem registro de resultados provisórios
- Correção do AbortError após leituras REST concluídas, mantendo o timeout
- Retorno ao menu após invalidação. Vitória por abandono para o adversário após saída confirmada e lances jogados, com análise, PGN e sem revanche. Aborto sem resultado antes do primeiro lance
- Registro da baixa de presença e do horário de desconexão da própria sessão na saída voluntária
- Endurecimento das regras do Firebase, com restrição dos campos aceitos no controle de tempo, partida, estado e histórico online, além da validação de tipos e limites internos
- Preservação do relógio autoritativo e da validação independente de lances no cliente
- Controles de compatibilidade e recuperação seletiva de dados legados sintéticos no Emulator

### Validação e limitações

- Auditoria final da v1.2.0: 175/175 resultados aprovados (45 de navegador e 130 integrados), com manutenção local no Emulator aprovada
- Revalidação integrada no Termux: 42/42
- Testes em produção: 9/9 escritas indevidas rejeitadas
- Invalidação local, resultados legítimos, abandono e baixa de presença na saída voluntária testados em navegador real
- Suíte rápida aprovada: 31/31 testes de confirmação terminal e saída voluntária e 28/28 testes unitários de navegador
- Suíte estendida revalidada integralmente na v1.2.0, com código de saída 0
- Validação de movimentos em 420 partidas simuladas, com 96.945 sucessores legítimos aceitos e nenhuma rejeição indevida
- Limitações conhecidas na confirmação terminal e nos testes de reconexão
- Residual R1: ausência de validação enxadrística autoritativa no servidor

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
