// Grupo D: compatibilidade e recuperação seletiva de dados legados sintéticos no Firebase Emulator.
// As operações administrativas simulam infraestrutura de migração, não ações autorizadas a jogadores.
// Os demais fluxos utilizam clientes autenticados sujeitos às regras do Emulator.
// O histórico da Fase 1 registra as limitações iniciais; as execuções posteriores estão documentadas em modules/README.md.

import assert from 'node:assert/strict';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { AUDIT_PROJECT_ID, AUDIT_DB_HOST, AUDIT_DB_PORT } from '../config.mjs';
import { start, publish, read, verify, call, pass } from './common.mjs';

let adminEnvPromise;
// Ambiente administrativo separado do coordenador, reutilizado apenas nos cenários locais do Grupo D.
function adminEnv() {
  if (!adminEnvPromise) {
    adminEnvPromise = initializeTestEnvironment({
      projectId: AUDIT_PROJECT_ID,
      database: { host: AUDIT_DB_HOST, port: AUDIT_DB_PORT }
    });
  }
  return adminEnvPromise;
}

export async function cleanupGroupD() {
  if (!adminEnvPromise) return;
  const pending = adminEnvPromise;
  adminEnvPromise = undefined;
  await (await pending).cleanup();
}

// Operações administrativas exclusivamente no Emulator local.
export async function adminOperation(roomCode, operation) {
  assert.equal(typeof roomCode, 'string');
  assert(/^[A-Za-z0-9]{6}$/.test(roomCode), 'Código de sala inválido');
  const env = await adminEnv();
  let result;
  await env.withSecurityRulesDisabled(async context => {
    result = await operation(context.database().ref(`rooms/${roomCode}`));
  });
  return result;
}
const adminRead = code => adminOperation(code, async ref => (await ref.once('value')).val());
const adminSeedPollution = code => adminOperation(code, ref => ref.child('timeControl').update({auditInvalidField:true}));
const adminCleanField = code => adminOperation(code, ref => ref.child('timeControl/auditInvalidField').remove());
const adminRemoveRoom = code => adminOperation(code, ref => ref.remove());
const adminRoomExists = async code => (await adminRead(code)) !== null;

async function seedAndReject(ctx, room, state) {
  const original = await adminRead(room.code);
  assert(original && !Object.hasOwn(original.timeControl, 'auditInvalidField'));
  await adminSeedPollution(room.code);
  const expected = structuredClone(original.timeControl);
  expected.auditInvalidField = true;
  assert.deepEqual((await adminRead(room.code)).timeControl, expected);
  const r = await publish(ctx, 'white', state);
  assert.equal(r.result, 'rejected', 'Publicação contaminada deveria ser rejeitada');
  const after = await adminRead(room.code);
  assert.deepEqual(after.match, original.match);
  assert.deepEqual(after.timeControl, expected);
  return original;
}

export const groupDScenarios = [
  {
    id: 'D1', group: 'D', classification: 'legacy-rejected',
    label: 'ST-12A — sala com campo residual (semeado administrativamente, simulando dado de antes da Fase 1), sem limpeza: lance legítimo é rejeitado',
    async run(ctx) {
      const { s, room } = await start(ctx);
      await seedAndReject(ctx, room, s[1]);
      return pass('Lance legítimo rejeitado com sala contaminada (timeControl), sem limpeza prévia — confirma que o padrão de publicação via spread carrega a poluição e a bloqueia sob as regras corrigidas.');
    }
  },
  {
    id: 'D2', group: 'D', classification: 'legacy-remediated',
    label: 'ST-12B — mesma sala após limpeza administrativa controlada do campo residual: lance legítimo volta a ser aceito',
    async run(ctx) {
      const { s, room } = await start(ctx);
      const original = await seedAndReject(ctx, room, s[1]);
      const beforeClean = await adminRead(room.code);
      await adminCleanField(room.code);
      const expected = structuredClone(beforeClean);
      delete expected.timeControl.auditInvalidField;
      const cleaned = await adminRead(room.code);
      assert.deepEqual(cleaned, expected, 'Limpeza deve remover exclusivamente o campo residual');
      assert.deepEqual(cleaned.timeControl, original.timeControl);
      const r = await publish(ctx, 'white', s[1]);
      assert.equal(r.result, 'committed', 'ST-12B: lance legítimo deveria ser aceito após a limpeza administrativa do campo residual');
      verify(room, await read(ctx), s[1], 'white');
      return pass('Lance legítimo aceito após limpeza administrativa controlada — demonstra o caminho de remediação sem regras tolerantes/permanentes.');
    }
  },
  {
    id: 'D3', group: 'D', classification: 'legacy-unaffected',
    label: 'ST-12C — sala preexistente já limpa (sem semeadura administrativa): publicação legítima segue aceita normalmente',
    async run(ctx) {
      const { s, room } = await start(ctx);
      const r = await publish(ctx, 'white', s[1]);
      assert.equal(r.result, 'committed', 'ST-12C: sala legítima preexistente não deveria ser afetada pelo fechamento de schema');
      verify(room, await read(ctx), s[1], 'white');
      return pass('Sala legítima preexistente (sem campos fora do schema) publica normalmente sob as regras corrigidas.');
    }
  },
  {
    id: 'D4', group: 'D', classification: 'legacy-admin-only',
    label: 'ST-12D — remoção de sala descartável: cliente autenticado comum é rejeitado; só a sessão administrativa consegue remover',
    async run(ctx) {
      const { room } = await start(ctx);
      assert(await adminRoomExists(room.code), 'ST-12D: sala deve existir antes da tentativa');
      const clientAttempt = await call(ctx, 'white', { type: 'raw-write', path: '', value: null, mode: 'set' });
      assert(clientAttempt.denied, `ST-12D: cliente comum NÃO deveria conseguir remover uma sala com status '${room.status}' (apenas 'waiting' é permitido pela regra); obtido: ${JSON.stringify(clientAttempt)}`);
      assert(await adminRoomExists(room.code), 'ST-12D: pré-condição falhou — sala deveria continuar existindo após a tentativa rejeitada do cliente');
      await adminRemoveRoom(room.code);
      assert.equal(await adminRoomExists(room.code), false, 'ST-12D: sala deveria ter sido removida pela sessão administrativa (bypass de regras)');
      return pass('Cliente comum rejeitado ao tentar remover sala com partida em andamento; remoção só foi possível pela sessão administrativa (bypass de regras), nunca por um jogador.');
    }
  }
];
