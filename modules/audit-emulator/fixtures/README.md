# `database.rules.baseline.json` — procedência e restrição de uso

**O que é**: uma cópia exata das regras do Firebase Realtime Database
**anteriores** ao fechamento estrutural de schema da Fase 1 (`timeControl` e
`match` sem `$other:{".validate":"false"}`).

**Procedência**: extraído de `database.rules.json` dentro de
`Chess-Gaming-JS-v1.1.1-FixReview-Clean.zip` (o pacote base usado para
implementar a Fase 1 — ver os relatórios históricos no arquivo de auditoria).

**SHA-256** (verificado antes de cada uso pelo próprio
`harness/coordinator.mjs`, que recusa prosseguir se não conferir):

```
269b326c34c43bb8e247be48bebe9692e2d11ef1d8740401f95eb6b06bd2da68
```

**Uso restrito — leia antes de usar `AUDIT_RULES_FILE`**:

- Este arquivo existe **somente** para o controle diferencial automatizado
  (RC-05): provar, rodando os mesmos cenários do Grupo C contra o mesmo
  Emulator, que é o fechamento de schema da Fase 1 — e não outra regra
  preexistente — que causa a rejeição estrutural.
- **Nunca** deve substituir `database.rules.json` (raiz) nem
  `modules/audit-emulator/database.rules.json` — essas são as regras
  da Fase 2B destinadas à versão v1.1.1 e sincronizadas entre si.
- Só é carregado pelo `harness/coordinator.mjs` quando a variável de
  ambiente `AUDIT_RULES_FILE` aponta explicitamente para ele, e apenas
  dentro do Emulator local, nunca contra o Firebase de produção — o
  harness já recusa qualquer host que não seja loopback
  (`config.mjs: assertLocalHost`).
- Deliberadamente contém a vulnerabilidade estrutural corrigida na Fase 1.
  Por isso fica isolado em `fixtures/`, com hash fixo e verificado, e não
  deve ser copiado, promovido ou referenciado fora deste fluxo de auditoria.

## Controle da Fase 2A

`database.rules.phase1.json` é a cópia byte a byte das regras da Fase 1 aprovadas na #31. SHA-256: `55f0a09f89ea840caa824f0861440539901d1f3639023df1e77f03234ec5efb1`. Uso exclusivo no Emulator descartável com `run-differential.sh phase1`, nunca em produção. Não substitui a fixture original.

`database.rules.phase2a.json` é a cópia byte a byte das regras aprovadas na #32. SHA-256: `0dd3c597fccce06df4e4ca028ea0a1a2ead0425e020e43bc4877ab706a7948ed`. Uso exclusivo no Emulator descartável (`run-differential.sh phase2a`), nunca em produção.

## Preservação das fixtures

As três fixtures históricas e seus hashes permanecem inalterados na organização final da v1.1.1. Não são backups dos dados de jogadores, não devem receber dados reais e não autorizam migração ou limpeza no Firebase de produção.
