// DESENHADO, NÃO EXECUTADO NESTA ENTREGA.
//
// Este script não foi rodado neste ambiente: o sandbox usado na implementação
// da Fase 1 não tem acesso à rede do registro npm (firebase-admin não pôde
// ser instalado: ENOTFOUND registry.npmjs.org) nem às credenciais do projeto
// Firebase de produção. Ele é entregue como desenho para o usuário executar
// com suas próprias credenciais (Admin SDK), antes de implantar as regras
// corrigidas em produção, conforme a decisão de "limpeza controlada dos
// dados preexistentes" (em vez de regras tolerantes/legadas).
//
// O que ele faz (pretendido):
//   1. Varre rooms/ usando o Admin SDK (que ignora as Security Rules —
//      por isso consegue inspecionar e, se necessário, apagar uma sala em
//      qualquer status, inclusive 'ready'/'interrupted' com match já jogado,
//      o que o cliente autenticado comum NÃO consegue: confirmamos via o
//      interpretador de regras que a exclusão por regra de cliente só é
//      permitida com status == 'waiting' — ver FASE1-SCHEMA-CLOSURE.md,
//      achado ST-12D).
//   2. Para cada sala, verifica se timeControl ou match contêm campos fora
//      do schema fechado nesta Fase 1 (mesma lista usada em
//      modules/tests/schema-closure.mjs).
//   3. Classifica cada sala incompatível em duas categorias, decididas
//      manualmente pelo operador antes de cada execução real (--apply):
//        a) sala de auditoria/teste descartável (ex.: D5LUU3, se confirmado
//           pelo usuário que é uma sala de teste e não uma partida real) ->
//           candidata a remoção total;
//        b) sala com histórico de jogo real -> candidata a limpeza seletiva
//           (remover apenas os campos desconhecidos, preservando todo o
//           resto do estado).
//   4. Por padrão roda em modo leitura (--dry-run): lista o que faria, sem
//      alterar nada. Só modifica o banco com --apply, e nunca remove uma
//      sala sem --delete-disposable explícito.
//
// Uso pretendido (não validado neste ambiente):
//   GOOGLE_APPLICATION_CREDENTIALS=/caminho/para/service-account.json \
//     node modules/scripts/legacy-room-cleanup.mjs --dry-run
//   GOOGLE_APPLICATION_CREDENTIALS=/caminho/para/service-account.json \
//     node modules/scripts/legacy-room-cleanup.mjs --apply
//   GOOGLE_APPLICATION_CREDENTIALS=/caminho/para/service-account.json \
//     node modules/scripts/legacy-room-cleanup.mjs --apply --delete-disposable=D5LUU3
//
// Antes de rodar com --apply, fazer backup do nó rooms/ (ex.: via
// `firebase database:get /rooms -o backup-rooms-$(date +%Y%m%d).json`), e
// rodar fora de qualquer janela em que partidas reais estejam em andamento,
// para evitar concorrência entre a limpeza e a implantação das novas regras.

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';

// Mesma lista de campos legítimos usada no fechamento de schema da Fase 1
// (database.rules.json: timeControl e match, nível superior).
const TIMECONTROL_FIELDS = new Set(['initialTime', 'incrementTime']);
const MATCH_FIELDS = new Set([
  'round', 'ply', 'turn', 'state', 'timeline', 'updatedAt', 'turnStartedAt',
  'budgetWhite', 'budgetBlack'
]);

function extraKeys(obj, allowed) {
  if (obj == null || typeof obj !== 'object') return [];
  return Object.keys(obj).filter(k => !allowed.has(k));
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const disposableArg = args.find(a => a.startsWith('--delete-disposable='));
  const disposableIds = disposableArg
    ? new Set(disposableArg.split('=')[1].split(',').filter(Boolean))
    : new Set();

  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!databaseURL) {
    console.error('Defina FIREBASE_DATABASE_URL antes de rodar este script.');
    process.exit(1);
  }

  initializeApp({
    credential: process.env.GOOGLE_APPLICATION_CREDENTIALS
      ? applicationDefault()
      : cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '{}')),
    databaseURL
  });

  const db = getDatabase();
  const snap = await db.ref('rooms').get();
  if (!snap.exists()) {
    console.log('Nenhuma sala encontrada em rooms/.');
    return;
  }

  const rooms = snap.val();
  const report = [];

  for (const [roomId, room] of Object.entries(rooms)) {
    const tcExtra = extraKeys(room.timeControl, TIMECONTROL_FIELDS);
    const matchExtra = extraKeys(room.match, MATCH_FIELDS);
    if (tcExtra.length === 0 && matchExtra.length === 0) continue;

    report.push({ roomId, status: room.status, tcExtra, matchExtra });

    if (!apply) continue;

    if (disposableIds.has(roomId)) {
      console.log(`[APPLY] Removendo sala descartável confirmada: ${roomId}`);
      await db.ref(`rooms/${roomId}`).remove();
      continue;
    }

    const updates = {};
    for (const k of tcExtra) updates[`rooms/${roomId}/timeControl/${k}`] = null;
    for (const k of matchExtra) updates[`rooms/${roomId}/match/${k}`] = null;
    console.log(`[APPLY] Limpeza seletiva em ${roomId}:`, updates);
    await db.ref().update(updates);
  }

  console.log('\n=== Relatório de salas com campos fora do schema fechado ===');
  for (const r of report) {
    console.log(
      `${r.roomId} (status=${r.status}) timeControl extra=[${r.tcExtra.join(', ')}] ` +
      `match extra=[${r.matchExtra.join(', ')}]`
    );
  }
  if (report.length === 0) console.log('Nenhuma sala incompatível encontrada.');
  console.log(
    apply
      ? '\nModo --apply: alterações acima foram aplicadas.'
      : '\nModo leitura (--dry-run por padrão): nenhuma alteração foi feita. Use --apply para executar.'
  );
}

main().catch(err => { console.error(err); process.exit(1); });
