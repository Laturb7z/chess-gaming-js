// Modos explícitos; a identidade dos arquivos é verificada pelo coordenador.
export function auditRulesMode(env = process.env) {
  if (env.AUDIT_PHASE2A_BASELINE !== undefined) {
    if (env.AUDIT_PHASE2A_BASELINE !== '1' || !env.AUDIT_RULES_FILE || env.AUDIT_PHASE1_BASELINE !== undefined) throw new Error('Modo Fase 2A inválido');
    return 'phase2a';
  }
  if (env.AUDIT_PHASE1_BASELINE !== undefined) {
    if (env.AUDIT_PHASE2A_BASELINE !== undefined) {
    if (env.AUDIT_PHASE2A_BASELINE !== '1' || !env.AUDIT_RULES_FILE || env.AUDIT_PHASE1_BASELINE !== undefined) throw new Error('Modo Fase 2A inválido');
    return 'phase2a';
  }
  if (env.AUDIT_PHASE1_BASELINE !== '1' || !env.AUDIT_RULES_FILE) throw new Error('Modo Fase 1 inválido');
    return 'phase1';
  }
  return env.AUDIT_RULES_FILE ? 'original' : 'corrected';
}
