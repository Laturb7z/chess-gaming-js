# Rev17-Audit-Fix4

Escopo: investigação da execução Fix3, sem mudanças em produção ou regras.

- P11: carrega explicitamente as regras originais no Emulator local, usando o mesmo initializeTestEnvironment da integração anterior. Confere igualdade e SHA-256 antes de carregar. Em sala descartável, cliente autenticado tenta gravar status inválido; exige permission_denied e estado preservado. Falha bloqueia toda a bateria. Isso é controle negativo, não prova isolada de todas as regras nem de regras implantadas em produção.
- A3.1: espera 7 segundos antes da injeção para reduzir o efeito do clamp de elapsed; imprime âncoras, orçamentos, offsets e eventos de publicação inclusive em caso de commit inesperado. A espera não prova a causa da Fix3.
- A3.2: registra evidências temporais antes da asserção, preserva falha em commit após expiração estimada e exige timeout legítimo. A3.2b repete após e4 confirmado, com pretas no turno. O timeout aceito confirma expiração no instante do timeout, não necessariamente no instante anterior da publicação. Não se confunde estimativa local com now do servidor.
- B e demais cenários preservados. Não há alteração de margens.

Atualização: extrair o ZIP completo em diretório temporário e copiar audit-emulator/harness/. sobre ~/chess-rev17/audit-emulator/harness/. Verificar fingerprint e hashes; executar npm --prefix audit-emulator run audit:rev17 com pipefail e tee. Guardar também audit-emulator/database-debug.log se P11 ou cenários temporais falharem.

Validação nesta sessão: sintaxe, fingerprint, hashes e diff do ZIP. SDK/Emulator não executados; hipótese de namespace/regras não comprovada operacionalmente.
