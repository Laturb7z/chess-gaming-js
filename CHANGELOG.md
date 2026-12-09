# Changelog

## v1.1.1 — Stability Update — 2026-12-09

### Estabilidade do PvP Online

- Classificação de rejeição definitiva e publicação incerta; margens progressivas de 1500, 2250 e 2750 ms, condicionadas à integridade do estado remoto.
- Compactação de estados, timeline e chaves de posição; identificação de builds mistos por fingerprint.
- Reconciliação não destrutiva, restauração confirmada, limpeza de premove, bloqueio temporário e descarte de operações obsoletas. Publicações incertas não são republicadas automaticamente.
- Relógio visual sincronizado durante bloqueio; exportação PGN restrita aos movimentos confirmados durante reconciliação; descarte de snapshots de rodadas antigas e contabilização correta de resultados terminais remotos validados.

### Segurança do PvP Online

- Fechamento estrutural de registros de sala, partida e histórico no escopo das Fases 1, 2A e 2B, com validação ampliada de tipos e formatos internos conhecidos.
- Preservação das validações autoritativas do relógio e da validação independente de lances no cliente.
- Controles de compatibilidade e recuperação seletiva de dados legados sintéticos no Emulator.

### Testes, auditoria e organização

- Testes e auditorias organizados em `modules/`, com lockfiles separados para o harness integrado e o navegador; workflow `Browser audit — Phase 1` preservado durante o desenvolvimento.
- Execução #34: 130/130 resultados integrados e 45/45 resultados consolidados de navegador, total de 175/175. Os quatro conjuntos de regras integrados terminaram com código 0; o navegador consolidado também terminou com código 0.
- Quatro resultados excepcionais do navegador usam `controlled-fresh-handshake`; subexperimentos convencionais permanecem inconclusivos. Reexecução verde informada pelo operador, sem inspeção individual dos respectivos artifacts.
- Suíte rápida aprovada; suíte estendida concluída com mensagem de sucesso no Termux, segundo registro do operador (código de saída original não preservado). Foram registrados 12/12 posições perft, 420 partidas simuladas e 96.945 sucessores legítimos aceitos, sem rejeições indevidas nessa bateria.
- Ferramentas públicas de depuração removidas; coleta controlada de eventos durante a auditoria, sem depender de botões ou área de transferência.
- Revisão final de organização: padronização de comentários e espaçamento em módulos próprios; remoção da telemetria de desempenho da análise arquivada, preservando o fluxo de análise, o cache e os avisos de erro.
- Os cinco módulos cobertos pelo fingerprint e as regras da Fase 2B permanecem idênticos à revisão independente.

### Limitações e publicação

- Residual R1 permanece conhecido: as regras do Firebase não constituem um motor de xadrez autoritativo no servidor. A aprovação é limitada aos cenários exercitados e não garante ausência de falhas.
- A recuperação de dados legados foi demonstrada em fixtures sintéticas; não representa inventário ou migração de produção.
- Revisão independente final concluída sem divergências no escopo revisado; suíte rápida e estendida reproduzidas com código de saída 0 em ambiente independente.
- Revalidação integrada no Termux: 42/42 resultados aprovados. Validação funcional no Emulator e em produção confirmada pelo operador.
- Pós-implantação em 09/12/2026: 9/9 escritas indevidas rejeitadas nos registros fornecidos pelo operador; o teste independente de outcome também foi rejeitado (cenário repetido). O hash das regras efetivamente ativas não foi verificado de forma independente.
- Limpeza dos dados legados adiada por decisão do administrador; salas antigas podem apresentar rejeições de escrita. A compatibilidade integral dos dados reais não foi comprovada no Emulator.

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
