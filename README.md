# ♟️ Chess Gaming JS — v1.1.0

Jogo de xadrez para navegadores móveis e desktop, desenvolvido com HTML, CSS e JavaScript.

## 🎮 Jogar

[Chess Gaming JS](https://laturb7z.github.io/chess-gaming-js/)

## Funcionalidades

- Xadrez clássico e Chess960, com seleção da posição inicial.
- PvP local, PvP online via Firebase e jogador contra Engine Stockfish 19.
- Relógio com incremento e controles de tempo: 1+0, 1+1, 2+1, 3+2, 5+0, 5+5, 10+0, 10+5 e 15+10.
- Pré-moves nos modos compatíveis.
- Histórico de lances, replay, análise de variantes e exportação FEN e PGN.
- Estatísticas, partidas arquivadas e retomada de partidas salvas.
- Importação de FEN por texto e PGN por arquivo ou texto, com replay e análise, sem contabilizar as partidas importadas nas estatísticas de resultados. Os relógios das partidas importadas exibem `--:--`.
- Análise de lances, precisão, barra de avaliação e sugestões da Engine.
- Animações e feedback visual dos movimentos.

## Segurança do PvP Online

A v1.1.0 introduz melhorias na segurança, integridade e estabilidade das partidas online:

- Endurecimento das regras de segurança do Firebase Realtime Database.
- Validação independente dos movimentos recebidos.
- Validação de identidade, turno, rodada e transições de estado.
- Relógio autoritativo baseado no horário do servidor.
- Proteção dos orçamentos temporais.
- Tratamento de concorrência, desconexões, reconexões e timeout.
- Detecção e invalidação de partidas inconsistentes.
- Mitigação da aceitação indevida de estados e resultados forjados.

A arquitetura atual combina regras declarativas do Firebase com validação independente dos movimentos pelo cliente.

Embora essa abordagem mitigue o impacto da vulnerabilidade originalmente identificada, permanecem limitações estruturais relacionadas à ausência de validação autoritativa da lógica do xadrez no servidor.

Consulte o [CHANGELOG.md](CHANGELOG.md) para conhecer as alterações implementadas, os resultados da auditoria e as limitações conhecidas.

## Testes automatizados

O projeto inclui uma suíte de testes automatizados destinada à validação da lógica enxadrística, dos módulos, dos mecanismos de segurança e à identificação de regressões.

### Executar os testes

Verificações rápidas:

```bash
npm run test:quick
```

Suíte local completa:

```bash
npm test
```

Consulte [tests/README.md](tests/README.md) para os demais comandos, requisitos e limites de cobertura.

## Auditoria de segurança — Firebase Emulator

O diretório [audit-emulator/](audit-emulator/) contém a suíte de auditoria de segurança utilizada para verificar as regras do Firebase Realtime Database e os mecanismos de integridade das partidas PvP Online.

A auditoria é executada em um ambiente local e isolado, utilizando o Firebase Emulator, sem acessar o banco de dados de produção.

### Executar a auditoria

A partir da raiz do projeto:

```bash
npm --prefix audit-emulator install
npm run test:emulator
```

### Resultados da v1.1.0

- 54 testes práticos aprovados, conforme o relato do projeto.
- Zero falhas ou divergências detectadas na auditoria final do Firebase Emulator.
- Oito testes inconclusivos de fronteira temporal.
- Margem preventiva de 1500 ms preservada, com calibração sob diferentes condições de rede ainda não concluída.

Os resultados da auditoria não constituem prova de ausência de vulnerabilidades. Os casos inconclusivos e os riscos residuais permanecem documentados.

Consulte [audit-emulator/README.md](audit-emulator/README.md) para informações sobre a metodologia, os requisitos, os códigos de saída e as limitações da auditoria.

## Documentação

| Documento | Descrição |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | Histórico de alterações e limitações conhecidas. |
| [tests/README.md](tests/README.md) | Documentação dos testes automatizados. |
| [audit-emulator/README.md](audit-emulator/README.md) | Documentação da auditoria de segurança. |
| [database.rules.json](database.rules.json) | Regras de segurança do Firebase Realtime Database. |
| [Releases](https://github.com/Laturb7z/chess-gaming-js/releases) | Versões publicadas do projeto. |
| [Issues](https://github.com/Laturb7z/chess-gaming-js/issues) | Registro de problemas, melhorias e investigações. |

## Tecnologias e créditos

HTML5 · CSS3 · JavaScript · Firebase · Stockfish · Howler · Font Awesome

## Licença

O código de autoria do Chess Gaming JS é distribuído sob a licença MIT. Consulte o arquivo [LICENSE](LICENSE) para mais informações.

Os componentes e arquivos de terceiros não estão abrangidos pela licença MIT do projeto e permanecem sujeitos às suas respectivas licenças e direitos autorais.

## Licenças de terceiros

- [Stockfish.js 19.0.1](https://github.com/nmrugg/stockfish.js) — versão Lite Single-threaded (WebAssembly), distribuída sob licença GPLv3. Consulte a [release original](https://github.com/nmrugg/stockfish.js/releases/tag/v19.0.1), o [código-fonte](https://github.com/nmrugg/stockfish.js/tree/v19.0.1) e o [Stockfish original](https://github.com/official-stockfish/Stockfish). A cópia da GPLv3 está em `assets/stockfish/COPYING.txt`.
- Base de aberturas — licença CC0, disponível em `assets/openings/COPYING.txt`.
- [Howler.js 2.2.3](https://github.com/goldfire/howler.js) — licença MIT.
- [Font Awesome 6.7.2](https://fontawesome.com/license/free) — licenças CC BY 4.0, SIL OFL 1.1 e MIT, conforme o componente.
- Peças de xadrez (SVG) — conjunto de Colin M. L. Burnett (Cburnett), disponível no [Wikimedia Commons](https://commons.wikimedia.org/wiki/Template:SVG_chess_pieces), sob licença [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- Efeitos sonoros — provenientes do [Chess.com](https://www.chess.com/) e do aplicativo Xadrez, disponível na Google Play Store.

---

**Developed By Laturb7z (Vitor Almeida)**
