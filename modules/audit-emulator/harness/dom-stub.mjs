// DOM mínimo por cliente, sem reproduzir a lógica do lobby.

function makeElement(tag = 'div') {
  const listeners = new Map();
  return {
    tagName: tag,
    value: '', checked: false, disabled: false, textContent: '', hidden: false,
    style: {}, dataset: {},
    setCustomValidity() {}, reportValidity() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type);
      if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); }
    },
    dispatch(type, event = {}) {
      for (const fn of listeners.get(type) || []) fn(event);
    },
    click() { this.dispatch('click', { preventDefault() {} }); },
    remove() {},
    appendChild() {},
    select() {}
  };
}

function makeRadioGroup(name, options) {
  // Inputs usam value e dataset.increment em ms, como no lobby real.
  return options.map(opt => {
    const el = makeElement('input');
    el.name = name;
    el.type = 'radio';
    el.value = String(opt.value);
    el.checked = Boolean(opt.checked);
    if (opt.increment !== undefined) el.dataset.increment = String(opt.increment);
    return el;
  });
}

function makeMemoryStorage() {
  const store = new Map();
  return {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); }
  };
}

// Tempo e variante usam os rádios lidos pelo lobby real.
export function createStubEnvironment({
  playerName = 'auditoria',
  // Preserva o formato de tempo lido pelo lobby real.
  initialTime = 600000,
  incrementTime = 0,
  variantValue = 'classic'
} = {}) {
  const elements = new Map();
  const byId = id => {
    if (!elements.has(id)) elements.set(id, makeElement());
    return elements.get(id);
  };

  const timeControlOptions = [
    { value: 60000, increment: 0 }, { value: 180000, increment: 0 }, { value: 300000, increment: 0 },
    { value: 600000, increment: 0 }, { value: 600000, increment: 5000 }, { value: 900000, increment: 10000 }
  ];
  const matchIdx = timeControlOptions.findIndex(o => o.value === initialTime && o.increment === incrementTime);
  if (matchIdx === -1) timeControlOptions.push({ value: initialTime, increment: incrementTime });
  const selectedIdx = matchIdx === -1 ? timeControlOptions.length - 1 : matchIdx;

  const colorInputs = makeRadioGroup('online-color', [{ value: 'random', checked: true }, { value: 'white' }, { value: 'black' }]);
  const timeInputs = makeRadioGroup('game-time', timeControlOptions.map((o, i) => ({ ...o, checked: i === selectedIdx })));
  const variantInputs = makeRadioGroup('chess-variant', [
    { value: 'classic', checked: variantValue === 'classic' },
    { value: 'chess960', checked: variantValue === 'chess960' }
  ]);

  elements.set('online-player-name', Object.assign(makeElement(), { value: playerName }));
  elements.set('chess960-position', makeElement());
  elements.set('chess960-randomize', makeElement());

  const document = {
    getElementById: id => byId(id),
    querySelectorAll: selector => {
      if (selector === 'input[name="online-color"]') return colorInputs;
      if (selector === 'input[name="game-time"]') return timeInputs;
      if (selector === 'input[name="chess-variant"]') return variantInputs;
      return [];
    },
    querySelector: selector => {
      if (selector === 'input[name="game-time"]:checked') return timeInputs.find(i => i.checked) || null;
      if (selector === 'input[name="chess-variant"]:checked') return variantInputs.find(i => i.checked) || null;
      return null; // inclui 'input[name="game-mode"][value="pvp"]', fora do escopo desta auditoria
    },
    createElement: tag => makeElement(tag),
    body: { appendChild() {} },
    execCommand: () => false,
    dispatchEvent: () => {},
    addEventListener() {},
    removeEventListener() {}
  };

  globalThis.document = document;
  globalThis.sessionStorage = makeMemoryStorage();
  globalThis.localStorage = makeMemoryStorage();

  return {
    document,
    elements: {
      close: byId('close-online-lobby'),
      create: byId('create-online-room'),
      join: byId('join-online-room'),
      leave: byId('leave-online-room'),
      roomCodeInput: byId('online-room-code'),
      nameInput: byId('online-player-name'),
      status: byId('online-room-status'),
      current: byId('online-current-room'),
      colorInputs, timeInputs, variantInputs
    },
    setTimeControl(value, increment) { for (const i of timeInputs) i.checked = (i.value === String(value) && i.dataset.increment === String(increment)); },
    setVariant(value) { for (const i of variantInputs) i.checked = (i.value === value); },
    setColor(value) { for (const i of colorInputs) i.checked = (i.value === value); }
  };
}
