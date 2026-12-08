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

As regras candidatas do Firebase incluem fechamento estrutural e validação de tipos dos registros de partida, do estado e do histórico online. A auditoria diferencial no Firebase Emulator e a auditoria de navegador obtiveram 175/175 resultados consolidados na execução #34 (130 integrados e 45 de navegador), considerando os conjuntos comparativos de regras. A suíte local estendida também foi concluída, conforme o registro dos testes no Termux.

Quatro aprovações excepcionais do navegador dependem de um experimento controlado; a recuperação em condições convencionais permanece inconclusiva nesses subexperimentos. A validação estrutural não substitui a validação autoritativa de lances no servidor (residual R1). Consulte o [changelog](CHANGELOG.md) e a [documentação dos testes e auditorias](modules/README.md).

**Status do candidato:** revisão final e implantação das novas regras ainda pendentes. Os resultados do Emulator não demonstram que as regras candidatas já estejam ativas em produção.

## Testes

Execute `npm run test:quick` para verificações rápidas ou `npm test` para a suíte local completa. Consulte [modules/README.md](modules/README.md) para os comandos e limites de cobertura.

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
