// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

import { getChess960Position, getRandomChess960Position } from '../chess960/chess960.js';
import { setupStatsUI } from './statsUI.js';

// Controla as opções do menu e inicia a partida com as configurações escolhidas
export function createGameMenu({ onStart, clearSavedGame }) {
  const menu = document.getElementById('game-menu');
  const form = document.getElementById('game-menu-form');
  const gameLayout = document.getElementById('game-layout');
  const difficultySection = document.getElementById('difficulty-section');
  const onlineLobby = document.getElementById('online-lobby');
  const chess960Config = document.getElementById('chess960-config');
  const positionInput = document.getElementById('chess960-position');
  const positionPreview = document.getElementById('chess960-preview');
  const randomizePosition = document.getElementById('chess960-randomize');
  const skillInput = document.getElementById('ai-difficulty');
  const moveTimeInput = document.getElementById('ai-move-time');
  const eloInput = document.getElementById('ai-elo');
  const limitEloInput = document.getElementById('ai-limit-elo');
  const eloControls = document.getElementById('ai-elo-controls');
  const modeInputs = form.querySelectorAll('input[name="game-mode"]');
  const variantInputs = form.querySelectorAll('input[name="chess-variant"]');
  const skillButtons = [...form.querySelectorAll('.difficulty-option')];
  const colorSection = form.querySelector('input[name="board-color"]')?.closest('.menu-section');
  const startButton = form.querySelector('button[type="submit"]');
  const premoveSetting = document.getElementById('premove-setting');
  const onlineSettings = document.getElementById('online-match-settings');
  const onlineTimeSettings = document.getElementById('online-time-settings');
  // Mantém os mesmos controles e eventos nos três modos de jogo
  const sharedSections = [premoveSetting,
    document.getElementById('variant-section'),
    document.getElementById('time-section')
  ].map(section => {
    const anchor = document.createComment('Posição original da configuração');
    section.before(anchor);
    return { section, anchor };
  });
  const premoveInput = document.getElementById('enable-premove');
  const preferences = [
    ['enable-premove', 'premove'],
    ['ai-show-evaluation', 'evaluation'],
    ['ai-show-assistance', 'assistance'],
    ['ai-show-arrows', 'arrows']
  ].map(([id, key]) => [document.getElementById(id), `chess-gaming-js:${key}:v1`]);

  for (const [input, key] of preferences) {
    try { input.checked = localStorage.getItem(key) === 'true'; } catch {}
  }

  // Mostra somente as configurações do modo selecionado
  function updateModeVisibility() {
    const mode = form.querySelector('input[name="game-mode"]:checked')?.value;
    const online = mode === 'online';
    onlineLobby.hidden = !online;
    const nicknameLabel = onlineLobby.querySelector('label[for="online-player-name"]');

    for (const { section, anchor } of sharedSections) {
      const target = section.id === 'time-section' ?
        onlineTimeSettings :
        onlineSettings;

      if (online) {
        target.append(section);
      } else {
        anchor.after(section);
      }
    }

    if (online) {
      nicknameLabel.before(premoveSetting);
    }

    premoveSetting.hidden = mode !== 'online' && mode !== 'computer';
    document.getElementById('evaluation-section').hidden = mode !== 'computer';
    document.getElementById('assistance-setting').hidden = mode !== 'computer';
    difficultySection.hidden = mode !== 'computer';
    if (colorSection) colorSection.hidden = online;
    if (startButton) startButton.hidden = online;
  }

  // Atualiza os controles avançados do Stockfish
  function refreshAdvancedSettings() {
    document.getElementById('ai-move-time-value').textContent =
      `${(Number(moveTimeInput.value) / 1000).toFixed(1).replace('.', ',')} s`;
    document.getElementById('ai-elo-value').textContent = eloInput.value;
    eloControls.hidden = !limitEloInput.checked;
  }

  // Exibe a posição inicial escolhida para o Chess960
  function updatePositionPreview() {
    const value = Number(positionInput.value);
    if (!Number.isInteger(value) || value < 0 || value > 959 || positionInput.value.trim() === '') {
      positionPreview.textContent = 'Digite uma posição inteira entre 0 e 959.';
      return;
    }
    const symbols = { King: 'R', Queen: 'D', Bishop: 'B', Knight: 'C', 'Rook-Q': 'T', 'Rook-K': 'T' };
    positionPreview.textContent = `Posição ${value}: ${getChess960Position(value).map(piece => symbols[piece]).join(' ')}`;
  }

  // Mostra as opções de posição apenas na variante Chess960
  function updateChess960Visibility() {
    chess960Config.hidden = form.querySelector('input[name="chess-variant"]:checked')?.value !== 'chess960';
  }

  // Reúne as escolhas do menu para iniciar uma partida
  function getSettings() {
    const data = new FormData(form);
    const selectedColor = data.get('board-color');
    const boardColor = selectedColor === 'random' ?
      Math.random() < 0.5 ? 'white' : 'black' :
      selectedColor;
    const selectedTime = form.querySelector('input[name="game-time"]:checked');

    return {
      mode: data.get('game-mode'),
      premoveEnabled: premoveInput.checked,
      variant: data.get('chess-variant') ?? 'classic',
      chess960Position: Number(positionInput.value),
      aiSkill: Number(data.get('ai-difficulty') ?? 0),
      aiMoveTime: Number(data.get('ai-move-time') ?? 600),
      aiHash: Number(data.get('ai-hash') ?? 32),
      aiLimitElo: limitEloInput.checked,
      aiElo: Number(data.get('ai-elo') ?? 1600),
      aiShowEvaluation: data.has('ai-show-evaluation'),
      aiShowAssistance: data.has('ai-show-assistance'),
      aiShowArrows: data.has('ai-show-arrows'),
      boardColor,
      initialTime: Number(selectedTime?.value ?? 600000),
      incrementTime: Number(selectedTime?.dataset.increment ?? 0)
    };
  }

  // Exibe o menu principal
  function showMenu() {
    menu.hidden = false;
    gameLayout.hidden = true;
  }

  // Exibe o tabuleiro da partida
  function showGame() {
    menu.hidden = true;
    gameLayout.hidden = false;
  }

  // Valida as escolhas antes de iniciar a partida
  function handleSubmit(event) {
    event.preventDefault();
    const settings = getSettings();
    if (settings.mode === 'online') return;
    if (settings.variant === 'chess960') {
      if (!Number.isInteger(settings.chess960Position) || settings.chess960Position < 0 || settings.chess960Position > 959 || positionInput.value.trim() === '') {
        positionInput.setCustomValidity('Escolha uma posição entre 0 e 959.');
        positionInput.reportValidity();
        return;
      }
    }
    positionInput.setCustomValidity('');
    onStart(settings);
    showGame();
  }

  // Registra os eventos do menu em um único lugar
  function setupEventListeners() {
    for (const [input, key] of preferences) {
      input.addEventListener('change', () => {
        try { localStorage.setItem(key, String(input.checked)); } catch {}
      });
    }
    modeInputs.forEach(input => input.addEventListener('change', updateModeVisibility));
    skillButtons.forEach(button => button.addEventListener('click', () => {
      skillInput.value = button.dataset.skill;
      skillButtons.forEach(option => {
        const selected = option === button;
        option.classList.toggle('selected', selected);
        option.setAttribute('aria-pressed', String(selected));
      });
    }));
    [moveTimeInput, eloInput, limitEloInput].forEach(input =>
      input.addEventListener('input', refreshAdvancedSettings));
    positionInput.addEventListener('input', () => {
      positionInput.setCustomValidity('');
      updatePositionPreview();
    });
    randomizePosition.addEventListener('click', () => {
      positionInput.value = String(getRandomChess960Position());
      updatePositionPreview();
    });
    variantInputs.forEach(input => input.addEventListener('change', updateChess960Visibility));
    form.addEventListener('submit', handleSubmit);
  }

  setupStatsUI({ clearSavedGame });
  setupEventListeners();
  refreshAdvancedSettings();
  updatePositionPreview();
  updateModeVisibility();
  updateChess960Visibility();
  showMenu();

  return { showMenu, showGame };
}

// Exibe as opções de revanche apenas em partidas online não arquivadas
export function updateFinishedOnlineActionsUI({
  gameMode,
  reviewingArchivedGame,
  restartGameLabel,
  restartGameIcon,
  restartGameBtn,
  onlineReturnMenuBtn,
  allowOnlineRematch = true
}) {
  const onlineRematch =
    gameMode === 'online' && !reviewingArchivedGame && allowOnlineRematch;

  const offlineRematch =
    (gameMode === 'computer' || gameMode === 'pvp') &&
    !reviewingArchivedGame;

  const showRematch = onlineRematch || offlineRematch;

  restartGameLabel.textContent =
    showRematch ? 'Revanche' : 'Voltar ao menu';

  restartGameIcon.className = showRematch ?
    'fa-solid fa-rotate' :
    'fa-solid fa-house';

  restartGameBtn.classList.toggle(
    'offline-return-menu',
    !showRematch
  );

  restartGameBtn.hidden = reviewingArchivedGame || (gameMode === 'online' && !allowOnlineRematch);

  onlineReturnMenuBtn.hidden = false;
}
