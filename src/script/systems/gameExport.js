// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { getChess960CastlingRights } from "../chess960/chess960Fen.js";
import { getChessCoordinates } from "../utils/additional.js";

// Gerencia a geração e exportação de partidas em FEN e PGN
export function createGameExport({ chessboard, getState, getGameHistory }) {
  // Gera a posição atual do tabuleiro em formato FEN
  function buildFEN() {
    const { WkingMoved, WKrookMoved, WQrookMoved, BkingMoved, BKrookMoved, BQrookMoved, enPassantTarget, currentPlayer, halfmoveClock, chessVariant, importedArchive } = getState();
    const gameHistory = getGameHistory();
    const codes = { Pawn: 'p', Knight: 'n', Bishop: 'b', Rook: 'r', Queen: 'q', King: 'k' };
    const ranks = [];
    for (let row = 0; row < 8; row++) {
      let rank = '',
        empty = 0;
      for (let col = 0; col < 8; col++) {
        const piece = chessboard.querySelector(`[data-row="${row}"][data-col="${col}"] > .chess-piece`);
        if (!piece) { empty++; continue; }
        if (empty) {
          rank += empty;
          empty = 0;
        }
        let code = codes[piece.dataset.type.split('-')[0]];
        if (!code) throw new Error(`Peça desconhecida: ${piece.dataset.type}`);
        rank += piece.classList.contains('white') ? code.toUpperCase() : code;
      }
      if (empty) rank += empty;
      ranks.push(rank);
    }
    let rights = '';
    const at = (row, col, type, color) => {
      const piece = chessboard.querySelector(`[data-row="${row}"][data-col="${col}"] > .chess-piece`);
      return piece?.dataset.type === type && piece.classList.contains(color) && !piece.classList.contains('promoted');
    };
    if (!WkingMoved && at(7, 4, 'King-W', 'white')) {
      if (!WKrookMoved && at(7, 7, 'Rook-K-W', 'white')) rights += 'K';
      if (!WQrookMoved && at(7, 0, 'Rook-Q-W', 'white')) rights += 'Q';
    }
    if (!BkingMoved && at(0, 4, 'King-B', 'black')) {
      if (!BKrookMoved && at(0, 7, 'Rook-K-B', 'black')) rights += 'k';
      if (!BQrookMoved && at(0, 0, 'Rook-Q-B', 'black')) rights += 'q';
    }
    if (chessVariant === 'chess960') {
      const read = (row, col) => chessboard.querySelector(`[data-row="${row}"][data-col="${col}"] > .chess-piece`);
      rights = getChess960CastlingRights(read, {
        white: { kingMoved: WkingMoved, kingRookMoved: WKrookMoved, queenRookMoved: WQrookMoved },
        black: { kingMoved: BkingMoved, kingRookMoved: BKrookMoved, queenRookMoved: BQrookMoved }
      });
    }
    const ep = enPassantTarget ? getChessCoordinates(enPassantTarget.row, enPassantTarget.col) : '-';
    const initial = importedArchive?.initialFEN?.split(/\s+/);
    const fullmove = (Number(initial?.[5]) || 1) + Math.floor((gameHistory.getMoveHistory().length + (initial?.[1] === 'b' ? 1 : 0)) / 2);
    return `${ranks.join('/')} ${currentPlayer === 'white' ? 'w' : 'b'} ${rights || '-'} ${ep} ${halfmoveClock} ${fullmove}`;
  }

  // Exporta a posição atual do tabuleiro para um arquivo FEN
  function exportFEN() {
    const fen = buildFEN();

    const blob = new Blob([fen], {
      type: 'text/plain;charset=utf-8'
    });

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = 'chess-position.fen';

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Exporta o histórico de lances e o resultado da partida em formato PGN
  function exportPGN() {
    const {
      analysisMode,
      importedArchive,
      playerNames,
      officialFinalState,
      gameResult: localResult,
      confirmedPGN,
      gameMode,
      gameRound,
      gameTermination,
      initialTimeSetting,
      incrementTimeSetting
    } = getState();
    if (importedArchive?.originalPGN) {
      const url = URL.createObjectURL(new Blob([importedArchive.originalPGN], { type: 'application/x-chess-pgn;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'partida-importada.pgn';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      return;
    }
    const gameHistory = getGameHistory();
    const moves = analysisMode && officialFinalState ?
      officialFinalState.moveHistory :
      confirmedPGN ? confirmedPGN.moveHistory : gameHistory.getMoveHistory();
    const gameResult = confirmedPGN ? (confirmedPGN.gameResult ?? '*') : localResult;

    if (moves.length === 0 && gameResult === '*') {
      alert("Faça pelo menos uma jogada antes de exportar.");
      return;
    }

    const date = new Date();
    const pgnDate = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join(".");

    const gameModes = {
      pvp: 'PvP Local',
      online: 'PvP Online',
      computer: 'Jogador vs Stockfish'
    };

    const mode = gameModes[gameMode] || 'Desconhecido';

    const site = window.location.hostname.endsWith('.github.io') ?
      'GitHub Pages' :
      'Local';
    const gameUrl = window.location.href;

    const timeControl = Number(initialTimeSetting) > 0 ?
      `${Math.floor(initialTimeSetting / 1000)}+${Math.floor((incrementTimeSetting || 0) / 1000)}` :
      '-';

    const termination = analysisMode && officialFinalState ?
      (officialFinalState.gameTermination ?? 'Motivo não registrado') :
      (confirmedPGN ? (confirmedPGN.gameTermination ?? 'Partida em andamento') : (gameTermination ?? 'Motivo não registrado'));

    const safeTermination = termination
      .replace(/["\\]/g, '')
      .replace(/[\r\n]/g, ' ');

    // Escapa nomes para os campos de texto do PGN
    const safeName = (name, fallback) => String(name || fallback).replace(/[\r\n]/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const headers = [
      '[Event "Chess Gaming JS"]',
      `[Mode "${mode}"]`,
      `[Site "${site}"]`,
      `[URL "${gameUrl}"]`,
      `[Date "${pgnDate}"]`,
      `[Round "${gameRound}"]`,
      `[White "${safeName(playerNames?.white, 'Brancas')}"]`,
      `[Black "${safeName(playerNames?.black, 'Pretas')}"]`,
      `[Result "${gameResult}"]`,
      `[TimeControl "${timeControl}"]`,
      `[Termination "${safeTermination}"]`
    ];

    const moveText = [];

    for (let i = 0; i < moves.length; i += 2) {
      const number = Math.floor(i / 2) + 1;
      const white = moves[i]?.san || moves[i]?.notation || "";
      const black = moves[i + 1]?.san || moves[i + 1]?.notation || "";

      moveText.push(`${number}. ${white} ${black}`.trim());
    }

    const pgn = [
      ...headers,
      "",
      moveText.join(" ") + " " + gameResult
    ].join("\n");

    const blob = new Blob([pgn], {
      type: "application/x-chess-pgn;charset=utf-8"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "chess-game.pgn";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  return { buildFEN, exportFEN, exportPGN };
}
