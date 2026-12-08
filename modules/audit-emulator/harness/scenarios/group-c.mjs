// Grupo C — fechamento estrutural de schema (Fase 1) contra o Firebase
// Realtime Database Emulator REAL, reaproveitando a infraestrutura dos
// Grupos A/B: cliente Node real (onlineLobby.js sem alterações), sala real
// criada pelo app, e escritas diretas ("raw-write") equivalentes ao que um
// atacante faria por fora de publishState — generalização do mecanismo já
// usado por P11/'rules-negative-probe' (ver client-worker.mjs).
//
// Revisão cruzada incorporada nesta versão:
//
// RC-06 (rotulagem): C1/C2 escrevem num subcaminho de uma sala JÁ CRIADA
// (status 'ready'), não durante a criação da sala. NÃO são equivalentes a
// ST-01 (criação). São cobertura complementar de ST-02/ST-05 — escrita a uma
// sala existente. Rotulado explicitamente abaixo, sem equiparar a ST-01.
//
// RC-05 (forma da escrita / controle diferencial):
//   (a) Além da escrita direta ao subcaminho (`update` em
//       rooms/{code}/timeControl ou /match — C1/C2), foram adicionadas C4/C5,
//       que fazem um `update` multi-caminho ANCORADO NA RAIZ DA SALA
//       (rooms/{code}, com chave 'timeControl/auditInvalidField' ou
//       'match/auditInvalidField') — a forma mais fiel ao que um cliente real
//       (ou o próprio onlineLobby.js) faz, e que exercita também a condição
//       .write em cascata da raiz da sala, não só o .validate do nó
//       específico. C1/C2 continuam isolando o nó mais estreitamente.
//   (b) Controle diferencial: todo este arquivo é sensível à variável de
//       ambiente AUDIT_RULES_FILE (lida por coordinator.mjs). Quando ausente
//       (padrão), roda contra as regras CORRIGIDAS da Fase 1 e espera
//       REJEIÇÃO. Quando definida (ex.: apontando para as regras originais,
//       anteriores ao fechamento), roda a mesma escrita e espera ACEITAÇÃO —
//       provando, pela diferença real de comportamento no mesmo Emulator e
//       com os mesmos cenários, que é o fechamento de schema desta Fase 1 (e
//       não alguma outra regra preexistente) que causa a rejeição.
//
// Escopo coberto aqui (execução real, não apenas o interpretador local de
// modules/tests/schema-closure.mjs):
//   C1 — update no subcaminho timeControl de uma sala existente.
//   C2 — update no subcaminho match de uma sala existente.
//   C4 — update multi-caminho ancorado na raiz da sala, campo em timeControl.
//   C5 — update multi-caminho ancorado na raiz da sala, campo em match.
//   C3 — controle positivo: após C1/C2/C4/C5 serem tentados (aceitos ou
//        rejeitados, conforme o conjunto de regras em vigor), um lance
//        legítimo real continua funcionando normalmente.
//
// Deliberadamente NÃO incluído aqui (ver FASE1-SCHEMA-CLOSURE.md,
// "Pendências para execução real no Emulator"): os equivalentes de ST-12A/
// B/C/D (sala com poluição preexistente DE ANTES da correção, coexistindo
// com as regras já corrigidas). Isso exige semear o campo ignorando as
// regras atualmente carregadas (via `withSecurityRulesDisabled` de
// @firebase/rules-unit-testing) — API não usada em nenhum outro lugar deste
// harness e não exercitada neste ambiente (sem Emulator real disponível).
// Preferimos não incluir código de segurança não verificado a presumir que
// a chamada está correta. Continua pendente, registrado explicitamente.

import assert from 'node:assert/strict';
import { start, publish, read, verify, call, pass } from './common.mjs';

// Verdadeiro quando o coordinator foi instruído (via AUDIT_RULES_FILE) a
// carregar um conjunto de regras diferente do corrigido pela Fase 1 — usado
// para o controle diferencial pedido em RC-05. Nesse modo, o comportamento
// ESPERADO se inverte: a escrita estrutural deve ser ACEITA (reproduzindo a
// vulnerabilidade original), não rejeitada.
const BASELINE = Boolean(process.env.AUDIT_RULES_FILE);
const MODE_NOTE = BASELINE
  ? '[modo diferencial: regras indicadas por AUDIT_RULES_FILE, não as corrigidas da Fase 1]'
  : '[regras corrigidas da Fase 1]';

async function rawWrite(ctx, side, path, value, mode = 'update') {
  const probe = await call(ctx, side, { type: 'raw-write', path, value, mode });
  expectStructural(probe, 'escrita estrutural', path, value);
  return probe;
}

function expectStructural(probe, what, path, value) {
  const expected = structuredClone(probe.before);
  if (BASELINE) {
    for (const [key, val] of Object.entries(value)) {
      const parts = key.split('/');
      let target = expected;
      for (const part of parts.slice(0, -1)) target = target[part];
      assert(!Object.hasOwn(target, parts.at(-1)), 'Campo de teste já presente');
      target[parts.at(-1)] = val;
    }
  }
  assert.deepEqual(probe.after, expected, `Estado após escrita incompatível: ${path}`);

  if (BASELINE) {
    assert(!probe.denied, `${MODE_NOTE} Sob as regras indicadas em AUDIT_RULES_FILE, ${what} deveria ser ACEITA (reproduzindo a vulnerabilidade original); foi rejeitada — algo além do fechamento de schema está bloqueando, e isso invalida o controle diferencial. Detalhe: ${JSON.stringify(probe)}`);
    return pass(`${MODE_NOTE} ${what} foi ACEITA pelo servidor real, como esperado sob as regras anteriores ao fechamento — confirma que a rejeição sob as regras corrigidas é causada pelo fechamento de schema desta Fase 1, não por outra regra preexistente.`);
  }
  assert(probe.denied, `${MODE_NOTE} ${what} deveria ser REJEITADA pelo fechamento de schema; obtido: ${JSON.stringify(probe)}`);
  return pass(`${MODE_NOTE} Servidor real (Emulator) rejeitou ${what}. ${JSON.stringify({ errorCode: probe.errorCode })}`);
}

export const groupCScenarios = [
  {
    id:'C0-ST01',group:'C',classification:BASELINE?'real-create-accepted-baseline':'real-create-rejected',
    label:`ST-01 — criação transacional de sala nova com campo desconhecido em timeControl ${MODE_NOTE}`,
    async run(ctx){
      const created=await call(ctx,'white',{type:'create-room'});
      const {clean,polluted}=await call(ctx,'white',{type:'probe-create-schema',code:created.code});
      assert.equal(clean.denied,false);assert.equal(clean.committed,true);assert.deepEqual(clean.persisted,clean.expected);
      assert.equal(polluted.denied,!BASELINE);assert.equal(polluted.committed,BASELINE);
      assert.deepEqual(polluted.persisted,BASELINE?polluted.expected:null);
      return pass('Controle limpo criado; fixture contaminada '+(BASELINE?'criada e persistida':'rejeitada sem criar sala')+'.');
    }
  },
  {
    id: 'C1', group: 'C', classification: BASELINE ? 'real-write-accepted-baseline' : 'real-write-rejected',
    label: `Escrita direta (update de subcaminho) de campo desconhecido em timeControl de sala existente — cobertura complementar de ST-02, NÃO de ST-01 (criação) ${MODE_NOTE}`,
    async run(ctx) {
      await start(ctx);
      await rawWrite(ctx, 'white', 'timeControl', { auditInvalidField: true }, 'update');
      return pass(`${MODE_NOTE} Resultado e estado persistido conferidos.`);
    }
  },
  {
    id: 'C2', group: 'C', classification: BASELINE ? 'real-write-accepted-baseline' : 'real-write-rejected',
    label: `Escrita direta (update de subcaminho) de campo desconhecido em match de sala existente — cobertura complementar de ST-05, NÃO de ST-01 (criação) ${MODE_NOTE}`,
    async run(ctx) {
      await start(ctx);
      await rawWrite(ctx, 'white', 'match', { auditInvalidField: true }, 'update');
      return pass(`${MODE_NOTE} Resultado e estado persistido conferidos.`);
    }
  },
  {
    id: 'C4', group: 'C', classification: BASELINE ? 'real-write-accepted-baseline' : 'real-write-rejected',
    label: `Update multi-caminho ancorado na raiz da sala (rooms/{code}), campo desconhecido em timeControl — forma mais próxima de uma escrita real de cliente/onlineLobby.js, exercita o .write em cascata da raiz ${MODE_NOTE}`,
    async run(ctx) {
      await start(ctx);
      await rawWrite(ctx, 'white', '', { 'timeControl/auditInvalidField': true }, 'update');
      return pass(`${MODE_NOTE} Resultado e estado persistido conferidos.`);
    }
  },
  {
    id: 'C5', group: 'C', classification: BASELINE ? 'real-write-accepted-baseline' : 'real-write-rejected',
    label: `Update multi-caminho ancorado na raiz da sala (rooms/{code}), campo desconhecido em match — forma mais próxima de uma escrita real de cliente/onlineLobby.js, exercita o .write em cascata da raiz ${MODE_NOTE}`,
    async run(ctx) {
      await start(ctx);
      await rawWrite(ctx, 'white', '', { 'match/auditInvalidField': true }, 'update');
      return pass(`${MODE_NOTE} Resultado e estado persistido conferidos.`);
    }
  },
  {
    id: 'C3', group: 'C', classification: 'real-transaction',
    label: `Controle positivo: lance legítimo real continua aceito após as quatro tentativas estruturais de C1/C2/C4/C5 (aceitas ou rejeitadas, conforme as regras em vigor) ${MODE_NOTE}`,
    async run(ctx) {
      const { s, room } = await start(ctx);
      await rawWrite(ctx, 'white', 'timeControl', { auditInvalidField: true });
      await rawWrite(ctx, 'white', 'match', { auditInvalidField: true });
      await rawWrite(ctx, 'white', '', { 'timeControl/auditInvalidField2': true });
      await rawWrite(ctx, 'white', '', { 'match/auditInvalidField2': true });
      const r = await publish(ctx, 'white', s[1]);
      assert.equal(r.result, 'committed', 'Lance legítimo deveria continuar sendo aceito após as tentativas estruturais anteriores');
      verify(room, await read(ctx), s[1], 'white');
      return pass(`${MODE_NOTE} Lance legítimo real aceito e orçamento conferido mesmo após quatro tentativas estruturais na mesma sala.`);
    }
  }
];
