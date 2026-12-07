# Changelog

## v1.1.1 — Stability Update (candidata à release) — 2026-12-07

### Estabilidade do PvP Online

- Classificação de rejeição definitiva e publicação incerta; margens progressivas de 1500, 2250 e 2750 ms, condicionadas à integridade do estado remoto.
- Compactação de estados, timeline e chaves de posição; identificação de builds mistos por fingerprint.
- Reconciliação não destrutiva, restauração confirmada, limpeza de premove, bloqueio temporário e descarte de operações obsoletas. Publicações incertas não são republicadas automaticamente.
- Relógio visual sincronizado durante bloqueio; exportação PGN restrita aos movimentos confirmados durante reconciliação; descarte de snapshots de rodadas antigas e contabilização correta de resultados terminais remotos validados.

### Testes, auditoria e organização

- Auditoria de navegador: 45/45 resultados consolidados na execução de referência, código de saída 0 e revisão independente favorável. Quatro resultados usam `controlled-fresh-handshake`; subexperimentos convencionais permanecem inconclusivos.
- Testes e auditorias organizados em `modules/`; documentação consolidada e workflow `browser/audit test`. Regressão integrada do novo candidato pendente.
- Ferramentas públicas de depuração removidas; coleta de eventos da auditoria por cliente, sem depender de botões ou área de transferência.
- Regras Firebase preservadas; lockfile atualizado exclusivamente para remover a dependência de depuração. Residual R1 permanece conhecido. A aprovação não implica ausência total de defeitos nem eliminação da causa de toda rejeição inicial.


## v1.1.0 — 2026-12-01

### Segurança e estabilidade

- Etapa 1: endurecimento das regras do Firebase e validação independente dos movimentos recebidos, contra estados manuais de script no console (forjamento de resultados).
- Etapa 2: relógio autoritativo, proteção dos orçamentos temporais, resolução de timeout e tratamento de concorrência e cache frio.
- Início do relógio no primeiro contato das brancas, inclusive após revanche; sincronização entre clientes e continuidade da contagem durante desconexões após o início.
- Limpeza de mensagens de depuração e comentários redundantes, sem alterações intencionais nas regras ou nos algoritmos.

### Validação e limitações

- 54 testes práticos aprovados, conforme o relato do projeto.
- Auditoria final no Firebase Emulator: zero falhas ou divergências detectadas e oito testes inconclusivos de fronteira temporal (código de saída 2), isso não constitui prova de ausência de vulnerabilidades.
- Margem preventiva de 1500 ms mantida, calibração sob diferentes condições de rede não concluída.
- Residual R1: as regras do firebase ainda podem aceitar um estado forjado com avanço de ply, o validador local do cliente rejeita estados inválidos, mas não impede sua persistência/injeção no banco de dados nem elimina a possibilidade de indisponibilidade da sala ou resultados contraditórios, a eliminação completa requer validação confiável no servidor, '(explicitamente um Back-End conclusivo que identifique regras enxadristicas, que atualmente não está incluso no projeto, somente via rules Firebase e o Validador do Projeto).' essa limitação é conhecida, mas está fora do escopo desta versão.
- A pasta `audit-emulator` e os testes foram preservados para reprodução das verificações.
