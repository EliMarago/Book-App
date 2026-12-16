import type { Book, BookStatus } from '@/lib/supabase';

export interface ParsedGoodreadsBook {
  title: string;
  author: string;
  rating: number;
  status: BookStatus;
  read_at: string | null;
  pages: number | null;
  notes: string | null;
}

/**
 * Parser CSV compatibile RFC-4180 (supporta campi tra virgolette, virgole e a capo interni).
 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  // Rimuove eventuale BOM UTF-8 iniziale
  const cleanText = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (cleanText[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function parseGoodreadsDate(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Goodreads usa "YYYY/MM/DD" (es. "2025/08/14")
  const normalized = trimmed.replace(/\//g, '-');
  const d = new Date(`${normalized}T12:00:00`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function mapGoodreadsShelf(shelfRaw: string, allShelvesRaw: string): BookStatus {
  const shelf = shelfRaw.trim().toLowerCase();
  const all = allShelvesRaw.toLowerCase();
  if (shelf === 'read') return 'completed';
  if (shelf === 'currently-reading') return 'reading';
  if (shelf === 'to-read') return 'want';
  if (shelf.includes('dnf') || shelf.includes('did-not-finish') || shelf.includes('abbandonat') || all.includes('dnf')) {
    return 'dnf';
  }
  return 'want';
}

/**
 * Converte il file CSV esportato da Goodreads (o un CSV compatibile con colonne Titolo/Autore)
 * in una lista di libri pronta per l'importazione.
 */
export function parseGoodreadsCsv(csvText: string): ParsedGoodreadsBook[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => {
    for (const n of names) {
      const idx = header.indexOf(n.toLowerCase());
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const titleIdx = col('title', 'titolo');
  const authorIdx = col('author', 'autore');
  const ratingIdx = col('my rating', 'rating', 'voto');
  const pagesIdx = col('number of pages', 'pages', 'pagine');
  const dateReadIdx = col('date read', 'data lettura', 'read_at');
  const shelfIdx = col('exclusive shelf', 'stato', 'status');
  const bookshelvesIdx = col('bookshelves');
  const reviewIdx = col('my review', 'recensione', 'note');

  if (titleIdx < 0) return [];

  const result: ParsedGoodreadsBook[] = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const title = (r[titleIdx] || '').trim();
    if (!title) continue;
    const author = authorIdx >= 0 ? (r[authorIdx] || '').trim() || 'Autore sconosciuto' : 'Autore sconosciuto';

    const rawRating = ratingIdx >= 0 ? parseFloat((r[ratingIdx] || '').replace(',', '.')) : 0;
    const rating = !isNaN(rawRating) && rawRating > 0 && rawRating <= 5 ? Math.round(rawRating * 2) / 2 : 0;

    const rawPages = pagesIdx >= 0 ? parseInt(r[pagesIdx] || '', 10) : NaN;
    const pages = !isNaN(rawPages) && rawPages > 0 ? rawPages : null;

    const shelfRaw = shelfIdx >= 0 ? r[shelfIdx] || '' : '';
    const allShelvesRaw = bookshelvesIdx >= 0 ? r[bookshelvesIdx] || '' : '';
    let status: BookStatus = shelfRaw
      ? mapGoodreadsShelf(shelfRaw, allShelvesRaw)
      : rating > 0
        ? 'completed'
        : 'want';
    // Supporta anche i valori in italiano dal nostro CSV esportato
    const lowerShelf = shelfRaw.trim().toLowerCase();
    if (lowerShelf === 'completato' || lowerShelf === 'letto') status = 'completed';
    else if (lowerShelf === 'in lettura') status = 'reading';
    else if (lowerShelf === 'da leggere') status = 'want';
    else if (lowerShelf === 'abbandonato' || lowerShelf === 'dnf') status = 'dnf';

    const read_at = status === 'completed' ? parseGoodreadsDate(dateReadIdx >= 0 ? r[dateReadIdx] : '') : null;

    const rawReview = reviewIdx >= 0 ? (r[reviewIdx] || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim() : '';
    const notes = rawReview.length > 0 ? rawReview : null;

    result.push({ title, author, rating, status, read_at, pages, notes });
  }

  return result;
}

function escapeCsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const STATUS_LABELS_IT: Record<BookStatus, string> = {
  completed: 'Completato',
  reading: 'In lettura',
  want: 'Da leggere',
  dnf: 'Abbandonato',
};

/**
 * Genera un file CSV UTF-8 (con BOM per apertura perfetta in Excel / Google Fogli).
 */
export function buildBooksCsv(books: Book[]): string {
  const headers = [
    'Titolo',
    'Autore',
    'Stato',
    'Voto',
    'Pagine',
    'Data Lettura',
    'Riletture',
    'Tag',
    'Motivo Abbandono',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  for (const b of books) {
    const readDate = b.read_at
      ? (() => {
          const d = new Date(b.read_at);
          return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
        })()
      : '';
    const rereadsCount = b.rereads?.length ?? 0;
    const tagsStr = (b.tags || []).join('; ');

    lines.push(
      [
        b.title,
        b.author,
        STATUS_LABELS_IT[b.status] ?? b.status,
        b.rating > 0 ? b.rating : '',
        b.pages || '',
        readDate,
        rereadsCount > 0 ? rereadsCount : '',
        tagsStr,
        b.dnf_reason || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return '\uFEFF' + lines.join('\r\n');
}
