// Grupo C: valida o fechamento estrutural da Fase 1 em salas sintéticas no Emulator.
// C0 cobre criação; C1/C2/C4/C5 cobrem salas existentes; C3 verifica a continuidade legítima.
// RC-05: compara os conjuntos de regras históricos sob as mesmas condições locais.
// RC-06: distingue os cenários de criação dos cenários de atualização de sala.
// A compatibilidade de registros legados é tratada separadamente pelo Grupo D.

import assert from 'node:assert/strict';
import { auditRulesMode } from '../rules-mode.mjs';
import { start, publish, read, verify, call, pass } from './common.mjs';

// Somente o baseline original permite campos extras em timeControl/match.
// O baseline Fase 1 mantém o fechamento e exercita o Grupo C como o candidato.
const MODE = auditRulesMode();
const BASELINE = MODE === 'original';
const MODE_NOTE = `[modo de regras: ${MODE}]`;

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
