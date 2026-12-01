# Testes do Chess Gaming JS

Node.js 22 recomendado para efetuar os testes.

Na raiz do projeto:

- `npm test`: suíte local completa (inclui perft e validação extensiva, que podem demorar).
- `npm run test:quick`: sintaxe, importações, regressões funcionais selecionadas e segurança local.
- `npm run test:modules`: descoberta recursiva de todos os os arquivos JS em src e assets, verifica sintaxe e importa os módulos próprios com substitutos mínimos de DOM/Howler. O entrypoint apenas registra DOMContentLoaded, Stockfish de terceiros recebe somente verificação de sintaxe.
- `npm run test:security`: gate de publicação, relógio autoritativo e simulador de regras.
- `npm run test:extended`: perft e validação extensiva de sucessores.
- `npm --prefix audit-emulator install` e `npm run test:emulator`: auditoria real no Emulator (requer Java e dependências próprias; consulte audit-emulator/README.md).

A suíte local não acessa o Firebase de produção nem requer npm install. Os testes de importação não equivalem a cobertura funcional de cada função. DOM real, áudio, Web Workers, IndexedDB, integração online e aparência visual ainda exigem testes no navegador, a simulação de regras não substitui o Emulator. O arquivo fen.mjs é auxiliar da suíte de validação.
