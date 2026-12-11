# Fixtures das regras Firebase

As fixtures guardam os conjuntos de regras da auditoria diferencial. O `harness/coordinator.mjs` verifica os hashes antes de cada execução.

## Regras originais

`database.rules.baseline.json`: regras anteriores à Fase 1, usadas como referência na auditoria diferencial.

**SHA-256**

```
269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68
```

## Fase 1

`database.rules.phase1.json`: restrição dos campos do controle de tempo e da partida. Comparação com `run-differential.sh phase1`.

**SHA-256**

```
55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1
```

## Fase 2A

`database.rules.phase2a.json`: restrição dos campos de estado, timeline e históricos. Comparação com `run-differential.sh phase2a`.

**SHA-256**

```
0dd3c597fccce06df4e4ca028ea0a1a2ead0425e020e43bc4877ab706a7948ed
```

## Fase 2B — regras atuais

Amplia a validação de tipos, campos e limites do estado e da timeline. As regras atuais estão em `database.rules.json` e `modules/audit-emulator/database.rules.json`, sem fixture separada.

**SHA-256 das duas cópias sincronizadas**

```
452cbd2f9a5f0a668a876996e1bea3995f8a135ab2071c1022fa80718448dede
```

O hash identifica os arquivos locais, não comprova a versão implantada em produção.

## Uso restrito

- Uso exclusivo no Firebase Emulator local e descartável, com `AUDIT_RULES_FILE` apontando explicitamente para a fixture, nunca em produção
- O harness recusa hosts externos ao loopback (`config.mjs: assertLocalHost`)
- As fixtures preservam diferenças estruturais corrigidas nas fases posteriores, necessárias à comparação diferencial
- Não substituem `database.rules.json` da raiz nem `modules/audit-emulator/database.rules.json`, que contêm as regras sincronizadas da Fase 2B
- Não são backups de jogadores, não devem receber dados reais e não autorizam migração ou limpeza em produção

## Auditoria integrada

O job `audit_preflight_integrated` do workflow `browser/audit test` compara os quatro conjuntos de regras. As evidências anteriores à confirmação REST estão em [integrated-audit-test.zip](../evidence/integrated-audit-test.zip).
