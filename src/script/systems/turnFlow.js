// Code Made By Laturb7z | Vitor Almeida

// Retorna a cor oposta à do jogador informado
export function oppositeColor(color) {
  return color === 'white' ? 'black' : 'white';
}

// Finaliza o turno atual e prepara a próxima jogada
export function completeTurn({
  currentPlayer,
  switchClock,
  isGameOver,
  isTimeExpired,
  setCurrentPlayer,
  positionHistory,
  getPositionKey,
  evaluateGameState,
  checkFivefoldRepetition,
  updateDrawButton,
  scheduleComputerTurn
}) {
  const nextPlayer = oppositeColor(currentPlayer);
  switchClock(nextPlayer);
  if (isGameOver() || isTimeExpired()) return;
  setCurrentPlayer(nextPlayer);
  positionHistory.push(getPositionKey());
  evaluateGameState(nextPlayer);
  if (checkFivefoldRepetition()) return;
  updateDrawButton();
  scheduleComputerTurn();
}

// Identifica a cor controlada pelo computador
export function getComputerColor(humanColor) {
  return oppositeColor(humanColor);
}

// Verifica se o jogador pode realizar uma jogada no PvP online
export function canPlayOnlineTurn(gameMode, onlineSide, currentPlayer) {
  return gameMode !== 'online' || (onlineSide && currentPlayer === onlineSide);
}
