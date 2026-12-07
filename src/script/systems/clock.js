// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { playTimeSound } from './sounds.js';

// Gerencia o funcionamento dos relógios e o controle de tempo da partida
export function createChessClock({
  initialTime = 10 * 60 * 1000,
  onTimeout = () => { }
} = {}) {

  let configuredTime = initialTime;
  let incrementTime = 0;

  const clockElements = {
    white: document.getElementById('white-clock'),
    black: document.getElementById('black-clock')
  };

  const timeDisplays = {
    white: document.getElementById('white-time'),
    black: document.getElementById('black-time')
  };

  let remainingTime = {
    white: initialTime,
    black: initialTime
  };

  let activePlayer = 'white';
  let clockRunning = false;
  let clockInterval = null;
  let lastClockUpdate = null;
  let timeoutTriggered = false;
  let authoritativeSource = null;

  // Formata o tempo para exibição no relógio
  function formatTime(milliseconds) {
    if (!Number.isFinite(milliseconds)) return '--:--';

    const time = Math.max(0, milliseconds);

    if (time <= 20000) {
      const totalTenths = Math.ceil(time / 100);
      const seconds = Math.floor(totalTenths / 10);
      const tenths = totalTenths % 10;

      return `0:${String(seconds).padStart(2, '0')}.${tenths}`;
    }

    const totalSeconds = Math.ceil(time / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  // Define o tempo inicial
  function setInitialTime(milliseconds) {
    if (
      !Number.isFinite(milliseconds) ||
      milliseconds <= 0
    ) {
      return;
    }

    configuredTime = milliseconds;
    resetClocks();
  }

  // Define o incremento por lance
  function setIncrementTime(milliseconds) {
    if (
      !Number.isFinite(milliseconds) ||
      milliseconds < 0
    ) return;

    incrementTime = milliseconds;
  }

  // Atualiza a exibição dos relógios
  function updateDisplay() {
    for (const color of ['white', 'black']) {
      timeDisplays[color].textContent =
        formatTime(remainingTime[color]);

      clockElements[color].classList.toggle(
        'active',
        clockRunning && activePlayer === color
      );

      clockElements[color].classList.toggle(
        'timeout',
        Number.isFinite(remainingTime[color]) && remainingTime[color] <= 0
      );
    }
  }

  // Interrompe a execução do temporizador ativo
  function clearTimer() {
    if (clockInterval !== null) {
      clearInterval(clockInterval);
      clockInterval = null;
    }

    clockRunning = false;
    lastClockUpdate = null;
  }

  // Sincroniza o estado dos relógios com o andamento da partida
  function syncClock() {
    if (!clockRunning) return;

    const now = performance.now();
    const elapsed = now - lastClockUpdate;

    lastClockUpdate = now;

    if (authoritativeSource) {
      remainingTime = authoritativeSource();
    } else {
      remainingTime[activePlayer] = Math.max(0, remainingTime[activePlayer] - elapsed);
    }

    if (
      remainingTime[activePlayer] <= 0 &&
      !timeoutTriggered
    ) {
      timeoutTriggered = true;

      const loser = activePlayer;

      clearTimer();
      updateDisplay();

      onTimeout(loser);
      return;
    }

    updateDisplay();
  }

  // Inicia a contagem de tempo do jogador ativo
  function startClock() {
    if (clockRunning || timeoutTriggered || !Number.isFinite(remainingTime[activePlayer])) return;

    clockRunning = true;
    lastClockUpdate = performance.now();

    clockInterval = setInterval(syncClock, 50);

    updateDisplay();
  }

  // Interrompe a contagem de tempo do relógio ativo
  function stopClock() {
    clearTimer();
    updateDisplay();
  }

  // Alterna o relógio ativo para o próximo jogador
  function switchClock(player, runNext = true) {
    syncClock();

    if (timeoutTriggered) return;

    const wasRunning = clockRunning;
    const turnChanged = activePlayer !== player;

    if (wasRunning && turnChanged) {
      remainingTime[activePlayer] += incrementTime;
    }

    activePlayer = player;
    authoritativeSource = null;
    if (!runNext) clearTimer();

    if (runNext && !clockRunning) {
      startClock();
    }

    if (turnChanged) {
      playTimeSound();
    }

    lastClockUpdate = clockRunning ?
      performance.now() :
      null;

    updateDisplay();
  }

  // Reinicia os relógios para o tempo inicial da partida
  function resetClocks() {
    clearTimer();
    authoritativeSource = null;

    remainingTime = {
      white: configuredTime,
      black: configuredTime
    };

    activePlayer = 'white';
    timeoutTriggered = false;

    updateDisplay();
  }

  // Obtém o estado atual dos relógios da partida
  function getClockState() {
    syncClock();

    return {
      remainingTime: { ...remainingTime },
      clockRunning,
      activePlayer,
      incrementTime
    };
  }

  // Restaura o estado dos relógios a partir das informações salvas
  function restoreClockState(state, canRun = true) {
    clearTimer();
    authoritativeSource = null;
    incrementTime = state.incrementTime ?? 0;

    remainingTime = { ...state.remainingTime };
    activePlayer = state.activePlayer;

    timeoutTriggered =
      Number.isFinite(remainingTime[activePlayer]) && remainingTime[activePlayer] <= 0;

    updateDisplay();

    if (
      state.clockRunning &&
      canRun &&
      !timeoutTriggered
    ) {
      startClock();
    }
  }

  // A contagem online usa sempre a âncora confirmada, não a soma de ticks locais.
  function restoreAuthoritativeClock(state, source) {
    restoreClockState(state);
    authoritativeSource = source;
  }

  // Verifica se o relógio está em funcionamento
  function isClockRunning() {
    return clockRunning;
  }

  // Verifica se o tempo de algum jogador se esgotou
  function isTimeExpired() {
    return timeoutTriggered;
  }

  updateDisplay();

  return {
    startClock,
    stopClock,
    switchClock,
    resetClocks,
    syncClock,
    getClockState,
    restoreClockState,
    restoreAuthoritativeClock,
    isClockRunning,
    isTimeExpired,
    updateClockDisplay: updateDisplay,
    setInitialTime,
    setIncrementTime,
  };
}

// Recupera o estado dos relógios durante o replay, sem reiniciar a contagem de tempo
export function getReplayClockState(snapshot, finalSnapshot) {
  const source = snapshot?.remainingTime ? snapshot : finalSnapshot;
  if (!source?.remainingTime) {
    throw new Error('Estado do relógio indisponível para o replay.');
  }
  return {
    ...source,
    remainingTime: { ...source.remainingTime },
    clockRunning: false
  };
}
