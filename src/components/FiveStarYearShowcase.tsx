import { useMemo } from 'react';
import { BookMarked, Crown } from 'lucide-react';
import type { Book } from '@/lib/supabase';
import { CoverImage } from './CoverImage';

interface FiveStarYearShowcaseProps {
  /** Tutti i libri completati (filtrati da eventuale ricerca) */
  books: Book[];
  /** Anno selezionato nel filtro principale ('all' oppure '2026', '2025', ...) */
  selectedYear: string;
  onInspect?: (book: Book) => void;
}

function getBookYear(book: Book): string {
  if (!book.read_at) return 'Senza data';
  const d = new Date(book.read_at);
  return isNaN(d.getTime()) ? 'Senza data' : String(d.getFullYear());
}

/**
 * Vetrina dei libri da 5 stelle.
 * Unico punto d'accesso nelle Schede: segue sempre il filtro anno principale.
 * Intestazione in alto; su desktop adatta griglia e centratura al numero di libri
 * per evitare spazio vuoto sbilanciato a destra.
 */
export function FiveStarYearShowcase({ books, selectedYear, onInspect }: FiveStarYearShowcaseProps) {
  const visibleBooks = useMemo(
    () =>
      books
        .filter((b) => b.rating === 5 && (selectedYear === 'all' || getBookYear(b) === selectedYear))
        .sort((a, b) => {
          const da = a.read_at ? new Date(a.read_at).getTime() : 0;
          const db = b.read_at ? new Date(b.read_at).getTime() : 0;
          return db - da;
        }),
    [books, selectedYear]
  );

  // Nessun 5 stelle nella selezione: la vetrina non occupa spazio
  if (visibleBooks.length === 0) return null;

  const count = visibleBooks.length;
  // Mobile: fino a 4 libri griglia fissa senza scroll; da 5 in su riga scorrevole
  const fitsWithoutScroll = count <= 4;
  // Desktop: fino a 5 libri fila centrata con copertine compatte; da 6 in su griglia a 6 colonne
  const centerDesktopRow = count <= 5;
  const desktopGridClass =
    count >= 6
      ? 'sm:grid sm:grid-cols-5 lg:grid-cols-6 sm:gap-4'
      : count === 5
        ? 'sm:grid sm:grid-cols-5 sm:gap-4 lg:flex lg:justify-center lg:gap-7'
        : 'sm:flex sm:flex-wrap sm:justify-center sm:gap-4 md:gap-5 lg:gap-7';

  const headingTitle =
    selectedYear === 'all'
      ? 'I tuoi 5 stelle'
      : selectedYear === 'Senza data'
        ? 'I 5 stelle senza data'
        : `I 5 stelle del ${selectedYear}`;

  return (
    <section
      aria-label={headingTitle}
      className="rounded-2xl border border-amber-500/30 light:border-amber-300/90 bg-gradient-to-br from-amber-950/35 via-stone-900/95 to-stone-900 light:from-amber-50/95 light:via-white light:to-amber-50/40 p-3.5 sm:p-5 shadow-[0_12px_28px_-10px_rgba(0,0,0,0.5)] light:shadow-[0_8px_22px_-8px_rgba(146,64,14,0.14)]"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-amber-500/20 light:bg-amber-100 border border-amber-400/40 light:border-amber-300 flex items-center justify-center text-amber-300 light:text-amber-700 shrink-0">
          <Crown size={17} />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-serif text-[15px] sm:text-xl font-bold text-stone-100 light:text-stone-950 leading-tight truncate">
            {headingTitle}
          </h3>
          <p className="text-[11px] sm:text-xs text-amber-200/80 light:text-amber-950/75 tabular-nums">
            {count} {count === 1 ? 'libro valutato' : 'libri valutati'} con 5 stelle
          </p>
        </div>
      </div>

      {/*
        Mobile: fino a 4 libri griglia fissa; oltre i 4 riga scorrevole.
        Desktop: 1–4 libri centrati con proporzioni equilibrate; 5–6+ griglia piena.
      */}
      <div
        className={`mt-3 sm:mt-4 gap-2.5 sm:overflow-visible ${desktopGridClass} ${
          fitsWithoutScroll
            ? 'grid grid-cols-4'
            : 'flex overflow-x-auto snap-x snap-mandatory no-scrollbar'
        }`}
      >
        {visibleBooks.map((book, idx) => (
          <button
            key={book.id}
            type="button"
            onClick={() => onInspect?.(book)}
            className={`group min-w-0 flex flex-col text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-lg ${
              centerDesktopRow
                ? count === 5
                  ? 'shrink-0 snap-start w-[calc((100%_-_40px)/4.35)] sm:w-auto lg:w-[158px] lg:shrink-0'
                  : 'sm:w-[126px] md:w-[142px] lg:w-[158px] sm:shrink-0'
                : 'shrink-0 snap-start w-[calc((100%_-_40px)/4.35)] sm:w-auto'
            }`}
            title={`${book.title} — ${book.author}`}
          >
            <div className="relative w-full aspect-[2/3] rounded-md overflow-hidden bg-stone-850 light:bg-stone-100 ring-1 ring-black/20 light:ring-black/10 shadow-[0_6px_14px_-4px_rgba(0,0,0,0.55)] light:shadow-[0_5px_12px_-4px_rgba(120,60,15,0.24)] transition-transform duration-200 sm:group-hover:-translate-y-1">
              {book.cover_url ? (
                <CoverImage
                  src={book.cover_url}
                  alt={`Copertina di ${book.title}`}
                  priority={idx < 6}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center bg-gradient-to-br from-amber-950/80 to-stone-900 light:from-amber-100 light:to-stone-100">
                  <BookMarked size={18} className="text-amber-400 light:text-amber-700 mb-1" />
                  <span className="font-serif text-[10.5px] font-semibold text-amber-100 light:text-stone-900 line-clamp-3 leading-tight">
                    {book.title}
                  </span>
                </div>
              )}
            </div>
            <span className="mt-1.5 font-serif font-semibold text-[12px] sm:text-[13px] text-stone-100 light:text-stone-950 leading-tight line-clamp-2 group-hover:text-amber-300 light:group-hover:text-amber-800 transition-colors">
              {book.title}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
