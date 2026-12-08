# Fase 1 — Fechamento estrutural de schema (timeControl / match)

Base: `Chess-Gaming-JS-v1.1.1-FixReview-Clean.zip` (BUILD_FINGERPRINT
`52c17426a5a1781d2b241d93357d2b2e53fe4968a75605d2bcd69f462318ae1c`, hash de
regras original `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`).

Esta entrega implementa exatamente o escopo autorizado: fechamento estrutural
de `timeControl` e `match` (nível superior), com `round` declarado
explicitamente em `match`, matriz de testes consolidada (ST-01 a ST-20,
exceto a subdivisão administrativa de ST-12D), e nenhuma alteração em
`additional.js` ou nos módulos de aplicação. `match/state`,
`match/timeline/$entry` e o residual R1 permanecem fora de escopo (Fase 2,
apenas desenho — não iniciado nesta entrega).

## 0. Limitação de ambiente — divulgação obrigatória

**Não foi possível executar o Firebase Realtime Database Emulator real neste
ambiente.** Confirmado por tentativa direta:

- `npm install firebase-tools` e `npm install firebase@10.14.1` falharam com
  `ENOTFOUND registry.npmjs.org` — sem acesso de rede ao registro npm, apesar
  do domínio constar na lista de exceção (`no_proxy`) deste sandbox.
- Não há daemon Docker disponível (`/var/run/docker.sock` inexistente), o que
  descarta também essa via de execução do emulador.

Por isso, os resultados ST-01 a ST-20 abaixo foram obtidos executando
literalmente o texto das expressões `.validate`/`.write` do
`database.rules.json` real, via `new Function(...)`, contra fixtures
sintéticas que reproduzem o formato real de `rooms/$roomId` — a mesma técnica
já estabelecida e usada pelo próprio projeto em
`modules/tests/timeout-rules.mjs`, `retry-margin.mjs` e
`premove-publication-regression.mjs` (e por `npm run test:security`, que
também roda via `node` puro, sem `firebase emulators:exec`). É uma execução
real da regra, não uma inferência a partir da leitura do texto — mas
**não é o Firebase Emulator real**, que roda o motor de regras do próprio
Firebase contra um servidor local via protocolo de rede.

Recomendação: antes de qualquer implantação em produção, reexecutar esta
mesma matriz (ou equivalente) contra o Emulator real, em um ambiente com
acesso de rede/Docker — por exemplo, a esteira de CI do próprio projeto,
caso já tenha essa dependência disponível.

## 1. Alterações aplicadas

### `database.rules.json` (raiz e `modules/audit-emulator/`, sincronizados)

Diff mínimo em relação à base (idêntico nas duas cópias):

```diff
            "incrementTime": { ".validate": "newData.isNumber() && newData.val() >= 0" }
+         },
+         "$other": {
+           ".validate": "false"
          },
...
            ".validate": "newData.hasChildren(['round','ply','turn','state','timeline','updatedAt']) && ..."
+         },
+         "round": {
+           ".validate": "true"
          },
            "ply": { ... },
...
            "budgetBlack": { ... }
+         },
+         "$other": {
+           ".validate": "false"
          }
```

- `timeControl.$other` e `match.$other` rejeitam qualquer campo fora dos já
  existentes — o mesmo padrão já usado em `rooms/$roomId` (raiz),
  `players/$side`, `drawOffer`, `rematchOffer`, `outcome` e `reconnect`.
- `match.round` ganhou nó próprio (`.validate: true`) porque antes era
  validado apenas pela checagem cruzada do pai
  (`newData.child('round').val() == newData.parent().child('round').val()`,
  preservada sem alteração); sem esse nó, `round` cairia em `$other` e seria
  rejeitado — isso foi verificado antes de aplicar o patch, não presumido.
- `$other` **não** foi adicionado a `presence/$sessionId` nem a
  `disconnectedAt/$sessionId`: são mapas dinâmicos de valor escalar
  (boolean/number), sem subcampos a vazar — `$other` não se aplica à mesma
  forma que em nós de forma fixa.

Nova soma SHA-256 de `database.rules.json`:
`55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1`.

Confirmado por `diff` que as duas cópias do arquivo permanecem byte-a-byte
idênticas entre si após a edição, e que ambas são JSON válido.

### `modules/audit-emulator/browser/safety.mjs`

```diff
- export const rulesHash = '269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68';
+ export const rulesHash = '55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1';
```

### `modules/audit-emulator/harness/coordinator.mjs`

```diff
- assert.equal(hash, '269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68');
+ assert.equal(hash, '55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1');
```

Esses dois ajustes **não foram solicitados explicitamente** — foram
encontrados proativamente via `grep -rln` por todo o pacote pelo hash antigo,
antes de fechar a entrega, exatamente para não presumir ausência de
regressão: sem eles, toda a infraestrutura de auditoria do navegador e o
harness Node (Grupos A/B) quebrariam silenciosamente contra as novas regras.
Confirmado por nova busca: zero ocorrências restantes do hash antigo em todo
o pacote; as únicas duas ocorrências do hash novo são essas.

### `BUILD_FINGERPRINT` — confirmado inalterado

`modules/scripts/build-fingerprint.mjs verify` (executado nesta sessão):

```
OK — pacote íntegro. BUILD_FINGERPRINT: 52c17426a5a1781d2b241d93357d2b2e53fe4968a75605d2bcd69f462318ae1c
```

Idêntico ao valor da base. Esperado: o fingerprint cobre apenas os 5 módulos
críticos (`chess-game.js`, `drawRules.js`, `onlineLobby.js`,
`onlinePublication.js`, `onlineTimeline.js`); `database.rules.json` é
deliberadamente excluído desse manifesto e tratado como identidade separada
(o próprio script imprime o hash das regras rotulado "nunca prova do que
está implantado"). Nenhum desses 5 arquivos foi tocado nesta Fase 1.

## 2. Regressão nos testes locais pré-existentes (execução real, não inferida)

Todos reexecutados após o patch, com os resultados abaixo — **zero
regressões**:

| Teste | Resultado |
|---|---|
| `modules/tests/timeout-rules.mjs` | exit 0 — "TODOS OS CENÁRIOS SAÍRAM COMO ESPERADO" |
| `modules/tests/retry-margin.mjs` | exit 0 — 42.006 comparações algébricas preservadas |
| `modules/tests/premove-publication-regression.mjs` | exit 0 — 821 cenários, 0 divergências |
| `modules/tests/modules.mjs` | exit 0 — 43 módulos próprios, 1 script de terceiros, 0 falhas |
| `modules/tests/publication-gate.mjs` | exit 0 — 16 checagens |
| `modules/tests/authoritative-clock.mjs` | exit 0 |
| `modules/tests/online-reconciliation.mjs` | exit 0 — 43 checagens |
| `modules/tests/online-timeline.mjs` | exit 0 |
| `modules/tests/position-key.mjs` | exit 0 |
| `modules/tests/initial-clock-rebase.mjs` | exit 0 |
| `node --test modules/tests/regression.mjs` | 9/9 |
| `node --test modules/tests/online-blocked-export-clock.mjs` | 2/2 |

(Suíte de testes de navegador — Playwright/Chromium — não executada por não
fazer parte do escopo desta correção, que é puramente de regras; nenhum
módulo de front-end foi alterado.)

## 3. Matriz ST-01 a ST-20 (nova — `modules/tests/schema-closure.mjs`)

Técnica: igual à de `timeout-rules.mjs` (classe `S` simulando a API de
snapshot do Firebase, `run()` executando a expressão real via
`new Function`, `walk()` percorrendo recursivamente cada nó alterado). Cada
cenário parte de um estado legítimo coerente com o relógio autoritativo
(mesmo cálculo de margem de `timeout-rules.mjs`), não de um fixture
arbitrário — para que uma rejeição nunca possa ser atribuída, por engano, a
uma regra pré-existente diferente da que está sendo testada.

Resultado desta sessão (`node modules/tests/schema-closure.mjs`): **22/22
cenários saíram como esperado, exit 0** — ST-12D é o único cenário da lista
original que fica fora (ver §4).

| ID | Tipo | Cenário | Esperado | Obtido |
|---|---|---|---|---|
| ST-01 | Negativo | Campo desconhecido em `timeControl` na criação da sala | Rejeitado | Rejeitado |
| ST-02 | Negativo | Campo desconhecido em `timeControl` via spread num lance (reprodução de D5LUU3) | Rejeitado | Rejeitado |
| ST-03 | Positivo | Criação de sala clássica, sem campo extra | Aceito | Aceito |
| ST-04 | Positivo | Criação de sala Chess960, sem campo extra | Aceito | Aceito |
| ST-05 | Negativo | Campo desconhecido em `match` durante um lance | Rejeitado | Rejeitado |
| ST-06 | Positivo | `match.round` continua aceito após o fechamento | Aceito | Aceito |
| ST-07 | Positivo | Lance legítimo normal (linha de base) | Aceito | Aceito |
| ST-08 | Positivo | Lance originado por premove (mesmo payload) | Aceito | Aceito |
| ST-09 | Positivo | start-clock (ativação do relógio) | Aceito | Aceito |
| ST-10 | Positivo | rematch-accept (`match: null`, round+1) | Aceito | Aceito |
| ST-11 | Positivo | Timeout não toca em `match` | Aceito | Aceito |
| ST-12A | Negativo | Sala legada com campo residual, sem limpeza prévia | Rejeitado | Rejeitado |
| ST-12B | Positivo | Mesma sala após limpeza controlada | Aceito | Aceito |
| ST-12C | Positivo | Sala preexistente já limpa | Aceito | Aceito |
| ST-12D | — | Remoção administrativa | Não simulável aqui — ver §4 |
| ST-13 | Positivo | Publicação legítima em Chess960 | Aceito | Aceito |
| ST-14 | Positivo | Publicação legítima após reconexão | Aceito | Aceito |
| ST-15 | Positivo | Desistência legítima | Aceito | Aceito |
| ST-16 | Positivo | Aceitação legítima de empate | Aceito | Aceito |
| ST-17 | Positivo | Recusa legítima de empate | Aceito | Aceito |
| ST-18 | Negativo | `match.round` incompatível (proteção pré-existente) | Rejeitado | Rejeitado |
| ST-19 | Negativo | Publicação sem `match/state` | Rejeitado | Rejeitado |
| ST-20 | Positivo | Primeiro lance após revanche | Aceito | Aceito |

### Diferença comportamental real (regras originais × corrigidas)

Conforme solicitado, a mesma matriz foi executada também contra o
`database.rules.json` original (extraído de
`Chess-Gaming-JS-v1.1.1-FixReview-Clean.zip`, hash confirmado
`269b326c...`), sem nenhuma outra alteração no script. Resultado:

| ID | Regras originais | Regras corrigidas (Fase 1) |
|---|---|---|
| ST-01 | **Aceito** (vulnerável) | Rejeitado |
| ST-02 | **Aceito** (vulnerável — reproduz D5LUU3) | Rejeitado |
| ST-05 | **Aceito** (vulnerável) | Rejeitado |
| ST-12A | **Aceito** (vulnerável) | Rejeitado |
| ST-18, ST-19 | Rejeitado (inalterado) | Rejeitado (inalterado) |
| Todos os demais (positivos) | Aceito (inalterado) | Aceito (inalterado) |

Isto demonstra, por execução e não por leitura da regra, exatamente o efeito
do patch: os quatro cenários estruturais de ataque passam a ser rejeitados;
nenhum dos 16 fluxos legítimos muda de comportamento; as duas proteções
pré-existentes (ST-18 round, ST-19 campo obrigatório) continuam intactas nos
dois conjuntos de regras — confirmando que o fechamento de schema não as
afeta nem depende delas.

## 4. ST-12D — remoção administrativa de sala descartável

Investigado antes de presumir que é viável: a cláusula de exclusão da
própria regra raiz (`.write`) só permite a um cliente autenticado apagar uma
sala enquanto `status == 'waiting'`:

```
(data.exists() && !newData.exists() && data.child('status').val() == 'waiting' && ...)
```

Confirmado via execução direta do interpretador contra duas fixtures:

- Sala com `status: 'ready'` e `match` já populado (lances já publicados,
  perfil equivalente ao de D5LUU3): tentativa de exclusão pelo criador →
  **`false` (rejeitada)**.
- Sala com `status: 'waiting'` (sem oponente, sem `match`): mesma tentativa →
  **`true` (aceita)**.

Ou seja: **uma sala com histórico de jogo real não pode ser removida por uma
escrita de cliente comum, mesmo pelo criador** — isso só é possível via
Firebase Admin SDK (que ignora as Security Rules), exigindo credenciais de
serviço do projeto de produção, que não estão disponíveis neste ambiente e
não deveriam estar. Por isso ST-12D não foi, e não poderia ser, demonstrado
pelo interpretador local nem pelo Emulator sem essas credenciais.

Entregue em seu lugar: `modules/scripts/legacy-room-cleanup.mjs` — um
**desenho não executado** de script administrativo (Admin SDK) para o
usuário rodar com suas próprias credenciais, com modo leitura por padrão
(`--dry-run`), limpeza seletiva de campos desconhecidos por sala, e remoção
total somente de salas explicitamente confirmadas como descartáveis via
`--delete-disposable=<roomId>`. O cabeçalho do arquivo documenta
explicitamente que não foi executado nem validado contra um banco real.

**D5LUU3 especificamente**: nada neste ambiente permite confirmar se é uma
sala de auditoria descartável ou uma partida real — essa classificação cabe
ao usuário, que tem acesso ao projeto de produção. O script trata isso como
uma decisão manual e explícita (via `--delete-disposable`), nunca automática.

## 5. Fase 2 — não iniciada

Conforme autorizado apenas para levantamento/desenho: nenhuma implementação
foi feita em `match/state` ou `match/timeline/$entry`. O inventário completo
de campos de `match.state` (via `captureGameState()`) já foi levantado em
etapa anterior desta revisão e permanece válido para o desenho futuro; não
repetido aqui para não exceder o escopo autorizado nesta entrega.

## 6. Classificação das evidências (conforme solicitado)

- **Provado por execução real** (suíte local pré-existente, §2): sim, 12
  arquivos/suítes, zero regressões.
- **Provado por execução do interpretador de regras** (não é o Emulator
  real, mas executa o texto literal da regra — §0 e §3): ST-01 a ST-20
  exceto ST-12D, incluindo a comparação regras-originais-vs-corrigidas.
- **Desenhado mas não executado** (§4): `legacy-room-cleanup.mjs`; ST-12D em
  si (requer Admin SDK + credenciais de produção, fora deste ambiente).
- **Fora de escopo nesta entrega** (§5): Fase 2 (`match/state`,
  `match/timeline/$entry`); residual R1 (validação semântica de
  legalidade do tabuleiro).

## 7. Status

Branches `main` e `audit/browser-rev17` não tocadas. Publicação da v1.1.1
continua suspensa. Nenhuma regra foi implantada em produção. Aguardando
revisão cruzada independente antes de qualquer implantação.

## Revisão cruzada — integração da matriz local

A matriz `schema-closure.mjs` foi incluída em `npm run test:security` e no workflow `browser-audit-test.yml`, em etapa explicitamente identificada como interpretador local. A execução real da matriz ST no Firebase Emulator continua pendente. ST-02 e ST-12A usam dados legados; ST-08 e ST-13 verificam o formato do payload, não a execução do premove ou das regras de Chess960. O script administrativo permanece não validado e não deve ser executado em produção antes da revisão operacional.

## 8. Grupo C — execução real contra o Firebase Emulator (preparado, não executado aqui)

Em resposta ao pedido de preparar a execução real dos cenários ST no
Emulator reaproveitando `modules/audit-emulator`: foi adicionado um novo
grupo de cenários ao harness Node existente (Grupos A/B), que já roda um
cliente real do app (`onlineLobby.js`, sem alterações) contra um Firebase
Realtime Database Emulator de verdade via `@firebase/rules-unit-testing` —
isto é diferente, e mais forte do que o interpretador local, pois é o
próprio motor de regras do Firebase quem decide, não uma reimplementação.

Esta seção já incorpora as correções pedidas na revisão cruzada do Grupo C
(RC-05 e RC-06); a versão anterior deste arquivo descrevia uma versão inicial
de C1/C2 que foi substituída pelo conteúdo abaixo.

### RC-06 — rotulagem corrigida

A entrega anterior rotulava C1 como "equivalente real de ST-01/ST-05". Isso
estava errado: C1 escreve num subcaminho de uma sala **já existente**
(`status: 'ready'`, criada normalmente pelo app), nunca durante a criação da
sala em si. ST-01 é especificamente sobre a criação. Os rótulos foram
corrigidos: C1/C2/C4/C5 são agora descritos como cobertura complementar de
**ST-02/ST-05** (escrita a uma sala existente), nunca de ST-01. Nenhum
cenário desta entrega testa o momento da criação da sala contra o Emulator
real — isso fica em aberto, registrado abaixo.

### RC-05 — forma da escrita e controle diferencial

Duas lacunas foram apontadas e endereçadas:

**(a) Forma da escrita.** A versão anterior de C1/C2 fazia apenas um `update`
isolado no subcaminho (`rooms/{code}/timeControl`). Foram adicionados
**C4** e **C5**, que fazem um `update` multi-caminho ancorado na **raiz da
sala** (`rooms/{code}`, com chaves como `'timeControl/auditInvalidField'`) —
a forma mais próxima de uma escrita real de cliente/`onlineLobby.js`, que
também exercita a condição `.write` em cascata da raiz da sala, e não apenas
o `.validate` do nó específico. C1/C2 continuam presentes, isolando o nó mais
estreitamente. `client-worker.mjs` foi ajustado para que `raw-write` com
caminho vazio aponte para a raiz da sala.

**(b) Controle diferencial.** `coordinator.mjs` ganhou a variável de ambiente
opcional `AUDIT_RULES_FILE`: quando definida, carrega as regras desse arquivo
em vez das corrigidas da Fase 1, e pula as duas invariantes que só fazem
sentido para as regras corrigidas (sincronismo entre as duas cópias e o hash
fixo `55f0a09f...`). `group-c.mjs` detecta essa mesma variável e **inverte a
expectativa** de C1/C2/C4/C5: sob regras indicadas por `AUDIT_RULES_FILE`
(por exemplo, as regras originais, pré-Fase-1), a escrita deve ser **aceita**
(reproduzindo a vulnerabilidade); sob as regras corrigidas (execução padrão,
sem a variável), deve ser **rejeitada**. Rodar o mesmo `coordinator.mjs`
duas vezes — uma vez com `AUDIT_RULES_FILE` apontando para as regras
originais, outra sem a variável (regras corrigidas) — produz o controle
diferencial pedido: mesma sala, mesmo cenário, mesmo Emulator, única
variável alterada sendo o arquivo de regras. Isso prova que é o fechamento
de schema desta Fase 1, e não outra regra preexistente, que causa a
rejeição — o mesmo princípio já usado no interpretador local (§3,
"Diferença comportamental real").

C3 (controle positivo) foi simplificado para não depender de C1/C2/C4/C5
terem sido aceitas ou rejeitadas — só exige que as quatro tentativas tenham
completado o protocolo, e então confirma que um lance legítimo real continua
funcionando. Isso o torna válido nos dois modos (regras originais ou
corrigidas), como a revisão cruzada observou ser necessário.

### O que foi adicionado (resumo técnico)

- `modules/audit-emulator/harness/client-worker.mjs`: `raw-write` generalizado
  (mecanismo já usado por P11/`rules-negative-probe`) para aceitar um
  subcaminho arbitrário da própria sala do cliente, **ou a raiz da sala**
  quando `path` é vazio; `mode: 'update'|'set'`; relata `denied`/`errorCode`
  sem mascarar erros que não sejam `permission_denied`.
- `modules/audit-emulator/harness/coordinator.mjs`: `groupCScenarios`
  concatenado aos Grupos A/B; leitura opcional de `AUDIT_RULES_FILE` para o
  controle diferencial, com validação do hash original e os logs explicados
  acima.
- `modules/audit-emulator/harness/scenarios/group-c.mjs` (novo): **C1**
  (update de subcaminho, timeControl), **C2** (idem, match), **C4** (update
  multi-caminho na raiz, timeControl), **C5** (idem, match), **C3** (controle
  positivo de continuidade). Os cinco são sensíveis a `AUDIT_RULES_FILE` como
  descrito.

Diff total desta etapa (sobre o pacote revisado pela equipe): 4 arquivos
alterados (`client-worker.mjs`, `coordinator.mjs`, este `.md` e
`scenarios/group-c.mjs`). Nenhum outro arquivo
do harness, do app ou das regras foi tocado.

### O que NÃO foi incluído, e por quê (RC-08 — dados legados)

Os equivalentes reais de **ST-12A/B/C/D** (sala com o campo desconhecido já
presente *antes* da tentativa de publicação, coexistindo com as regras já
corrigidas — reproduzindo uma sala gravada quando as regras antigas ainda
estavam em vigor, como D5LUU3) continuam fora desta entrega. Sob as regras
corrigidas, nem o `raw-write` do Grupo C consegue gravar esse campo (seria
rejeitado, como em C1/C2/C4/C5) — a única forma de semeá-lo é **ignorando**
as regras correntes, via `withSecurityRulesDisabled` de
`@firebase/rules-unit-testing`. Essa API não é usada em nenhum outro lugar
deste harness e não pôde ser exercitada nem verificada neste ambiente, por
não haver aqui um Emulator real para testar contra ele. Prefiro não incluir,
num harness de segurança, uma chamada a uma API que eu não consegui rodar
nem uma vez. Concordamos com a avaliação de que as regras não devem ser
implantadas em produção antes de resolver essa compatibilidade operacional.
Pendência concreta e delimitada: um método de `RulesTestContext`, aplicado a
um único `update()` dentro de um cenário no mesmo formato de C1/C2.

### Por que não foi executado nesta sessão

A mesma limitação já divulgada na §0 se aplica: `firebase-tools` e
`@firebase/rules-unit-testing` não puderam ser instalados aqui
(`ENOTFOUND registry.npmjs.org`, sem Docker disponível). O código do Grupo C
e as mudanças em `coordinator.mjs`/`client-worker.mjs` foram apenas
verificados sintaticamente (`node --check`) — não foram, e não puderam ser,
executados contra um Emulator de verdade neste ambiente, nos dois modos
(regras corrigidas e controle diferencial).

### Como executar de verdade

```
cd modules/audit-emulator
npm install            # firebase, @firebase/rules-unit-testing, firebase-tools

# Execução padrão (regras corrigidas da Fase 1) — espera REJEIÇÃO em C1/C2/C4/C5:
npm run audit:integrated

# Controle diferencial (RC-05) — regras ORIGINAIS, espera ACEITAÇÃO em C1/C2/C4/C5:
AUDIT_RULES_FILE=../../caminho/para/database.rules.original.json npm run audit:integrated
```

(`audit:integrated` equivale a `firebase emulators:exec --project
demo-chess-audit --only auth,database --config firebase.json 'node
harness/coordinator.mjs'`, propagando `AUDIT_RULES_FILE` do ambiente.) Isso
roda num ambiente com acesso de rede — o próprio `browser-audit-test.yml` já
faz algo equivalente para o Emulator via `npx firebase
setup:emulators:database`. O relatório final do coordinator passa a incluir
`[PASS]/[FAIL] C/C1`, `C/C2`, `C/C3`, `C/C4`, `C/C5`, com a classificação
(`real-write-rejected` ou `real-write-accepted-baseline`) junto aos Grupos A
e B já existentes. A comparação entre as duas execuções acima é o controle
diferencial pedido em RC-05.


### Revisão RC-09 a RC-12

O modo diferencial exige SHA-256 original `269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68`, extraído do FixReview Clean. O modo padrão mantém suas invariantes. C1/C2/C4/C5 e C3 verificam o resultado esperado e a igualdade profunda do nó lido antes/depois, incluindo exclusivamente o campo de teste no baseline. C3 executa as quatro operações sequencialmente e preserva a publicação e conferência do orçamento. A leitura usa o SDK existente, não uma leitura administrativa independente. Os updates são cobertura complementar, não equivalentes a transações de publicação. ST-01 e ST-12A/B/C/D permanecem pendentes no Emulator.

Verificação local: test:security exit 0, matriz 22/22, sintaxe dos dois MJS modificados e fingerprint aprovados. Nenhuma execução real do Emulator nesta revisão.

## 9. Execução diferencial automatizada (GitHub Actions) + Grupo D (RC-08)

Em resposta à autorização para (1) preparar a execução diferencial do Grupo C
no CI e (2) implementar a cobertura real de ST-12A/B/C/D.

### 9.1 Execução diferencial no GitHub Actions

Adicionado um novo job, `audit_integrated_differential`, ao workflow já
existente `.github/workflows/browser-audit-test.yml` (nenhum workflow novo
foi criado, conforme pedido de reaproveitar a infraestrutura atual). Reusa
exatamente o mesmo padrão de isolamento de rede do job `audit_preflight`
já existente (`sudo unshare --net` + `runuser`, confirmando que só a
interface loopback existe antes de rodar) — nenhuma lógica de isolamento
nova foi inventada.

O job roda `modules/audit-emulator/run-differential.sh` (novo) duas vezes,
cada vez disparando uma instância NOVA e descartável do Emulator via
`firebase emulators:exec` (nenhum dado sobrevive de uma chamada para a
outra, já que cada `emulators:exec` sobe e derruba sua própria instância):

1. `./run-differential.sh baseline` — define `AUDIT_RULES_FILE` para
   `fixtures/database.rules.baseline.json` (regras originais, hash
   `269b326c...`, verificado por `coordinator.mjs` antes de carregar
   qualquer regra — RC-09). Espera: C1/C2/C4/C5 **aceitos e persistidos**,
   C3 continuidade normal; Grupo D **não roda** neste modo (ver 9.2).
2. `./run-differential.sh corrected` — sem a variável, regras corrigidas da
   Fase 1 (hash `55f0a09f...`). Espera: C1/C2/C4/C5 **rejeitados com dados
   preservados**, C3 continuidade normal, Grupo D roda normalmente.

Cada etapa falha o job (`exit` não-zero) se qualquer cenário não sair como
esperado — o próprio `coordinator.mjs` já define `process.exitCode` em
função dos resultados (`fail`/`error` → 1; incompleto → 2), sem necessidade
de alterar essa lógica. Logs de cada modo vão para
`artifacts/differential-{baseline,corrected}.log` e são publicados como
artifact do GitHub Actions (`actions/upload-artifact`), junto com o código
de saída de cada etapa. A fixture de regras originais tem sua procedência e
hash verificados num passo dedicado antes de qualquer execução (ver
`modules/audit-emulator/fixtures/README.md`), e fica deliberadamente restrita
a `modules/audit-emulator/fixtures/` — nunca substitui
`database.rules.json` (nenhuma das duas cópias).

Arquivos novos: `modules/audit-emulator/fixtures/database.rules.baseline.json`
(cópia exata das regras originais, hash conferido), `fixtures/README.md`
(procedência e restrição de uso), `modules/audit-emulator/run-differential.sh`.
Arquivo alterado: `.github/workflows/browser-audit-test.yml` (um job novo
acrescentado ao final; nenhuma linha do job `audit_preflight` existente foi
tocada).

### 9.2 Grupo D — ST-12A/B/C/D (RC-08)

Novo `modules/audit-emulator/harness/scenarios/group-d.mjs`, com separação
explícita entre operações **administrativas** (prefixo `admin*`, usam
`withSecurityRulesDisabled` de `@firebase/rules-unit-testing` para ignorar as
regras — nunca disponíveis a um jogador real) e operações de **cliente
autenticado comum** (as mesmas funções `call`/`publish`/`read` já usadas nos
Grupos A/B/C):

- **D1 (ST-12A)**: cria uma sala real via o app; uma operação administrativa
  semeia `timeControl.auditInvalidField` (simulando uma sala gravada antes da
  Fase 1); o cliente então tenta um lance legítimo real via `publishState`
  (sem alteração) — espera `result: 'rejected'` (o próprio
  `onlinePublication.js`, já existente, reconhece `permission_denied` e
  retorna esse código sem lançar), e `match` inalterado.
- **D2 (ST-12B)**: mesma semeadura administrativa, seguida de uma segunda
  operação administrativa que remove só o campo residual (a "limpeza
  controlada"); o mesmo lance legítimo volta a ser aceito.
- **D3 (ST-12C)**: sala legítima preexistente, sem nenhuma semeadura — lance
  legítimo aceito normalmente (cobertura explícita, ainda que já implícita
  nos Grupos A/B).
- **D4 (ST-12D)**: confirma, pelo próprio cliente autenticado (reaproveitando
  `raw-write` do Grupo C com `mode:'set'`, `value:null`), que um jogador
  comum **não consegue** remover uma sala com partida em andamento — eco da
  descoberta já feita pelo interpretador local (§4: a regra só permite
  excluir com `status=='waiting'`); só então uma operação administrativa
  remove a sala, confirmando por leitura administrativa que ela deixou de
  existir.

Dependência nova em `common.mjs`: `setup()` agora também anota `room.code`
no objeto retornado (o valor já vinha de `create-room`, só não era exposto)
— único jeito do processo do coordinator (onde o Grupo D roda as operações
administrativas) saber em qual sala operar, já que o código da sala vive no
processo-cliente isolado. Não afeta nenhum cenário existente dos Grupos
A/B/C (eles só leem campos específicos do objeto `room`, nunca fazem
igualdade estrutural do objeto inteiro).

Grupo D é concatenado à lista de cenários do coordinator **apenas quando
`AUDIT_RULES_FILE` não está definido** — isto é, só roda contra as regras
corrigidas, nunca no modo baseline/diferencial, porque suas expectativas
(rejeição por poluição estrutural) não existem nas regras originais.

### 9.3 O que permanece pendente ou não verificado

- **ST-01** (campo desconhecido no momento da criação da sala) continua sem
  cobertura real no Emulator — nem no Grupo C (que opera sobre salas já
  criadas) nem no Grupo D. Registrado como pendência explícita, não como
  concluído.
- **Verificação de execução**: `withSecurityRulesDisabled`/`context.database()`
  (usados em todas as funções `admin*` do Grupo D) seguem a API pública
  documentada de `@firebase/rules-unit-testing@3.0.4` (já fixado em
  `package.json`), mas **não puderam ser exercitados nem uma vez** contra um
  Emulator real neste ambiente — mesma limitação de rede já divulgada (§0):
  `npm install` aqui falha com `ENOTFOUND registry.npmjs.org`, sem Docker
  disponível. Todo o código novo desta seção (Grupos C/D, `coordinator.mjs`,
  `run-differential.sh`, o workflow) foi apenas verificado sintaticamente
  (`node --check` nos `.mjs`, `bash -n` no `.sh`, `yaml.safe_load` no
  workflow) e por reexecução da suíte local (`test:security` exit 0,
  fingerprint e sincronismo das regras intactos). Nada neste pacote foi
  confirmado por uma resposta real do Emulator.
- Diferença clara mantida, como pedido: resultados do interpretador local
  (§3, 22/22, já executado de verdade) vs. código preparado para o Emulator
  real (Grupos C/D e a automação de CI, ainda sem nenhuma execução real).

### 9.4 Como obter as evidências reais

A forma pretendida é o próprio GitHub Actions (que tem rede e, portanto,
`firebase-tools`/`@firebase/rules-unit-testing` instaláveis), disparando o
workflow manualmente (`workflow_dispatch`) após este pacote ser mesclado
numa branch que o CI rode — por exemplo, atualizando a branch de auditoria
`audit/browser-rev17` como vocês mencionaram pretender fazer. Nenhuma branch
foi alterada por mim nesta entrega.

Caso prefiram rodar localmente antes disso, num ambiente com rede:

```
cd modules/audit-emulator
npm install
./run-differential.sh baseline     # espera C1/C2/C4/C5 aceitos
./run-differential.sh corrected    # espera C1/C2/C4/C5 rejeitados; roda também o Grupo D
```

### 10. FixReview — RC-13 a RC-18

- RC-13: `start()` preserva o código retornado por `setup()` apenas no objeto local; operações administrativas validam o código antes de acessar a sala.
- RC-14/15: operações administrativas usam a interface compat (`ref`, `child`, `once`, `update`, `remove`) e capturam explicitamente o resultado do callback, sem depender do retorno de `withSecurityRulesDisabled`.
- RC-16: `cleanupGroupD()` é chamado no `finally` do coordenador, inclusive em falha; erro de limpeza resulta em falha da auditoria.
- RC-17: proteção do lockfile preservada. Sem lockfile, a primeira execução do CI gera `resolved-package-lock.json` e termina intencionalmente com código 2. Revisar e incorporar o artifact em `modules/audit-emulator/package-lock.json` antes de executar novamente. Isso não constitui resultado de segurança.
- RC-18: D1 confirma a semeadura por leitura administrativa e preservação de match/timeControl após rejeição. D2 repete a rejeição na própria sala, remove somente o campo residual, compara a sala antes/depois da limpeza e repete o lance legítimo. D4 confirma existência antes e depois da tentativa do cliente e ausência após remoção administrativa.

Verificações locais: `node --check` nos três MJS modificados, `npm run test:security` (exit 0, matriz ST com 22 resultados esperados), `build-fingerprint.mjs verify` e SHA-256 das três cópias/fixture de regras. Nenhuma alteração nas regras, workflow ou módulos da aplicação.

Limitações: Grupo D e API compat ainda não exercitados no Emulator real; comparações e recuperação na mesma sala dependem dessa execução, inclusive sincronização do cliente e orçamento temporal. Lockfile não gerado nesta revisão. ST-01 e cobertura integral dos ST continuam pendentes. Nenhuma operação em produção.

## 11. Execuções reais do CI e revisão RC-20 a RC-22

Evidência histórica dos artifacts enviados em 08/12/2026 (preservar os ZIPs originais):

- #29: navegador 45/45 consolidados (quatro resultados pelo controle de sessão nova). RC-17 gerou o lockfile e RC-19 revelou execução indevida do modo corrigido sem instalação. Patch RC-19 incorporou o lockfile original e condicionou a etapa corrigida aos pré-requisitos.
- Execução seguinte (#30, numeração inferida): integrado baseline 15 PASS / 1 ERROR / 1 INCONCLUSIVE; corrigido 19 PASS / 1 ERROR / 1 INCONCLUSIVE; ambos exit 1. Grupos C 5/5 em cada modo e D 4/4 no corrigido, com respostas reais do Emulator, incluindo API compat e remediação na mesma sala. RC-08 funcionalmente demonstrado exclusivamente em fixtures sintéticas. Navegador 41 PASS / 4 FAIL, exit 1, sem violações de isolamento no relatório. Os quatro FAIL compartilham o mesmo TimeoutError em `opponent-advance` do controle half-open. Não se altera o resultado histórico.

Alterações deste patch (restritas a testes, CI e documentação):

- RC-20: `start()` exige `onlineAction('start-clock') === true`. Antes da ação, exige publicação inicial confirmada e observada pelos dois clientes; depois, exige a âncora positiva. `waitConfirmed` consulta SDK e último evento de recebimento, exige rodada, ply, turno, estado, âncora e igualdade entre os dois matches, com espera limitada de 5 s entre observações e sem repetir escritas. Falha/terminal/avanço indevido não é aceito. Não presume que A2 era apenas atraso.
- RC-21: espera convergência após publicações confirmadas em A1/A2/A3.1/A3.2b/A4, sem remover verificações de orçamento, offset, rejeição, reconciliação ou sequência. Coordenador registra stack das exceções, inclusive linha de origem. Causa específica de A3.1 ainda não demonstrada.
- RC-22: coleta erro, stack, estado da sala, históricos, eventos recentes, overlays e hit-test das casas antes da tentativa e em caso de falha. Se a retomada substitui o upstream e existe abandono legítimo de pretas confirmado (match intacto, término remoto, listener branco, UI correspondente, sem nova publicação ou invalidação), a janela de avanço deixa de existir; antes da tentativa, ou diante de timeout com overlay de abandono interceptando a casa, o novo experimento pode registrar INCONCLUSIVE com a evidência. Qualquer outro timeout de interação/violação continua FAIL; sem cliques forçados. O controle de sessão nova continua condicionado à ausência de FAIL no convencional. Não converte os quatro FAIL históricos em PASS e não afirma que abandono foi a causa do erro anterior.
- B3: substituído no integrado por um controle explicitamente distinto, `B3-pre-sdk`. O B3 histórico permanece inconclusivo quanto a uncertain em voo. O novo controle exige gate, desconexão anterior ao SDK, correlação com publicação, reconexão e preservação do match caso rejeitado; preserva as asserções de reconciliação quando uncertain. Não alega prova de perda de ACK. Essa prova continua obrigatória no cenário independente B3-browser e nos controles de reconciliação de navegador. Nenhuma alteração dos códigos de saída: falha continua exit 1; inconclusivo continua exit 2. Não existe tolerância nova para passar o CI.
- ST-01: novo C0-ST01 deriva fixture de criação legítima pelo lobby e executa criação transacional em duas chaves novas pelo cliente autenticado normal. Controle limpo deve persistir em ambos os modos; fixture com campo desconhecido em timeControl deve persistir somente no baseline. Rejeição corrigida exige ausência de dados. Limpa exclusivamente salas novas efetivamente criadas pelo teste. Sem bypass administrativo. Cenário preparado, não executado contra Emulator nesta revisão.
- Novos testes locais: common.test.mjs (3 testes), mais teste de perda da janela no late.test.mjs. Workflow existente executa também os testes de sincronização antes do integrado.

Validação nesta revisão: `npm run test:quick` exit 0 em extração limpa (inclui segurança, matriz ST 22/22 e navegador unitário 27/27); common.test.mjs 3/3. Fingerprint 52c17426a5a1781d2b241d93357d2b2e53fe4968a75605d2bcd69f462318ae1c; regras corrigidas 55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1 em ambas as cópias; baseline 269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68. Suíte estendida iniciada mas não concluída no limite do ambiente; não constitui aprovação. Sem dependências do Emulator instaladas aqui, nenhuma execução real do código novo; próxima execução no CI é necessária. ST-02/ST-05 continuam com as ressalvas de cobertura complementar, não equivalência integral de todas as formas de transação. Nenhuma alteração em regras, app, lockfiles, additional.js ou módulos críticos; nenhuma ação administrativa em produção, nenhuma alteração remota nesta rodada. Release ainda suspensa.
