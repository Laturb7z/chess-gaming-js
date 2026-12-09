# ♟️ Chess Gaming JS — v1.1.1

Jogo de xadrez para navegadores móveis e desktop, desenvolvido com HTML, CSS e JavaScript.

## 🎮 Jogar

[Chess Gaming JS](https://laturb7z.github.io/chess-gaming-js/)

## Funcionalidades

- Xadrez clássico e Chess960, com seleção da posição inicial
- PvP local, PvP online via Firebase e jogador contra Engine Stockfish 19
- Relógio com incremento e controles de tempo: 1+0, 1+1, 2+1, 3+2, 5+0, 5+5, 10+0, 10+5 e 15+10
- Pré-moves nos modos compatíveis
- Histórico de lances, replay, análise de variantes e exportação FEN e PGN
- Estatísticas, partidas arquivadas e retomada de partidas salvas
- Importação de FEN por texto e PGN por arquivo ou texto, com replay e análise, sem contabilizar as partidas importadas nas estatísticas de resultados. Os relógios das partidas importadas exibem `--:--`
- Análise de lances, precisão, barra de avaliação e sugestões da Engine
- Animações e feedback visual dos movimentos

## Segurança e estabilidade do PvP Online

A v1.1.1 — Stability Update mantém a validação independente de lances e o relógio autoritativo, acrescentando recuperação não destrutiva de rejeições, reconciliação de publicações incertas, compactação de estados e proteção contra callbacks obsoletos. O relógio permanece parado até o primeiro contato das brancas; após o início, a desconexão não pausa o tempo autoritativo.

As regras da Fase 2B do Firebase ampliam a validação estrutural de registros de partida, estados e históricos online, sem substituir a validação independente de lances no cliente.

A execução de referência #34 obteve 175/175 resultados consolidados (130 integrados e 45 de navegador). A revisão independente não encontrou divergências no escopo revisado, e a revalidação integrada no Termux obteve 42/42. Em 09/12/2026, os logs pós-implantação apresentados pelo operador registraram 9/9 escritas indevidas rejeitadas; o funcionamento em produção foi confirmado pelo operador.

A aprovação é limitada aos cenários exercitados. O residual R1, as limitações dos experimentos de reconexão, a ausência de verificação independente do hash remoto e a limpeza adiada dos dados legados estão documentados em [modules/README.md](modules/README.md) e no [CHANGELOG](CHANGELOG.md).

## Testes

Execute `npm run test:quick` para verificações rápidas ou `npm test` para a suíte local completa. Consulte [modules/README.md](modules/README.md) para os comandos e limites de cobertura.

## Organização do projeto

- `src/script/`: módulos da aplicação, separados por responsabilidade.
- `src/style/`: estilos da interface.
- `assets/`: peças, sons, aberturas e Stockfish.
- `modules/`: testes, auditorias e scripts auxiliares.
- `.github/workflows/`: auditoria automatizada.
- `database.rules.json`: regras de referência do Firebase, sincronizadas com a cópia do Emulator.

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

**- Developed By Laturb7z (Vitor Almeida)**
