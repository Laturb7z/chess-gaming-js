// Code Made By Laturb7z (Vitor Almeida)

// Chess Gaming JS v1.1.1

const BOOK_PARTS = 6;
let bookPromise;

// Complemento da Ruy López com roque antecipado
const EARLY_CASTLING = [
  'r1bqkb1r/pppp1ppp/2n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 b kq',
  'r1bqkb1r/1ppp1ppp/p1n2n2/1B2p3/4P3/5N2/PPPP1PPP/RNBQ1RK1 w kq',
  'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 b kq',
  'r1bqkb1r/2pp1ppp/p1n2n2/1p2p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq',
  'r1bqkb1r/2pp1ppp/p1n2n2/1p2p3/4P3/1B3N2/PPPP1PPP/RNBQ1RK1 b kq'
];


const positionKey = fen => fen?.trim().split(/\s+/).slice(0, 3).join(' ');

// Carrega e consolida o livro de aberturas, evitando carregamentos repetidos
async function loadBook() {
  bookPromise ??= Promise.all(Array.from({ length: BOOK_PARTS }, (_, index) =>
    fetch(new URL(`../../../assets/openings/openings-${index + 1}.json`, import.meta.url))
      .then(response => {
        if (!response.ok) throw new Error(`Falha ao carregar openings-${index + 1}.json (HTTP ${response.status}).`);
        return response.json();
      })
  )).then(parts => {
    const transitions = new Set(parts.flat());
    for (let i = 1; i < EARLY_CASTLING.length; i++) {
      transitions.add(
        `${EARLY_CASTLING[i - 1]}|${EARLY_CASTLING[i]}`
      );
    }
    const destinations = new Set([...transitions].map(entry => entry.split('|')[1]));
    return { transitions, destinations };
  });
  return bookPromise;
}

// Consulta cada lance independentemente, inclusive em variantes experimentais
export async function getOpeningBookMoves(fens, variant) {
  const matches = new Set();
  if (variant === 'chess960' || !Array.isArray(fens) || fens.length < 2) return matches;
  try {
    const { transitions, destinations } = await loadBook();
    const seen = new Set([positionKey(fens[0])]);
    for (let i = 1; i < fens.length; i++) {
      const before = positionKey(fens[i - 1]);
      const after = positionKey(fens[i]);
      const fullmove = Number(fens[i - 1]?.trim().split(/\s+/)[5]);
      // Evita reclassificar repetições e limita o retorno ao livro à fase inicial
      if (before && after && before !== after && !seen.has(after) && fullmove <= 30 &&
        (transitions.has(`${before}|${after}`) || destinations.has(after))) {
        matches.add(i - 1);
      }
      seen.add(after);
    }
  } catch (error) {
    bookPromise = undefined;
    console.error('Erro ao carregar o livro de aberturas:', error);
  }
  return matches;
}
