// Code Made By Laturb7z | Vitor Almeida

import {
  isCheck,
  isInsufficientMaterial,
  hasPotentialMatingMaterial
} from "./gameRules.js";

import {
  playVictorySound,
  playGameOverSound,
  playDrawSound
} from "../systems/sounds.js";

// Gerencia o encerramento da partida
export function createGameEnd({
  playerColor,
  setGameResult,
  getGameOver,
  setGameOver,
  getHalfmoveClock,
  getCurrentPlayer,
  isCheckmate,
  isStalemate,
  stopClock,
  updateUndoButton,
  updateDrawButton
}) {
  const checkmateOverlay =
    document.getElementById('checkmate-overlay');
  
  const checkmateWinner =
    document.getElementById('checkmate-winner');
  
  const checkmateTitle =
    document.getElementById('checkmate-title');
  
  // Cada tipo de tela de encerramento passa pelo mesmo ponto de atualização da interface
  function displayFinishedPanel() {
    document.dispatchEvent(new CustomEvent('chess:show-finished-result'));
    checkmateOverlay.hidden = false;
  }
  
  // Exibe o painel de xeque-mate
  function showCheckmatePanel(winner) {
    checkmateTitle.textContent = 'XEQUE-MATE!';
    checkmateWinner.textContent = winner === playerColor() ?
      'Você venceu a partida!' : 'Você perdeu a partida!';
    
    const showFinishedResultBtn = document.getElementById(
      'show-finished-result-btn'
    );
    
    if (showFinishedResultBtn) {
      showFinishedResultBtn.hidden = true;
    }
    
    displayFinishedPanel();
  }
  
  // Exibe o painel de empate
  function showDrawPanel(
    reason = 'Empate por afogamento!'
  ) {
    setGameResult('1/2-1/2', reason.replace(/!+$/, ''));
    checkmateTitle.textContent = 'EMPATE!';
    checkmateWinner.textContent = reason;
    
    displayFinishedPanel();
  }
  
  // Exibe o painel de desistência
  function showResignationPanel(winner) {
    const winnerName =
      winner === 'white' ? 'Brancas' : 'Pretas';
    
    checkmateTitle.textContent = 'DESISTÊNCIA!';
    checkmateWinner.textContent =
      `${winnerName} venceram por desistência!`;
    
    displayFinishedPanel();
  }
  
  // Reproduz o som do resultado, diferenciando quem ganhou e quem perdeu a partida
  function playWinnerSound(winner) {
    if (winner === playerColor()) {
      playVictorySound();
    } else {
      playGameOverSound();
    }
  }
  
  // Trata o encerramento por tempo
  function handleTimeOut(loser) {
    if (getGameOver()) return;
    
    const winner =
      loser === 'white' ? 'black' : 'white';
    const winnerHasMaterial = hasPotentialMatingMaterial(winner);
    setGameResult(
      winnerHasMaterial ? (winner === 'white' ? '1-0' : '0-1') : '1/2-1/2',
      winnerHasMaterial ?
      `${winner === 'white' ? 'Brancas' : 'Pretas'} venceram por tempo` :
      'Empate por tempo e impossibilidade de xeque-mate'
    );
    
    setGameOver(true);
    stopClock();
    
    if (!winnerHasMaterial) {
      playDrawSound();
      
      showDrawPanel(
        'Empate por tempo e impossibilidade de xeque-mate!'
      );
    } else {
      playWinnerSound(winner);
      
      checkmateTitle.textContent = 'TEMPO ESGOTADO!';
      
      checkmateWinner.textContent =
        `${winner === 'white' ? 'Brancas' : 'Pretas'} venceram por tempo!`;
      
      displayFinishedPanel();
    }
    
    updateUndoButton();
    updateDrawButton();
  }
  
  // verificação do painel de desistência 
  function resignGame() {
    if (getGameOver()) return;
    
    const currentPlayer = getCurrentPlayer();
    const winner =
      currentPlayer === 'white' ? 'black' : 'white';
    setGameResult(winner === 'white' ? '1-0' : '0-1',
      `${winner === 'white' ? 'Brancas' : 'Pretas'} venceram por desistência`);
    
    setGameOver(true);
    stopClock();
    updateUndoButton();
    
    playWinnerSound(winner);
    showResignationPanel(winner);
    updateDrawButton();
    
    console.log(
      `${currentPlayer} desistiu. ${winner} venceu a partida!`
    );
  }
  
  // Avalia o estado do fim de partida para o jogador da cor informada
  function evaluateGameState(color) {
    if (getGameOver()) return;
    
    if (isCheckmate(color)) {
      setGameOver(true);
      stopClock();
      
      const winner =
        color === 'white' ? 'black' : 'white';
      
      setGameResult(winner === 'white' ? '1-0' : '0-1',
        `${winner === 'white' ? 'Brancas' : 'Pretas'} venceram por xeque-mate`);
      
      playWinnerSound(winner);
      
      console.log(
        `XEQUE-MATE! ${winner === 'white' ? 'Brancas' : 'Pretas'} venceram!`
      );
      
      showCheckmatePanel(winner);
      return;
    }
    
    if (isStalemate(color)) {
      setGameOver(true);
      stopClock();
      playDrawSound();
      
      console.log('EMPATE POR AFOGAMENTO!');
      
      showDrawPanel();
      return;
    }
    
    if (isInsufficientMaterial()) {
      setGameOver(true);
      stopClock();
      
      playDrawSound();
      
      showDrawPanel(
        'Empate por material insuficiente!'
      );
      
      updateDrawButton();
      
      console.log('EMPATE: MATERIAL INSUFICIENTE!');
      return;
    }
    
    if (getHalfmoveClock() >= 150) {
      setGameOver(true);
      stopClock();
      
      updateDrawButton();
      playDrawSound();
      
      showDrawPanel(
        'Empate automático pela regra dos 75 movimentos!'
      );
      
      updateDrawButton();
      return;
    }
    
    if (isCheck(color)) {
      console.log(`${color} está em xeque!`);
    }
  }
  
  return {
    handleTimeOut,
    resignGame,
    evaluateGameState,
    showDrawPanel,
    showResignationPanel
  };
}
