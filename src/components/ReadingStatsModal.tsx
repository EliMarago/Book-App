import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  BarChart3,
  BookCheck,
  Layers,
  Star,
  Calendar,
  BookOpen,
  Sparkles,
  RotateCw,
  Ban,
  ArrowUpRight,
  ArrowDownRight,
} from 'lucide-react';
import type { Book } from '@/lib/supabase';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { CoverImage } from './CoverImage';

interface ReadingStatsModalProps {
  books: Book[];
  onInspectBook?: (book: Book) => void;
  onClose: () => void;
}

const MONTHS_SHORT = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
const MONTHS_FULL = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
];

function getReadYear(book: Book): string | null {
  if (!book.read_at) return null;
  const d = new Date(book.read_at);
  return isNaN(d.getTime()) ? null : String(d.getFullYear());
}

export function ReadingStatsModal({ books, onInspectBook, onClose }: ReadingStatsModalProps) {
  useBodyScrollLock();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const completedAll = useMemo(() => books.filter((b) => b.status === 'completed'), [books]);
  const dnfCount = useMemo(() => books.filter((b) => b.status === 'dnf').length, [books]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const b of completedAll) {
      const y = getReadYear(b);
      if (y) set.add(y);
      for (const rr of b.rereads || []) {
        const d = new Date(rr);
        if (!isNaN(d.getTime())) set.add(String(d.getFullYear()));
      }
    }
    return Array.from(set).sort((a, b) => Number(b) - Number(a));
  }, [completedAll]);

  const currentYearStr = String(new Date().getFullYear());
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    availableYears.includes(currentYearStr) ? currentYearStr : availableYears[0] ?? 'all'
  );

  const scopedCompleted = useMemo(() => {
    if (selectedYear === 'all') return completedAll;
    return completedAll.filter((b) => getReadYear(b) === selectedYear);
  }, [completedAll, selectedYear]);

  // Riletture completate nell'anno selezionato (o in totale)
  const rereadsInScope = useMemo(() => {
    let count = 0;
    for (const b of completedAll) {
      for (const rr of b.rereads || []) {
        if (selectedYear === 'all') {
          count += 1;
        } else {
          const d = new Date(rr);
          if (!isNaN(d.getTime()) && String(d.getFullYear()) === selectedYear) {
            count += 1;
          }
        }
      }
    }
    return count;
  }, [completedAll, selectedYear]);

  const stats = useMemo(() => {
    const totalBooks = scopedCompleted.length;
    const totalPages = scopedCompleted.reduce((acc, b) => acc + (b.pages || 0), 0);
    const booksWithPages = scopedCompleted.filter((b) => b.pages && b.pages > 0);
    const avgPages = booksWithPages.length > 0 ? Math.round(totalPages / booksWithPages.length) : 0;

    const rated = scopedCompleted.filter((b) => b.rating > 0);
    const avgRating =
      rated.length > 0
        ? (rated.reduce((acc, b) => acc + b.rating, 0) / rated.length).toFixed(1)
        : null;
    const fiveStarCount = scopedCompleted.filter((b) => b.rating === 5).length;

    // Distribuzione voti (raggruppati per stella intera 5..1)
    const ratingBuckets = [5, 4, 3, 2, 1].map((star) => {
      const count = rated.filter((b) => Math.round(b.rating) === star).length;
      return {
        star,
        count,
        pct: rated.length > 0 ? Math.round((count / rated.length) * 100) : 0,
      };
    });

    // Distribuzione mensile (12 mesi)
    const monthly = new Array<number>(12).fill(0);
    for (const b of scopedCompleted) {
      if (!b.read_at) continue;
      const d = new Date(b.read_at);
      if (!isNaN(d.getTime())) {
        monthly[d.getMonth()] += 1;
      }
    }
    const maxMonthly = Math.max(1, ...monthly);
    let bestMonthIdx = -1;
    let bestMonthCount = 0;
    monthly.forEach((c, idx) => {
      if (c > bestMonthCount) {
        bestMonthCount = c;
        bestMonthIdx = idx;
      }
    });

    // Top autori
    const authorMap = new Map<string, { count: number; ratingSum: number; ratedCount: number }>();
    for (const b of scopedCompleted) {
      const a = b.author?.trim();
      if (!a) continue;
      const entry = authorMap.get(a) || { count: 0, ratingSum: 0, ratedCount: 0 };
      entry.count += 1;
      if (b.rating > 0) {
        entry.ratingSum += b.rating;
        entry.ratedCount += 1;
      }
      authorMap.set(a, entry);
    }
    const topAuthors = Array.from(authorMap.entries())
      .map(([author, v]) => ({
        author,
        count: v.count,
        avg: v.ratedCount > 0 ? (v.ratingSum / v.ratedCount).toFixed(1) : null,
      }))
      .sort((a, b) => b.count - a.count || Number(b.avg || 0) - Number(a.avg || 0))
      .slice(0, 5);

    // Top tag / trope
    const tagMap = new Map<string, number>();
    for (const b of scopedCompleted) {
      for (const t of b.tags || []) {
        const clean = t.trim();
        if (!clean) continue;
        tagMap.set(clean, (tagMap.get(clean) || 0) + 1);
      }
    }
    const topTags = Array.from(tagMap.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    // Libro più lungo e più corto
    let longestBook: Book | null = null;
    let shortestBook: Book | null = null;
    for (const b of booksWithPages) {
      if (!longestBook || (b.pages || 0) > (longestBook.pages || 0)) longestBook = b;
      if (!shortestBook || (b.pages || 0) < (shortestBook.pages || 0)) shortestBook = b;
    }
    if (longestBook && shortestBook && longestBook.id === shortestBook.id) {
      shortestBook = null;
    }

    return {
      totalBooks,
      totalPages,
      avgPages,
      avgRating,
      fiveStarCount,
      ratingBuckets,
      monthly,
      maxMonthly,
      bestMonthIdx,
      bestMonthCount,
      topAuthors,
      topTags,
      longestBook,
      shortestBook,
    };
  }, [scopedCompleted]);

  const titleLabel =
    selectedYear === 'all' ? 'Riepilogo Completo' : `Riepilogo del ${selectedYear}`;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Statistiche e Riepilogo di Lettura"
      className="fixed inset-0 z-50 bg-stone-950/80 light:bg-stone-900/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl h-[93dvh] sm:h-auto sm:max-h-[88dvh] bg-stone-900 light:bg-white border-t sm:border border-stone-800 light:border-stone-200 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden modal-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Intestazione */}
        <div className="px-4 pt-3 pb-3.5 sm:px-6 sm:py-4 border-b border-stone-800 light:border-stone-200 shrink-0 space-y-3">
          <div className="w-10 h-1 rounded-full bg-stone-700 light:bg-stone-300 mx-auto sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl accent-badge border flex items-center justify-center shrink-0">
                <BarChart3 size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-lg sm:text-xl font-bold text-stone-100 light:text-stone-950 leading-tight truncate">
                  {titleLabel}
                </h2>
                <p className="text-xs text-stone-400 light:text-stone-500">
                  Le tue statistiche e i record di lettura
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-stone-800 light:bg-stone-100 border border-stone-700 light:border-stone-300 flex items-center justify-center text-stone-200 light:text-stone-700 cursor-pointer shrink-0 active:scale-95"
              aria-label="Chiudi statistiche"
            >
              <X size={17} />
            </button>
          </div>

          {/* Selettore Anno */}
          {availableYears.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {availableYears.map((yr) => {
                const active = selectedYear === yr;
                return (
                  <button
                    key={yr}
                    type="button"
                    onClick={() => setSelectedYear(yr)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer whitespace-nowrap tabular-nums ${
                      active
                        ? 'accent-pill-active shadow-xs'
                        : 'bg-stone-850 light:bg-stone-100 text-stone-300 light:text-stone-700 border-stone-750 light:border-stone-200 hover:text-stone-100'
                    }`}
                  >
                    {yr}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSelectedYear('all')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                  selectedYear === 'all'
                    ? 'accent-pill-active shadow-xs'
                    : 'bg-stone-850 light:bg-stone-100 text-stone-300 light:text-stone-700 border-stone-750 light:border-stone-200 hover:text-stone-100'
                }`}
              >
                Tutti gli anni
              </button>
            </div>
          )}
        </div>

        {/* Corpo scorrevole */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 scrollbar-thin">
          {stats.totalBooks === 0 ? (
            <div className="py-14 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl accent-badge border flex items-center justify-center mx-auto">
                <Sparkles size={22} />
              </div>
              <p className="font-serif text-base font-bold text-stone-100 light:text-stone-900">
                Nessun libro completato {selectedYear !== 'all' ? `nel ${selectedYear}` : 'ancora'}
              </p>
              <p className="text-xs text-stone-400 light:text-stone-500 max-w-xs mx-auto">
                Completa un libro per vedere qui il tuo riepilogo annuale, i record e i tuoi autori preferiti.
              </p>
            </div>
          ) : (
            <>
              {/* 4 KPI principali */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3.5 rounded-2xl bg-stone-850/80 light:bg-stone-50 border border-stone-800 light:border-stone-200/90">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-400 light:text-stone-500">
                    <BookCheck size={13} className="text-emerald-400 light:text-emerald-600" />
                    <span>Libri letti</span>
                  </div>
                  <div className="mt-1 font-serif text-2xl font-bold text-stone-100 light:text-stone-950 tabular-nums">
                    {stats.totalBooks}
                  </div>
                  {rereadsInScope > 0 && (
                    <div className="mt-0.5 text-[11px] accent-ink font-medium inline-flex items-center gap-1 tabular-nums">
                      <RotateCw size={10} />
                      <span>+{rereadsInScope} {rereadsInScope === 1 ? 'rilettura' : 'riletture'}</span>
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-2xl bg-stone-850/80 light:bg-stone-50 border border-stone-800 light:border-stone-200/90">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-400 light:text-stone-500">
                    <Layers size={13} className="accent-ink" />
                    <span>Pagine lette</span>
                  </div>
                  <div className="mt-1 font-serif text-2xl font-bold text-stone-100 light:text-stone-950 tabular-nums">
                    {stats.totalPages.toLocaleString('it-IT')}
                  </div>
                  {stats.avgPages > 0 && (
                    <div className="mt-0.5 text-[11px] text-stone-400 light:text-stone-500 tabular-nums">
                      ~{stats.avgPages} pag./libro
                    </div>
                  )}
                </div>

                <div className="p-3.5 rounded-2xl bg-stone-850/80 light:bg-stone-50 border border-stone-800 light:border-stone-200/90">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-400 light:text-stone-500">
                    <Star size={13} className="fill-amber-400 text-amber-400" />
                    <span>Voto medio</span>
                  </div>
                  <div className="mt-1 font-serif text-2xl font-bold text-stone-100 light:text-stone-950 tabular-nums">
                    {stats.avgRating ?? '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-amber-300 light:text-amber-700 font-medium tabular-nums">
                    {stats.fiveStarCount} da 5 stelle
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-stone-850/80 light:bg-stone-50 border border-stone-800 light:border-stone-200/90">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-stone-400 light:text-stone-500">
                    <Calendar size={13} className="text-sky-400 light:text-sky-600" />
                    <span>Mese record</span>
                  </div>
                  <div className="mt-1 font-serif text-xl font-bold text-stone-100 light:text-stone-950 truncate">
                    {stats.bestMonthIdx >= 0 ? MONTHS_FULL[stats.bestMonthIdx] : '—'}
                  </div>
                  {stats.bestMonthCount > 0 && (
                    <div className="mt-0.5 text-[11px] text-stone-400 light:text-stone-500 tabular-nums">
                      {stats.bestMonthCount} {stats.bestMonthCount === 1 ? 'libro' : 'libri'}
                    </div>
                  )}
                </div>
              </div>

              {/* Grafico mensile (12 mesi) */}
              {selectedYear !== 'all' && (
                <div className="p-4 rounded-2xl bg-stone-850/60 light:bg-stone-50/80 border border-stone-800 light:border-stone-200/90 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-stone-300 light:text-stone-700">
                      Ritmo mensile {selectedYear}
                    </h3>
                    <span className="text-[11px] text-stone-400 light:text-stone-500 tabular-nums">
                      Max: {stats.bestMonthCount} {stats.bestMonthCount === 1 ? 'libro' : 'libri'}
                    </span>
                  </div>
                  <div className="grid grid-cols-12 gap-1.5 items-end h-28 pt-2">
                    {stats.monthly.map((count, idx) => {
                      const heightPct = count > 0 ? Math.max(16, Math.round((count / stats.maxMonthly) * 100)) : 4;
                      const isPeak = idx === stats.bestMonthIdx && count > 0;
                      return (
                        <div key={idx} className="flex flex-col items-center gap-1 h-full justify-end">
                          <span className="text-[10px] font-bold tabular-nums text-stone-300 light:text-stone-700 leading-none">
                            {count > 0 ? count : ''}
                          </span>
                          <div className="w-full flex-1 flex items-end">
                            <div
                              style={{ height: `${heightPct}%` }}
                              className={`w-full rounded-t-md transition-all ${
                                count === 0
                                  ? 'bg-stone-800/60 light:bg-stone-200/80'
                                  : isPeak
                                    ? 'btn-amber'
                                    : 'bg-emerald-500/75 light:bg-emerald-500'
                              }`}
                              title={`${MONTHS_FULL[idx]}: ${count} ${count === 1 ? 'libro' : 'libri'}`}
                            />
                          </div>
                          <span className="text-[10px] text-stone-400 light:text-stone-500 font-medium">
                            {MONTHS_SHORT[idx]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Distribuzione voti + Top Autori */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Distribuzione voti */}
                <div className="p-4 rounded-2xl bg-stone-850/60 light:bg-stone-50/80 border border-stone-800 light:border-stone-200/90 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-300 light:text-stone-700">
                    Distribuzione voti
                  </h3>
                  <div className="space-y-2">
                    {stats.ratingBuckets.map(({ star, count, pct }) => (
                      <div key={star} className="flex items-center gap-2 text-xs">
                        <span className="w-8 inline-flex items-center gap-0.5 font-semibold text-amber-400 light:text-amber-600 tabular-nums shrink-0">
                          <span>{star}</span>
                          <Star size={11} className="fill-current" />
                        </span>
                        <div className="flex-1 h-2 rounded-full bg-stone-800 light:bg-stone-200 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-12 text-right text-[11px] text-stone-400 light:text-stone-600 tabular-nums shrink-0">
                          {count} ({pct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top Autori */}
                <div className="p-4 rounded-2xl bg-stone-850/60 light:bg-stone-50/80 border border-stone-800 light:border-stone-200/90 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-300 light:text-stone-700">
                    Autori più letti
                  </h3>
                  {stats.topAuthors.length === 0 ? (
                    <p className="text-xs text-stone-400 light:text-stone-500">Nessun dato disponibile.</p>
                  ) : (
                    <div className="space-y-2">
                      {stats.topAuthors.map((item, idx) => (
                        <div key={item.author} className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-5 h-5 rounded-md bg-stone-800 light:bg-stone-200/80 text-[11px] font-bold text-stone-300 light:text-stone-700 flex items-center justify-center shrink-0 tabular-nums">
                              {idx + 1}
                            </span>
                            <span className="font-medium text-stone-100 light:text-stone-900 truncate">
                              {item.author}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums">
                            <span className="text-stone-400 light:text-stone-600 font-semibold">
                              {item.count} {item.count === 1 ? 'libro' : 'libri'}
                            </span>
                            {item.avg && (
                              <span className="inline-flex items-center gap-0.5 text-amber-400 light:text-amber-600 font-semibold">
                                <Star size={10} className="fill-current" />
                                {item.avg}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Trope & Tag più ricorrenti */}
              {stats.topTags.length > 0 && (
                <div className="p-4 rounded-2xl bg-stone-850/60 light:bg-stone-50/80 border border-stone-800 light:border-stone-200/90 space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-300 light:text-stone-700">
                    Tag e Trope preferiti
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {stats.topTags.map(({ tag, count }) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium accent-badge border"
                      >
                        <span>{tag}</span>
                        <span className="text-[11px] font-bold tabular-nums opacity-80">{count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Libro più lungo & più corto */}
              {(stats.longestBook || stats.shortestBook) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    stats.longestBook
                      ? {
                          label: 'Libro più lungo',
                          book: stats.longestBook,
                          Icon: ArrowUpRight,
                        }
                      : null,
                    stats.shortestBook
                      ? {
                          label: 'Libro più corto',
                          book: stats.shortestBook,
                          Icon: ArrowDownRight,
                        }
                      : null,
                  ]
                    .filter((x): x is NonNullable<typeof x> => Boolean(x))
                    .map(({ label, book, Icon }) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => {
                          onClose();
                          onInspectBook?.(book);
                        }}
                        className="p-3 rounded-2xl bg-stone-850/70 light:bg-stone-50 border border-stone-800 light:border-stone-200 hover:border-stone-600 light:hover:border-stone-300 flex items-center gap-3 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-11 aspect-[2/3] rounded-md overflow-hidden bg-stone-800 light:bg-stone-200 shrink-0 shadow-sm">
                          {book.cover_url ? (
                            <CoverImage
                              src={book.cover_url}
                              alt={book.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-stone-500">
                              <BookOpen size={14} />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-stone-400 light:text-stone-500">
                            <Icon size={12} className="accent-ink" />
                            <span>{label}</span>
                          </div>
                          <div className="font-serif text-sm font-bold text-stone-100 light:text-stone-900 truncate mt-0.5">
                            {book.title}
                          </div>
                          <div className="text-xs text-stone-400 light:text-stone-600 tabular-nums">
                            {book.pages?.toLocaleString('it-IT')} pagine
                          </div>
                        </div>
                      </button>
                    ))}
                </div>
              )}

              {/* Riepilogo Abbandonati se presenti */}
              {dnfCount > 0 && (
                <div className="flex items-center gap-3 flex-wrap text-xs text-stone-400 light:text-stone-600 pt-1">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-850 light:bg-stone-100 border border-stone-800 light:border-stone-200">
                    <Ban size={12} className="text-rose-400 light:text-rose-600" />
                    <span>{dnfCount} {dnfCount === 1 ? 'abbandonato' : 'abbandonati'} (DNF)</span>
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
