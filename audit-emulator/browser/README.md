# Browser audit — Fase 1 (candidata)

Baseline Rev17-Audit-Fix4. Não altera produção, regras, harness Node ou workflows anteriores. Nenhum cenário C/D implementado. Esta entrega é uma primeira implementação parcial para revisão independente, não uma infraestrutura aprovada.

## Execução
Extraia o patch na raiz do repositório, envie os arquivos para uma branch e disponibilize o workflow na branch padrão (necessário para workflow_dispatch). Em Actions → Browser audit — Phase 1 → Run workflow, selecione a branch desejada. Ao terminar, baixe browser-audit-phase1 em Artifacts. Não são necessários secrets Firebase. Não executar contra produção.

Dependências diretas fixadas em package.json. O ambiente de autoria não resolve registry.npmjs.org (EAI_AGAIN), portanto não foi possível gerar lockfile autêntico, instalar dependências ou executar o navegador/emuladores. A primeira execução gera lockfile e o inclui no artefato; revisar e versionar antes de considerar a instalação reproduzível. Não declarar aprovação até executar npm ci com esse lockfile. Node 22.16.0, Java 21.0.7+6, Firebase CLI 14.27.0, SDK 10.14.1, Playwright 1.51.1. Compatibilidade integrada ainda não verificada.

## Isolamento
Namespace Linux de rede sem interfaces além de loopback; instalação e download antes do isolamento. Falha se unshare não estiver disponível. HTTP/WS allowlist, Service Workers bloqueados, mapeamento exato de CDN para recursos locais, SDK real empacotado via esbuild com chunks compartilhados. A configuração de produção é descartada pelo adaptador. Não há fallback remoto. O marcador de ambiente não é uma prova de isolamento por si só; usar o workflow ou namespace equivalente. O SDK e os adaptadores ainda não foram executados. O roteamento de WebSocket e os imports redirecionados precisam de confirmação operacional.

## Cobertura
PB01/02/03/04/08/09/10/11/12/13: implementações candidatas, não executadas. PB01/02 são probes de import, ainda não demonstram falha do fluxo completo de inicialização. PB05/06/07: NOT_IMPLEMENTED (indisponibilidade real e namespace incorreto). PB12 compara respostas JS e fingerprint; cobertura integral por contexto e prova de diagnóstico-init ainda pendentes. PB13 depende dos demais controles. Não há PASS integrado nesta entrega. A barreira externa e o fluxo de sala também não foram executados.

Relatório JSON com exit 0 completo, 1 falha, 2 incompleto. Falhas interrompem a sequência; itens não alcançados são NOT_EXECUTABLE. Logs brutos, traces e dumps de tokens não são publicados nesta versão; coleta detalhada sanitizada, screenshots e diagnósticos ainda pendentes. O relatório contém somente evidências selecionadas, contagens/tipos de eventos de console e hashes. Logs do CLI podem aparecer no log do job; revisar antes de tornar o workflow público. O timeout externo pode impedir a gravação do relatório; job-exit-code.txt preserva o código do comando isolado.

## Verificação local realizada
node --check nos módulos novos; node --test safety.test.mjs (3 testes). Nenhum teste integrado executado. A fase 1 não está concluída. Não avançar para Fase 2 até completar e validar os controles pendentes. CD-09 e CD-10 continuam reservados às fases posteriores.

## Revisão Phase1-Fix (substitui as ressalvas anteriores onde indicado)
F1: violação inesperada ativa latch síncrono global; novas rotas são recusadas e leituras de recursos locais rechecadas antes de fulfill. Operações já encaminhadas não são retroativamente canceladas; fechamento do navegador e namespace externo permanecem necessários.
F2: PB01/PB02 agora navegam pelo index real, selecionam PvP Online e tentam criar sala; exigem mensagem de falha, console de criação e código vazio. PB05/PB06 possuem execuções separadas com somente Database ou Auth respectivamente, prova TCP de porta ausente e tentativa real de criação. Ausência de erro explícito dentro do limite é INCONCLUSIVE, não PASS. PB07 continua NOT_IMPLEMENTED. PB12 mantém mapas por página, aguarda tarefas de resposta, exige cinco módulos críticos e diagnostic-init via clipboard em ambos os clientes. Nenhum desses caminhos foi executado aqui.
F3: primeira execução sem lockfile apenas resolve dependências com --package-lock-only --ignore-scripts, publica lockfile e termina com código 2. Revisar e versionar antes de nova execução com npm ci. Não executar auditoria com dependências ainda não revisadas.
F4: falha interrompe a sequência principal intencionalmente; os PBs não alcançados ficam NOT_EXECUTABLE. Os controles separados têm relatórios próprios e combined.json agrega os resultados. F5: mapeamento Eruda mantido até confirmar o nome real distribuído pelo pacote npm; não presumir existência de eruda.min.js. F6: requisitos complementares no arquivo CD-08-11.md.

### PB07 — revisão do controle negativo

O adaptador App recebe uma configuração local com namespace incorreto somente no contexto negativo. O guard valida a configuração antes de chamar o SDK. O preflight aciona a criação real de sala e exige erro específico, ausência de código, zero apps/instâncias Auth/Database e zero requisições HTTP aos emuladores nesse contexto. PB09/PB11 são os controles positivos posteriores. Trata-se de rejeição pela infraestrutura, não de uma alegação de rejeição pelo servidor Firebase. A execução Chromium continua necessária.

### PB06 — indisponibilidade real do Database
O adaptador de importação verifica a porta local 9000 por TCP antes de entregar o módulo Database. Indisponibilidade gera erro explícito de infraestrutura, não uma resposta fabricada do SDK. PB06 observa primeiro o SDK sem essa guarda, com Auth real, conexão falsa e nenhuma sala confirmada; depois verifica a rejeição explícita pela guarda em contexto independente. Uma operação pendente no primeiro controle não equivale a erro explícito nativo. PB09/PB11 são controles positivos com o emulador disponível. A guarda não garante disponibilidade futura nem substitui a validação das regras.

### PB06-Fix2
Os controles natural e guardado são executados separadamente, mesmo se o primeiro falhar. O relatório mantém etapas, observações parciais e categorias de erro sanitizadas. O polling de inicialização usa importações absolutas e prazo explícito dentro de evaluate. Os critérios anteriores permanecem obrigatórios; não há aprovação automática. A causa exata da execução #3 não foi demonstrada.
