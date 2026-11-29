// Code Made By Laturb7z | Vitor Almeida

import {
  getGameStats,
  clearGameStats,
  getFinishedGames,
  deleteFinishedGame,
  clearFinishedGames,
  archiveFinishedGame
} from '../systems/gameStats.js';

import {
  parsePGN,
  parseFEN,
  buildImportedGame
} from '../systems/gameImport.js';

// Controla a interface e as opções do menu de estatísticas, ver partida arquivada, limpar dados/partida
export function setupStatsUI({ clearSavedGame }) {
  const form = document.getElementById('game-menu-form');
  const openBtn = document.getElementById('open-stats-btn');
  const closeBtn = document.getElementById('close-stats-btn');
  const panel = document.getElementById('stats-panel');
  const clearStatsBtn = document.getElementById('clear-stats-btn');
  const finishedList = document.getElementById('finished-games-list');
  const clearAllBtn = document.getElementById('clear-all-data-btn');
  const menuPanel = document.querySelector('#game-menu .menu-panel');
  const tabs = document.querySelectorAll('.stats-tab');
  const importPGNBtn = document.getElementById('import-pgn-btn');
  const importPGNInput = document.getElementById('import-pgn-input');
  
  const confirmOverlay = document.getElementById('stats-confirm-overlay');
  const confirmTitle = document.getElementById('stats-confirm-title');
  const confirmMessage = document.getElementById('stats-confirm-message');
  const confirmBtn = document.getElementById('stats-confirm-btn');
  const cancelBtn = document.getElementById('stats-cancel-btn');
  
  let pendingDeleteAction = null;
  
  const importDialog = document.getElementById('import-pgn-dialog');
  const importText = document.getElementById('import-pgn-text');
  const importError = document.getElementById('import-pgn-error');
  const importFileBtn = document.getElementById('import-pgn-file-btn');
  const importCancel = document.getElementById('import-pgn-cancel');
  const importSubmit = document.getElementById('import-pgn-submit');
  const fenBtn = document.getElementById('import-format-fen');
  const pgnBtn = document.getElementById('import-format-pgn');
  const drafts = { PGN: '', FEN: '' };
  let format = 'PGN';
  let importing = false;
  
  function selectFormat(next) {
    drafts[format] = importText.value;
    format = next;
    const fen = format === 'FEN';
    fenBtn.setAttribute('aria-pressed', String(fen));
    pgnBtn.setAttribute('aria-pressed', String(!fen));
    importText.value = drafts[format];
    importText.rows = fen ? 3 : 7;
    importText.placeholder = fen ? 'Cole a posição FEN' : '[Event "Partida"]\n1. e4 e5 ...';
    importFileBtn.hidden = fen;
    importError.hidden = true;
  }
  fenBtn.addEventListener('click', () => selectFormat('FEN'));
  pgnBtn.addEventListener('click', () => selectFormat('PGN'));
  
  importPGNBtn.addEventListener('click', () => {
    importError.hidden = true;
    importDialog.showModal();
  });
  importFileBtn.addEventListener('click', () => importPGNInput.click());
  importCancel.addEventListener('click', () => importDialog.close());
  importDialog.addEventListener('cancel', event => {
    if (importing) event.preventDefault();
  });
  
  // Compartilha a importação entre texto manual e arquivo
  async function importGame(readContent) {
    if (importing) return;
    importing = true;
    importError.hidden = true;
    for (const control of [importPGNBtn, importFileBtn, importCancel, importSubmit, importText, fenBtn, pgnBtn]) {
      control.disabled = true;
    }
    try {
      const content = await readContent();
      importText.value = content;
      const game = buildImportedGame(format === 'FEN' ? parseFEN(content) : parsePGN(content));
      const { snapshots, ...record } = game;
      if (!(await archiveFinishedGame(record))) throw new Error('Não foi possível arquivar a partida.');
      importText.value = '';
      drafts[format] = '';
      importDialog.close();
      selectedMode = 'imported';
      renderStats();
      finishedList.querySelector('.finished-game-row button')?.click();
    } catch (error) {
      console.error(`Erro ao importar ${format}:`, error);
      importError.textContent = error.message;
      importError.hidden = false;
    } finally {
      importing = false;
      for (const control of [importPGNBtn, importFileBtn, importCancel, importSubmit, importText, fenBtn, pgnBtn]) {
        control.disabled = false;
      }
      importPGNInput.value = '';
    }
  }
  
  importSubmit.addEventListener('click', () => importGame(() => importText.value));
  importPGNInput.addEventListener('change', () => {
    const file = importPGNInput.files[0];
    if (file && format === 'PGN') importGame(() => file.text());
  });
  
  // Abre a confirmação de alteração das estatísticas
  function openStatsConfirm(title, message, action) {
    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    pendingDeleteAction = action;
    confirmOverlay.hidden = false;
  }
  
  // Fecha a confirmação das estatísticas
  function closeStatsConfirm() {
    confirmOverlay.hidden = true;
    pendingDeleteAction = null;
  }
  
  cancelBtn.addEventListener('click', closeStatsConfirm);
  
  confirmBtn.addEventListener('click', () => {
    const action = pendingDeleteAction;
    closeStatsConfirm();
    
    if (action) action();
  });
  
  let selectedMode = 'computer';
  
  clearStatsBtn.addEventListener('click', () => {
    openStatsConfirm(
      'LIMPAR ESTATÍSTICAS?',
      'Vitórias, derrotas, empates e registros ' +
      'de partidas serão removidos permanentemente.',
      async () => {
        if (await clearFinishedGames() && clearGameStats()) {
          renderStats();
        } else {
          alert('Não foi possível limpar as estatísticas.');
        }
      }
    );
  });
  
  clearAllBtn.addEventListener('click', () => {
    openStatsConfirm(
      'LIMPAR TODOS OS DADOS?',
      'Todas as estatísticas e a partida salva ' +
      'neste navegador serão removidas.',
      async () => {
        if (!(await clearFinishedGames()) || !clearGameStats()) {
          alert('Não foi possível limpar as estatísticas.');
          return;
        }
        
        try {
          await clearSavedGame();
          window.location.reload();
        } catch (error) {
          console.error('Erro ao limpar os dados:', error);
          alert('Erro ao remover o salvamento da partida.');
        }
      }
    );
  });
  
  // Exibe as partidas finalizadas (arquivadas/importadas)
  function renderFinishedGames() {
    if (!finishedList) return;
    
    const imported = selectedMode === 'imported';
    
    document.querySelector('.finished-games-section h3').textContent =
      imported ? 'PARTIDAS IMPORTADAS' : 'PARTIDAS ENCERRADAS';
    
    finishedList.replaceChildren();
    const games = getFinishedGames().filter(game => game.mode === selectedMode || (selectedMode === 'pvp' && game.mode === 'online'));
    if (!games.length) {
      const empty = document.createElement('p');
      empty.textContent = imported ?
        'Nenhuma partida importada.' :
        'Nenhuma partida encerrada arquivada neste modo.';
      finishedList.append(empty);
      return;
    }
    games.forEach(game => {
      const row = document.createElement('div');
      row.className = 'finished-game-row';
      const label = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = `${(game.mode === 'imported' || game.mode === 'online') ? `${game.white ?? 'Brancas'} × ${game.black ?? 'Pretas'} • ` : ''}${game.result} • ${game.variant === 'chess960' ? 'Chess960' : 'Clássico'}`;
      if (game.importFormat === 'FEN') title.textContent = `Posição FEN • ${game.variant === 'chess960' ? 'Chess960' : 'Clássico'}`;
      const date = document.createElement('small');
      date.textContent = ` ${new Date(game.endedAt).toLocaleString('pt-BR')} • ${game.moveCount ?? game.finalState?.moveHistory?.length ?? 0} lances`;
      label.append(title, date);
      const view = document.createElement('button');
      view.type = 'button';
      view.innerHTML = '<i class="fa-solid fa-eye" aria-hidden="true"></i> REVER';
      view.setAttribute('aria-label', 'Rever partida');
      view.addEventListener('click', () => {
        panel.hidden = true;
        form.hidden = false;
        openBtn.hidden = false;
        menuPanel.classList.remove('stats-open');
        document.dispatchEvent(new CustomEvent('chess:open-finished-game', { detail: { id: game.id } }));
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i> EXCLUIR';
      remove.setAttribute('aria-label', 'Excluir partida');
      remove.addEventListener('click', () => openStatsConfirm(
        'EXCLUIR PARTIDA?', 'Esta partida arquivada será excluída. Os totais das estatísticas não serão alterados.',
        async () => {
          if (await deleteFinishedGame(game.id)) renderFinishedGames();
          else alert('Não foi possível excluir.');
        }
      ));
      row.append(label, view, remove);
      finishedList.append(row);
    });
  }
  
  document.addEventListener('chess:finished-games-updated', () => {
    if (!panel.hidden) renderFinishedGames();
  });
  
  // Exibe o menu de estatísticas
  function renderStats() {
    const imported = selectedMode === 'imported';
    document.querySelector('.stats-grid').hidden = imported;
    document.getElementById('stats-rate').parentElement.hidden = imported;
    const stats = getGameStats();
    const data = stats?.[selectedMode] ?? (selectedMode === 'computer' ? { played: 0, wins: 0, losses: 0, draws: 0 } : { played: 0, whiteWins: 0, blackWins: 0, draws: 0 });
    
    const isComputer = selectedMode === 'computer';
    const wins = isComputer ? data.wins : data.whiteWins;
    const losses = isComputer ? data.losses : data.blackWins;
    
    document.getElementById('stats-played').textContent = data.played;
    document.getElementById('stats-wins').textContent = wins;
    document.getElementById('stats-losses').textContent = losses;
    document.getElementById('stats-draws').textContent = data.draws;
    
    document.getElementById('stats-wins-label').firstChild.textContent =
      isComputer ? 'Vitórias ' : 'Vitórias brancas ';
    
    document.getElementById('stats-losses-label').firstChild.textContent =
      isComputer ? 'Derrotas ' : 'Vitórias pretas ';
    
    const rate = data.played ?
      (wins / data.played * 100).toFixed(1) :
      '0';
    
    document.getElementById('stats-rate').textContent = `${rate}%`;
    
    renderFinishedGames();
    tabs.forEach(tab => {
      tab.classList.toggle('active', tab.dataset.mode === selectedMode);
    });
  }
  
  openBtn.addEventListener('click', () => {
    renderStats();
    
    form.hidden = true;
    openBtn.hidden = true;
    panel.hidden = false;
    
    menuPanel.classList.add('stats-open');
  });
  
  closeBtn.addEventListener('click', () => {
    panel.hidden = true;
    form.hidden = false;
    openBtn.hidden = false;
    
    menuPanel.classList.remove('stats-open');
  });
  
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      selectedMode = tab.dataset.mode;
      renderStats();
    });
  });
}