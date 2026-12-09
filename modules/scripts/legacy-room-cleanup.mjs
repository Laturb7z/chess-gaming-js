// Utilitário histórico da Fase 1, sem autorização ou validação para uso em produção.
// A recuperação foi validada apenas em cenários sintéticos do Emulator, não neste script administrativo.
// O modo padrão é somente leitura; qualquer alteração depende de autorização, backup e revisão administrativa.
// A limpeza de dados reais foi adiada na v1.1.1; não execute este utilitário em produção.

import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getDatabase } from 'firebase-admin/database';

// Campos de timeControl e match definidos no fechamento estrutural da Fase 1.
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
