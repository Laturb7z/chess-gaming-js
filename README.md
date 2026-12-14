# ♟️ Chess Gaming JS — v1.2.0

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
- Importação de FEN por texto e PGN por arquivo ou texto, com replay e análise. Partidas importadas não contam nas estatísticas e exibem `--:--` nos relógios
- Análise de lances, precisão, barra de avaliação e sugestões da Engine
- Animações e feedback visual dos movimentos

## Segurança e estabilidade do PvP Online

A v1.2.0 — Stability Update mantém o validador independente de lances e o relógio autoritativo. O relógio inicia no primeiro contato das brancas e continua durante desconexões. O jogo recupera estados confirmados após falhas de publicação e descarta operações antigas.

As regras do Firebase restringem os campos, tipos e limites dos dados da partida. A confirmação REST verifica os resultados diretamente no servidor, sem depender do cache do SDK. São realizadas até três tentativas automáticas e silenciosas, com opção de tentar novamente em caso de falha persistente. Resultados provisórios não são contabilizados.

Uma divergência confirmada invalida a partida apenas no cliente afetado. A saída confirmada após o primeiro lance resulta em vitória por abandono para o adversário, com análise, exportação PGN e retorno ao menu, sem revanche. Antes do primeiro lance, a partida é abortada sem contabilização. O timeout mantém sua prioridade.

Os diálogos de invalidação e abandono foram testados em navegador real. Os testes de segurança em produção registraram a rejeição de escritas indevidas pelas regras do Firebase.

A saída voluntária registra a desconexão da própria sessão, evitando que a presença permaneça indevidamente ativa. A correção foi validada em partida real. A auditoria anterior registrou 175/175 resultados aprovados, sendo 45 de navegador e 130 integrados.

Os resultados completos, as evidências e as limitações conhecidas estão em [modules/README.md](modules/README.md). As alterações da versão estão no [CHANGELOG](CHANGELOG.md).

## Testes

Execute `npm run test:quick` para testes rápidos ou `npm test` para a suíte local completa.

A auditoria de navegador e integração é executada pelo workflow manual [browser/audit test](.github/workflows/browser-audit.yml) no GitHub Actions.

Os demais comandos e detalhes da auditoria estão em [modules/README.md](modules/README.md).

A manutenção de salas permite inspecionar e comparar backups locais. A exclusão seletiva pela ferramenta é restrita ao Firebase Emulator. Consulte [modules/README.md](modules/README.md) para os comandos.

## Organização do projeto

- `src/script/`: módulos da aplicação, separados por responsabilidade
- `src/style/`: estilos da interface
- `assets/`: peças, sons, aberturas e Stockfish
- `modules/`: testes, auditorias e scripts auxiliares
- `.github/workflows/`: auditoria automatizada
- `database.rules.json`: regras de referência do Firebase, sincronizadas com a cópia do Emulator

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