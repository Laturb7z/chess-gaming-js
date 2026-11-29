// Code Made By Laturb7z | Vitor Almeida

// Controla o áudio do relógio durante o roque
let castlingSoundPending = false;
let castlingClockTimer = null;

const moveSound = new Howl({
  src: ['assets/sounds/move.mp3'],
  volume: 1,
  preload: true,
  pool: 10
});

const clickSound = new Howl({
  src: ['assets/sounds/click.mp3'],
  volume: 1,
  preload: true,
  pool: 10
});

const captureSound = new Howl({
  src: ['assets/sounds/move-captured.mp3'],
  volume: 1,
  preload: true,
  pool: 10
});

const checkSound = new Howl({
  src: ['assets/sounds/move-check.mp3'],
  volume: 1,
  preload: true,
  pool: 10
});

const timeSound = new Howl({
  src: ['assets/sounds/click-time.mp3'],
  volume: 1,
  preload: true
});

const promotionSound = new Howl({
  src: ['assets/sounds/promote.mp3'],
  volume: 1,
  preload: true
});

const illegalSound = new Howl({
  src: ['assets/sounds/move-ilegal.mp3'],
  volume: 1,
  preload: true
});

const victorySound = new Howl({
  src: ['assets/sounds/victory.mp3'],
  volume: 0.5,
  preload: true
});

const gameOverSound = new Howl({
  src: ['assets/sounds/gameover.mp3'],
  volume: 0.5,
  preload: true
});

const drawSound = new Howl({
  src: ['assets/sounds/draw.mp3'],
  volume: 0.5,
  preload: true
});

const abortSound = new Howl({
  src: ['assets/sounds/abort.mp3'],
  volume: 0.5,
  preload: true
});

// Reproduz o som de movimentação de uma peça
export function playMoveSound() {
  moveSound.play();
}

// Reproduz o som de clique, interrompendo o anterior
export function playClickSound() {
  clickSound.stop();
  clickSound.play();
}

// Reproduz o som de captura de uma peça
export function playCaptureSound() {
  captureSound.play();
}

// Reproduz o som de xeque
export function playCheckSound() {
  checkSound.play();
}

// Reproduz o som de xeque-mate
export function playCheckmateSound() {
  checkSound.play();
}

// Reproduz o som de promoção de um peão
export function playPromotionSound() {
  promotionSound.play();
}

// Reproduz o som de uma jogada ilegal
export function playilegalSound() {
  illegalSound.play();
}

// Reproduz o som de vitória
export function playVictorySound() {
  victorySound.play();
}

// Reproduz o som de derrota
export function playGameOverSound() {
  gameOverSound.play();
}

// Reproduz o som de empate
export function playDrawSound() {
  drawSound.play();
}

// Reproduz o som da partida abortada
export function playAbortSound() {
  abortSound.play();
}

// Reproduz o som do roque
export function playCastlingSound(onEnd = null) {
  const sound = new Howl({
    src: ['assets/sounds/move-castling.mp3'],
    volume: 1,
    preload: true
  });
  
  castlingSoundPending = true;
  
  if (castlingClockTimer !== null) {
    clearTimeout(castlingClockTimer);
    castlingClockTimer = null;
  }
  
  sound.once('play', () => {
    castlingClockTimer = setTimeout(() => {
      castlingSoundPending = false;
      castlingClockTimer = null;
    }, 250);
  });
  
  sound.once('end', () => {
    sound.unload();
    
    if (typeof onEnd === 'function') {
      onEnd();
    }
  });
  
  sound.once('loaderror', () => {
    castlingSoundPending = false;
    sound.unload();
  });
  
  sound.once('playerror', () => {
    castlingSoundPending = false;
    sound.unload();
  });
  
  sound.play();
}

// Reproduz o som do relógio (após o roque, quando necessário)
export function playTimeSound() {
  if (!castlingSoundPending) {
    timeSound.play();
    return;
  }
  
  const waitForCastling = () => {
    if (castlingSoundPending) {
      setTimeout(waitForCastling, 10);
      return;
    }
    
    timeSound.play();
  };
  
  waitForCastling();
}

// Identifica o efeito sonoro correspondente a um lance do histórico
export function getReplaySoundType(move, { undo = false, isFinalCheckmate = false } = {}) {
  if (!move) return 'move';
  
  const san = move.san || move.notation || '';
  
  if (undo && (san.includes('#') || san.includes('+') || san.includes('='))) {
    return 'move';
  }
  
  if (!undo && (san.includes('#') || isFinalCheckmate)) return 'checkmate';
  if (!undo && san.includes('+')) return 'check';
  if (!undo && san.includes('=')) return 'promotion';
  if (/^(O-O|0-0)/.test(san)) return 'castling';
  if (san.includes('x')) return 'capture';
  
  return 'move';
}

// Gerencia a reprodução dos efeitos sonoros durante o replay
export function createReplaySoundPlayer({
  playCheckmateSound,
  playCheckSound,
  playPromotionSound,
  playCastlingSound,
  playCaptureSound,
  playMoveSound
}) {
  const sounds = {
    checkmate: playCheckmateSound,
    check: playCheckSound,
    promotion: playPromotionSound,
    castling: playCastlingSound,
    capture: playCaptureSound,
    move: playMoveSound
  };
  
  return function playReplaySound(type) {
    sounds[type]();
  };
}
