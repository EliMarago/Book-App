import { lazy, memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  MoreHorizontal,
  X,
  Trash2,
  Loader2,
  StickyNote,
  BookMarked,
  BookOpen,
  Pencil,
  ImageOff,
  Flame,
  Sparkles,
  CheckCircle2,
  Clock,
  Ban,
  RotateCw,
} from 'lucide-react';
import type { Book, Note } from '@/lib/supabase';
import { supabase } from '@/lib/supabase';
import {
  syncBookDateToSupabase,
  syncBookReadPagesToSupabase,
  syncBookStartedReadingToSupabase,
  removeBookStartedReadingDate,
  formatReadingDuration,
  formatReadingStartDate,
  markLocalMutation,
} from '@/lib/bookDates';
import { StarRating } from './StarRating';
import { CoverImage } from './CoverImage';
import { FinishBookDialog } from './FinishBookDialog';
import { useToast } from './Toast';
import { useCoverProgressColors } from '@/hooks/useCoverProgressStyle';

const BookNotesModal = lazy(() =>
  import('./BookNotesModal').then((m) => ({ default: m.BookNotesModal }))
);

function BookCardComponent({
  book,
  onUpdate,
  onDelete,
  onEdit,
  onInspect,
  highlight = false,
  priorityRank,
  isDraggable = false,
}: {
  book: Book;
  onUpdate: (book: Book) => void;
  onDelete: (id: string) => void;
  onEdit: (book: Book) => void;
  onInspect?: (book: Book) => void;
  highlight?: boolean;
  priorityRank?: number;
  totalWantCount?: number;
  isDraggable?: boolean;
  onShiftPriority?: (direction: 'left' | 'right' | 'first') => void;
}) {
  const { toast } = useToast();
  const coverProgressColors = useCoverProgressColors(book.cover_url, book.status === 'reading');
  const [showNotesModal, setShowNotesModal] = useState(false);
  const [notes] = useState<Note[] | null>(null);
  const [notesCount, setNotesCount] = useState<number>(book.notes_count ?? 0);
  const [autoFetchingCover, setAutoFetchingCover] = useState(false);
  const [coverErrorUrl, setCoverErrorUrl] = useState<string | null>(null);
  const coverFailed = Boolean(book.cover_url && coverErrorUrl === book.cover_url);

  // Stato per l'aggiornamento rapido dell'avanzamento pagine
  const [editingProgress, setEditingProgress] = useState(false);
  const [progressInput, setProgressInput] = useState(
    book.read_pages !== undefined && book.read_pages !== null ? String(book.read_pages) : ''
  );
  const [savingProgress, setSavingProgress] = useState(false);

  // Menu "⋯" (Modifica / Elimina) della scheda In lettura
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (book.read_pages !== undefined && book.read_pages !== null) {
      setProgressInput(String(book.read_pages));
    }
  }, [book.read_pages]);

  // Sincronizza il conteggio con il libro passato come prop (es. da Dashboard o aggiornamenti genitore)
  useEffect(() => {
    if (book.notes_count !== undefined) {
      setNotesCount(book.notes_count);
    }
  }, [book.notes_count]);

  // Se notes_count non è definito e le note non sono ancora state caricate, carica il conteggio in background
  useEffect(() => {
    if (book.notes_count === undefined && notes === null) {
      supabase
        .from('notes')
        .select('id, content')
        .eq('book_id', book.id)
        .then(({ data }) => {
          if (data) {
            const count = data.filter((n) => !n.content.startsWith('__')).length;
            setNotesCount(count);
          }
        });
    }
  }, [book.id, book.notes_count, notes]);

  const displayCount = notes !== null ? notes.length : notesCount;

  const effectiveStartedAt = book.status === 'reading' ? (book.started_at || book.created_at) : null;
  const readingDurationShort = useMemo(
    () => (effectiveStartedAt ? formatReadingDuration(effectiveStartedAt, { short: true }) : null),
    [effectiveStartedAt]
  );
  const readingStartDateFormatted = useMemo(
    () => (effectiveStartedAt ? formatReadingStartDate(effectiveStartedAt) : null),
    [effectiveStartedAt]
  );

  const handleStatusChange = async (status: Book['status']) => {
    let newReadAt = book.read_at;
    let newReadPages = book.read_pages;
    let newStartedAt = book.started_at;

    if (status === 'completed') {
      if (!newReadAt) {
        newReadAt = new Date().toISOString();
        await syncBookDateToSupabase(book.id, newReadAt);
      }
      if (book.pages && (!newReadPages || newReadPages < book.pages)) {
        newReadPages = book.pages;
        await syncBookReadPagesToSupabase(book.id, newReadPages);
      }
      newStartedAt = null;
      removeBookStartedReadingDate(book.id);
    } else if (book.status === 'completed') {
      newReadAt = null;
      await syncBookDateToSupabase(book.id, null);
    }

    if (status === 'reading' && book.status !== 'reading') {
      newStartedAt = new Date().toISOString();
      await syncBookStartedReadingToSupabase(book.id, newStartedAt);
    } else if (status === 'want' && book.status === 'reading') {
      newStartedAt = null;
      removeBookStartedReadingDate(book.id);
    }

    const updatePayload: any = { status, read_at: newReadAt, updated_at: new Date().toISOString() };
    if (newReadPages !== undefined) updatePayload.read_pages = newReadPages;

    let res = await supabase
      .from('books')
      .update(updatePayload)
      .eq('id', book.id)
      .select()
      .single();

    if (res.error && (res.error.message?.includes('read_pages') || res.error.message?.includes('read_at'))) {
      res = await supabase
        .from('books')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', book.id)
        .select()
        .single();
    }

    if (res.data) onUpdate({ ...book, ...res.data, read_at: newReadAt, started_at: newStartedAt, read_pages: newReadPages, notes_count: displayCount });

    if (status === 'completed' && book.status !== 'completed') {
      toast({ message: `Hai completato "${book.title}"! 🎉`, type: 'success' });
    } else if (status === 'reading' && book.status !== 'reading') {
      const previousStatus = book.status;
      const previousStartedAt = book.started_at ?? null;
      toast({
        message: `Buona lettura con "${book.title}"! 📖`,
        type: 'success',
        duration: 6000,
        actionLabel: 'Annulla',
        onAction: async () => {
          // Ripristina lo stato precedente (es. "Da leggere") e toglie la data di inizio lettura
          markLocalMutation();
          if (previousStartedAt) {
            await syncBookStartedReadingToSupabase(book.id, previousStartedAt);
          } else {
            removeBookStartedReadingDate(book.id);
            await syncBookStartedReadingToSupabase(book.id, null);
          }
          const { data } = await supabase
            .from('books')
            .update({ status: previousStatus, updated_at: new Date().toISOString() })
            .eq('id', book.id)
            .select()
            .single();
          onUpdate({
            ...book,
            ...(data ?? {}),
            status: previousStatus,
            started_at: previousStartedAt,
            notes_count: displayCount,
          });
        },
      });
    }
  };

  const persistReadPages = async (value: number) => {
    setSavingProgress(true);
    try {
      // 1. Prova aggiornamento su Supabase
      const res = await supabase
        .from('books')
        .update({ read_pages: value, updated_at: new Date().toISOString() })
        .eq('id', book.id)
        .select()
        .single();

      // 2. Sincronizza su local storage e note di backup
      await syncBookReadPagesToSupabase(book.id, value);

      const updated = res.data ?? { ...book, read_pages: value };
      onUpdate({ ...book, ...updated, read_pages: value, read_at: book.read_at, notes_count: displayCount });
      setEditingProgress(false);
    } catch (err) {
      console.error('Errore salvataggio progresso:', err);
      toast({ message: 'Impossibile salvare il progresso. Riprova.', type: 'error' });
    } finally {
      setSavingProgress(false);
    }
  };

  const handleSaveProgress = async () => {
    const val = progressInput.trim() ? parseInt(progressInput.trim(), 10) : 0;
    const cleanVal = !isNaN(val) && val >= 0 ? val : 0;
    await persistReadPages(cleanVal);
  };

  // Avanzamento rapido: aggiunge N pagine senza superare il totale del libro
  const handleQuickAddPages = async (amount: number) => {
    const current = book.read_pages || 0;
    const max = book.pages && book.pages > 0 ? book.pages : Infinity;
    const next = Math.min(max, current + amount);
    if (next === current) return;
    await persistReadPages(next);
    if (Number.isFinite(max) && next >= max) {
      toast({
        message: 'Ultima pagina raggiunta! Premi "Finito" per completare il libro.',
        type: 'info',
      });
    }
  };

  const [showFinishDialog, setShowFinishDialog] = useState(false);

  /** Completa il libro; se `rating` > 0 salva anche il voto scelto nella finestra "Libro finito" */
  const handleMarkAsFinished = async (rating = 0) => {
    const finalPages = book.pages || book.read_pages || null;
    const readAtDate = new Date().toISOString();
    const existingStartedAt = book.started_at || book.created_at || null;

    await syncBookDateToSupabase(book.id, readAtDate);
    if (finalPages) {
      await syncBookReadPagesToSupabase(book.id, finalPages);
    }

    const updatePayload: any = {
      status: 'completed',
      read_at: readAtDate,
      updated_at: readAtDate,
    };
    if (finalPages) updatePayload.read_pages = finalPages;
    if (rating > 0) updatePayload.rating = rating;

    let res = await supabase
      .from('books')
      .update(updatePayload)
      .eq('id', book.id)
      .select()
      .single();

    if (res.error && (res.error.message?.includes('read_pages') || res.error.message?.includes('pages'))) {
      const { read_pages: _rp, ...fallback } = updatePayload;
      res = await supabase
        .from('books')
        .update(fallback)
        .eq('id', book.id)
        .select()
        .single();
    }

    const updated = res.data ?? {
      ...book,
      status: 'completed',
      read_at: readAtDate,
      started_at: existingStartedAt,
      read_pages: finalPages,
      updated_at: readAtDate,
    };

    onUpdate({
      ...book,
      ...updated,
      status: 'completed',
      read_at: readAtDate,
      started_at: existingStartedAt,
      read_pages: finalPages,
      ...(rating > 0 ? { rating } : {}),
      notes_count: displayCount,
    });

    toast({ message: `Hai completato "${book.title}"! 🎉`, type: 'success' });
  };

  const handleAutoFetchCover = async () => {
    setAutoFetchingCover(true);
    try {
      const { fetchBookCover } = await import('@/lib/bookCoverApi');
      const cover = await fetchBookCover(book.title, book.author);
      if (cover) {
        const { data: updated } = await supabase
          .from('books')
          .update({ cover_url: cover, updated_at: new Date().toISOString() })
          .eq('id', book.id)
          .select()
          .single();
        if (updated) onUpdate({ ...book, ...updated, read_at: book.read_at, notes_count: displayCount });
      }
    } catch (e) {
      console.error('Errore recupero copertina:', e);
    } finally {
      setAutoFetchingCover(false);
    }
  };

  const renderBottomBar = () =>
    book.status === 'reading' ? (
      /* In lettura: Scheda e Note come link discreti, senza pillole */
      <div className="flex items-center gap-4 text-xs font-medium">
        {onInspect && (
          <button
            type="button"
            onClick={() => onInspect(book)}
            className="inline-flex items-center gap-1.5 py-1 text-stone-400 light:text-stone-600 hover:text-stone-100 light:hover:text-stone-900 transition-colors cursor-pointer"
            title="Apri Scheda Libro e trama"
          >
            <BookOpen size={13} className="shrink-0" />
            <span>Scheda</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowNotesModal(true)}
          className={`inline-flex items-center gap-1.5 py-1 transition-colors cursor-pointer whitespace-nowrap ${displayCount > 0
              ? 'progress-box-ink hover:opacity-80'
              : 'text-stone-400 light:text-stone-600 hover:text-stone-100 light:hover:text-stone-900'
            }`}
          title={
            displayCount > 0
              ? `${displayCount} ${displayCount === 1 ? 'nota' : 'note'} (clicca per visualizzare o scrivere)`
              : 'Note (clicca per scrivere citazioni o riflessioni)'
          }
        >
          <StickyNote size={13} className="shrink-0" />
          <span>
            {displayCount === 0 ? 'Note' : displayCount === 1 ? '1 nota' : `${displayCount} note`}
          </span>
        </button>
      </div>
    ) : (
      <>
        {/* Azioni (Scheda + Note), stile soft senza bordi pesanti */}
        <div className="inline-flex items-center gap-1.5 shrink-0">
          {onInspect && (
            <button
              type="button"
              onClick={() => onInspect(book)}
              aria-label="Apri Scheda Libro e trama"
              className="relative before:absolute before:-inset-2 shrink-0 h-7 w-7 lg:h-8 lg:w-8 inline-flex items-center justify-center rounded-full bg-stone-800/75 light:bg-stone-100 accent-ink hover:bg-stone-750 light:hover:bg-stone-200/80 transition-all cursor-pointer active:scale-95"
              title="Apri Scheda Libro e trama"
            >
              <BookOpen size={13} className="shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowNotesModal(true)}
            className={`relative before:absolute before:-inset-y-2 shrink-0 h-7 lg:h-8 inline-flex items-center gap-1.5 text-xs font-medium px-2.5 lg:px-3 rounded-full transition-all cursor-pointer whitespace-nowrap active:scale-95 ${displayCount > 0
              ? 'accent-badge border'
              : 'bg-stone-800/75 light:bg-stone-100 text-stone-300 light:text-stone-700 hover:bg-stone-750 light:hover:bg-stone-200/80'
              } ${showNotesModal ? 'ring-1 ring-amber-500/40 light:ring-amber-400' : ''}`}
            title={
              displayCount > 0
                ? `${displayCount} ${displayCount === 1 ? 'nota' : 'note'} (clicca per visualizzare o scrivere)`
                : 'Note (clicca per scrivere citazioni o riflessioni)'
            }
          >
            <StickyNote size={12} className={`shrink-0 ${displayCount > 0 ? 'accent-ink' : 'text-stone-400 light:text-stone-500'}`} />
            <span>
              {displayCount === 0
                ? 'Note'
                : displayCount === 1
                  ? '1 nota'
                  : `${displayCount} note`}
            </span>
          </button>
        </div>
      </>
    );

  const progressPercent =
    book.pages && book.pages > 0
      ? Math.min(100, Math.max(0, Math.round(((book.read_pages || 0) / book.pages) * 100)))
      : null;

  const editingPercent =
    book.pages && book.pages > 0
      ? Math.min(
          100,
          Math.max(0, Math.round(((parseInt(progressInput.trim(), 10) || 0) / book.pages) * 100))
        )
      : null;

  const openProgressEditor = () => {
    setProgressInput(book.read_pages ? String(book.read_pages) : '');
    setEditingProgress(true);
  };

  const finishButtonClass =
    'inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 light:text-emerald-800 bg-emerald-500/15 light:bg-emerald-100 hover:bg-emerald-500/25 light:hover:bg-emerald-200 border border-emerald-500/35 light:border-emerald-300 px-3.5 py-1.5 rounded-full transition-colors cursor-pointer active:scale-95 shrink-0';

  const renderProgressWidget = () => (
    <div>
      {editingProgress ? (
        /* Inserimento manuale della pagina con conferma compatta (✓ / ×) e barra reattiva dal vivo */
        <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2 min-w-0">
            <label
              htmlFor={`progress-input-${book.id}`}
              className="text-xs font-medium text-stone-400 light:text-stone-600 shrink-0"
            >
              Pagina
            </label>
            <input
              id={`progress-input-${book.id}`}
              type="number"
              inputMode="numeric"
              min="0"
              max={book.pages ? book.pages : undefined}
              value={progressInput}
              onChange={(e) => setProgressInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveProgress();
                if (e.key === 'Escape') setEditingProgress(false);
              }}
              autoFocus
              className="w-16 px-2.5 py-1 bg-stone-900/90 light:bg-white border progress-box-input rounded-lg text-base sm:text-xs font-semibold text-center tabular-nums text-stone-100 light:text-stone-900 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              placeholder="0"
            />
            {book.pages && book.pages > 0 && (
              <span className="text-xs text-stone-500 light:text-stone-500 tabular-nums truncate">
                di {book.pages}
              </span>
            )}
            <div className="ml-auto flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleSaveProgress}
                disabled={savingProgress}
                className="w-8 h-8 inline-flex items-center justify-center rounded-full progress-box-confirm transition-all cursor-pointer active:scale-90 disabled:opacity-50"
                aria-label="Salva pagina"
                title="Salva pagina"
              >
                {savingProgress ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={15} strokeWidth={2.8} />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setProgressInput(book.read_pages ? String(book.read_pages) : '');
                  setEditingProgress(false);
                }}
                className="w-8 h-8 inline-flex items-center justify-center rounded-full bg-stone-800/75 light:bg-stone-100 text-stone-400 light:text-stone-600 hover:text-stone-100 light:hover:text-stone-900 hover:bg-stone-700/80 light:hover:bg-stone-200 transition-colors cursor-pointer active:scale-90"
                aria-label="Annulla"
                title="Annulla"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {editingPercent !== null && (
            <div className="w-full accent-progress-track h-1.5 rounded-full overflow-hidden">
              <div
                className="accent-progress-fill h-full rounded-full transition-[width] duration-150 ease-out"
                style={{ width: `${editingPercent}%` }}
              />
            </div>
          )}
        </div>
      ) : (
        <div>
          {/* Percentuale grande + pagina corrente modificabile a mano */}
          <div className="flex items-end justify-between gap-3 mb-2">
            {progressPercent !== null ? (
              <button
                type="button"
                onClick={openProgressEditor}
                className="text-[26px] font-bold leading-none tracking-tight tabular-nums progress-box-ink cursor-pointer"
                title="Aggiorna la pagina letta"
              >
                {progressPercent}%
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={openProgressEditor}
              className="group/edit inline-flex items-center gap-1.5 -mr-1.5 px-1.5 py-1 rounded-md text-xs font-medium tabular-nums text-stone-400 light:text-stone-600 hover:text-stone-100 light:hover:text-stone-900 hover:bg-stone-700/30 light:hover:bg-stone-100 transition-colors cursor-pointer"
              title="Inserisci a mano la pagina a cui sei arrivato"
            >
              <span>
                {book.read_pages && book.read_pages > 0
                  ? `Pag. ${book.read_pages}${book.pages ? ` di ${book.pages}` : ''}`
                  : book.pages
                    ? `Inizia · ${book.pages} pag.`
                    : 'Imposta pagina letta'}
              </span>
              <Pencil size={12} className="progress-box-ink shrink-0 opacity-80 group-hover/edit:opacity-100" />
            </button>
          </div>

          {progressPercent !== null && (
            <div
              onClick={openProgressEditor}
              className="w-full accent-progress-track h-1.5 rounded-full overflow-hidden cursor-pointer"
              title="Clicca per aggiornare la pagina letta"
            >
              <div
                className="accent-progress-fill h-full rounded-full transition-[width] duration-300 ease-out"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}

          {/* Avanzamento rapido in un'unica pillola segmentata + Finito */}
          <div className="flex items-center gap-2 mt-3">
            <div
              className="progress-seg inline-flex rounded-full overflow-hidden"
              role="group"
              aria-label="Aggiungi pagine lette"
            >
              {[10, 25, 50].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleQuickAddPages(n);
                  }}
                  disabled={
                    savingProgress ||
                    Boolean(book.pages && book.pages > 0 && (book.read_pages || 0) >= book.pages)
                  }
                  className="progress-seg-btn px-3 sm:px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title={`Aggiungi ${n} pagine lette`}
                >
                  +{n}
                </button>
              ))}
            </div>
            {savingProgress && <Loader2 size={14} className="animate-spin progress-box-ink shrink-0" />}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowFinishDialog(true);
              }}
              className={`ml-auto ${finishButtonClass}`}
              title="Ho finito di leggere tutto il libro! Segna come Completato"
            >
              <Check size={13} strokeWidth={2.6} className="shrink-0" />
              <span>Finito</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      style={book.status === 'reading' ? coverProgressColors?.boxVars : undefined}
      className={`group rounded-2xl border card-lift transition-[background-color,border-color,box-shadow,transform] duration-200 active:scale-[0.99] sm:active:scale-100 ${highlight || book.status === 'reading'
        ? 'progress-card-highlight'
        : 'bg-stone-850/75 light:bg-white border-stone-800/70 light:border-stone-200/80 hover:border-stone-700 light:hover:border-stone-300 shadow-[0_4px_16px_-6px_rgba(0,0,0,0.42)] light:shadow-[0_4px_16px_-8px_rgba(40,28,15,0.08)] hover:shadow-[0_10px_24px_-8px_rgba(0,0,0,0.52)] light:hover:shadow-[0_10px_24px_-10px_rgba(40,28,15,0.14)]'
        } ${book.status === 'reading' ? 'overflow-visible' : 'overflow-hidden'} h-full flex flex-col`}
    >
      <div className="p-3.5 sm:p-4 flex-1 flex flex-col justify-between">
        {/* Sezione superiore: Copertina e dettagli del libro */}
        <div className="flex items-start gap-3.5 sm:gap-4 flex-1">
          {/* Copertina a proporzioni fisse con ombra fisica morbida */}
          <div className="relative shrink-0 self-start">
            <div
              onClick={() => {
                if (book.cover_url && onInspect) {
                  onInspect(book);
                } else if (!book.cover_url) {
                  handleAutoFetchCover();
                }
              }}
              className={`relative w-20 lg:w-24 aspect-[2/3] rounded-lg overflow-hidden bg-stone-900 light:bg-stone-100 flex items-center justify-center ring-1 ring-white/10 light:ring-black/10 book-spine-effect group/cover cursor-pointer ${book.status === 'reading'
                  ? 'cover-glow'
                  : 'shadow-[0_10px_22px_-6px_rgba(0,0,0,0.62)] light:shadow-[0_10px_20px_-6px_rgba(45,28,12,0.26)]'
                }`}
              title={book.cover_url ? 'Clicca per aprire la Scheda Libro e la trama' : 'Clicca per cercare la copertina in automatico'}
            >
              {book.cover_url && !coverFailed ? (
                <CoverImage
                  src={book.cover_url}
                  alt={`Copertina di ${book.title}`}
                  priority={highlight || book.status === 'reading'}
                  className="w-full h-full object-cover group-hover/cover:scale-105"
                  onError={() => setCoverErrorUrl(book.cover_url)}
                />
              ) : book.cover_url && coverFailed ? (
                <ImageOff size={24} className="text-stone-600 light:text-stone-400" />
              ) : (
                <div className="flex flex-col items-center justify-center p-1.5 text-center">
                  <BookMarked size={28} className="text-stone-600 light:text-stone-400 mb-1" />
                  <span className="text-[11px] sm:text-[11px] text-stone-500 light:text-stone-400 leading-tight">
                    Nessuna copertina
                  </span>
                  {/* Badge indicatore di ricerca copertina su mobile */}
                  <div className="sm:hidden mt-1.5 flex items-center gap-0.5 text-[11px] font-medium text-amber-400 light:text-amber-700 bg-amber-500/15 light:bg-amber-100 px-1 py-0.5 rounded border border-amber-500/30">
                    <Sparkles size={9} />
                    <span>Cerca</span>
                  </div>
                </div>
              )}

              {/* Badge priorità sulla copertina per i libri da leggere */}
              {book.status === 'want' && priorityRank !== undefined && (
                <div className="absolute top-1 left-1 z-10 pointer-events-none">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-black shadow-md ${priorityRank === 1
                      ? 'bg-amber-400 text-stone-950 ring-1 ring-amber-200'
                      : 'bg-stone-900/90 text-sky-300 border border-sky-400/50'
                      }`}
                  >
                    #{priorityRank}
                  </span>
                </div>
              )}

              {!book.cover_url && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAutoFetchCover();
                  }}
                  disabled={autoFetchingCover}
                  className="absolute inset-0 bg-stone-950/85 light:bg-white/90 backdrop-blur-xs flex flex-col items-center justify-center p-1.5 text-center opacity-0 group-hover/cover:opacity-100 transition-opacity cursor-pointer border border-amber-500/30"
                  title="Cerca copertina in automatico con titolo e autore"
                >
                  {autoFetchingCover ? (
                    <Loader2 size={16} className="animate-spin text-amber-400 light:text-amber-600 mb-1" />
                  ) : (
                    <Sparkles size={16} className="text-amber-400 light:text-amber-600 mb-1" />
                  )}
                  <span className="text-[11px] sm:text-[11px] text-amber-300 light:text-amber-800 font-medium leading-tight">
                    {autoFetchingCover ? 'Cerco...' : 'Cerca copertina'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Colonna dettagli del libro */}
          <div className="flex-1 min-w-0 flex flex-col justify-between self-stretch">
            <div>
              {(highlight || book.status === 'reading') && (
                <div className="flex items-center gap-1.5 text-[11px] sm:text-[11px] font-bold progress-box-ink tracking-wider uppercase mb-0.5 sm:mb-1 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full progress-box-dot inline-block shrink-0" />
                    <span>In lettura</span>
                  </div>
                  {readingDurationShort && (
                    <span
                      className="normal-case font-medium progress-box-ink opacity-85 tracking-normal inline-flex items-center gap-1"
                      title={readingStartDateFormatted ? `Iniziato il ${readingStartDateFormatted}` : undefined}
                    >
                      <span className="opacity-50">·</span>
                      <Clock size={11} className="shrink-0 progress-box-ink" />
                      <span>{readingDurationShort}</span>
                    </span>
                  )}
                </div>
              )}

              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0 flex-1">
                  <h3
                    onClick={() => onInspect?.(book)}
                    className={`font-serif text-base sm:text-lg font-semibold text-stone-100 light:text-stone-900 leading-snug break-words line-clamp-2 ${onInspect ? 'cursor-pointer hover:text-amber-400 light:hover:text-amber-700 transition-colors' : ''
                      }`}
                    title={onInspect ? `${book.title} — Clicca per aprire la Scheda Libro` : book.title}
                  >
                    {book.title}
                  </h3>
                  <div className="flex items-center gap-1.5 text-stone-400 light:text-stone-600 text-xs sm:text-sm mt-0.5 flex-wrap">
                    <span className="truncate">{book.author}</span>
                    {book.status !== 'reading' && book.pages && book.pages > 0 && (
                      <span
                        className="inline-flex items-baseline gap-1 text-xs text-stone-400 light:text-stone-500 shrink-0 tabular-nums"
                        title={`${book.pages} pagine`}
                      >
                        <span className="opacity-50">·</span>
                        <span>{book.pages} pag.</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* In lettura: Modifica ed Elimina raccolti nel menu "⋯"; altrove restano sempre visibili */}
                {book.status === 'reading' ? (
                  <div ref={menuRef} className="relative shrink-0 -mr-1.5 -mt-0.5">
                    <button
                      type="button"
                      onClick={() => setMenuOpen((v) => !v)}
                      aria-label="Altre azioni"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      className="w-8 h-8 inline-flex items-center justify-center rounded-full text-stone-400 light:text-stone-500 hover:text-stone-100 light:hover:text-stone-900 hover:bg-stone-700/40 light:hover:bg-stone-100 transition-colors cursor-pointer"
                      title="Altre azioni"
                    >
                      <MoreHorizontal size={18} />
                    </button>
                    {menuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 top-full mt-1 z-20 min-w-[156px] p-1 rounded-xl border border-stone-700/80 light:border-stone-200 bg-stone-900 light:bg-white shadow-[0_14px_30px_-10px_rgba(0,0,0,0.65)] light:shadow-[0_14px_30px_-12px_rgba(40,28,15,0.22)]"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onEdit(book);
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-stone-200 light:text-stone-800 hover:bg-stone-800 light:hover:bg-stone-100 transition-colors cursor-pointer"
                        >
                          <Pencil size={14} className="shrink-0 text-stone-400 light:text-stone-500" />
                          <span>Modifica libro</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            onDelete(book.id);
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-sm text-red-400 light:text-red-600 hover:bg-red-500/10 light:hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} className="shrink-0" />
                          <span>Elimina</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 -mr-1">
                    <button
                      type="button"
                      onClick={() => onEdit(book)}
                      className="opacity-80 lg:opacity-60 lg:group-hover:opacity-100 hover:opacity-100 focus-visible:opacity-100 transition-opacity text-stone-400 light:text-stone-500 hover:text-amber-400 light:hover:text-amber-600 p-2 rounded-md hover:bg-stone-700/40 light:hover:bg-stone-100 active:scale-90 cursor-pointer"
                      title="Modifica libro"
                      aria-label="Modifica libro"
                    >
                      <Pencil size={15} className="sm:w-4 sm:h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(book.id)}
                      className="opacity-80 lg:opacity-60 lg:group-hover:opacity-100 hover:opacity-100 focus-visible:opacity-100 transition-opacity text-stone-400 light:text-stone-500 hover:text-red-400 light:hover:text-red-600 p-2 rounded-md hover:bg-stone-700/40 light:hover:bg-stone-100 active:scale-90 cursor-pointer"
                      title="Elimina libro"
                      aria-label="Elimina libro"
                    >
                      <Trash2 size={15} className="sm:w-4 sm:h-4" />
                    </button>
                  </div>
                )}
              </div>

              {book.status !== 'reading' && book.tags && book.tags.length > 0 && (
                <div
                  onClick={() => onInspect?.(book)}
                  className="flex items-center gap-1 mt-1.5 min-w-0 overflow-hidden cursor-pointer"
                  title={book.tags.join(' · ')}
                >
                  {book.tags.slice(0, 2).map((t) => (
                    <span
                      key={t}
                      className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-stone-800/80 light:bg-stone-100 text-stone-300 light:text-stone-700 leading-tight truncate min-w-0"
                    >
                      {t}
                    </span>
                  ))}
                  {book.tags.length > 2 && (
                    <span className="text-[10.5px] font-medium px-1.5 py-0.5 rounded-full bg-stone-800/60 light:bg-stone-100 text-stone-400 light:text-stone-500 leading-tight tabular-nums shrink-0">
                      +{book.tags.length - 2}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Valutazione visibile solo per i libri già letti e bloccata sulla card (non cambia passando il mouse) */}
            {book.status === 'completed' && (
              <div className="mt-1.5 sm:mt-2">
                <StarRating value={book.rating} size={18} readOnly />
              </div>
            )}

            {/* Barra inferiore (Stato, Data, Scheda, Note): sempre sul fondo della colonna destra per equilibrare la copertina */}
            <div className="mt-auto flex flex-col items-start gap-1.5 pt-2.5 sm:pt-3">
              {renderBottomBar()}
            </div>
          </div>
        </div>

        {/* Se è in lettura: avanzamento integrato nella card, a tutta larghezza */}
        {book.status === 'reading' && (
          <div className="mt-4">
            {renderProgressWidget()}
          </div>
        )}

        {/* Se è da leggere: barra inferiore dedicata compatta con tasto rapido per iniziare la lettura */}
        {book.status === 'want' && (
          <div className="mt-2.5 pt-2 border-t border-stone-800/70 light:border-stone-200/80 flex items-center justify-between gap-2">
            <span className="text-[11px] text-stone-400 light:text-stone-500 font-medium leading-tight">
              {priorityRank === 1 ? 'Prossimo libro in programma' : 'Vuoi iniziare questo libro?'}
            </span>
            <button
              type="button"
              onClick={() => handleStatusChange('reading')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg btn-amber text-stone-950 font-bold text-[11px] shadow-xs cursor-pointer active:scale-95 transition-all"
              title="Sposta subito nei libri In lettura"
            >
              <Flame size={11} strokeWidth={2.3} className="shrink-0" />
              <span>In lettura</span>
            </button>
          </div>
        )}

        {/* Se è completato: barra inferiore dedicata con stato Letto, data e conteggio riletture */}
        {book.status === 'completed' && (
          <div className="mt-2.5 pt-2 border-t border-emerald-500/15 light:border-emerald-200/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <CheckCircle2 size={13} className="text-emerald-400 light:text-emerald-600 shrink-0" />
              <span className="text-[11px] text-emerald-400 light:text-emerald-700 font-semibold truncate">
                {book.read_at ? (
                  <>
                    <span className="mr-1">Letto il</span>
                    <span>
                      {new Date(book.read_at).toLocaleDateString('it-IT', {
                        day: '2-digit',
                        month: 'short',
                        year: '2-digit',
                      })}
                    </span>
                  </>
                ) : (
                  'Letto'
                )}
              </span>
            </div>
            {(book.rereads?.length ?? 0) > 0 && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold accent-badge border shrink-0 tabular-nums"
                title={`Letto ${(book.rereads?.length ?? 0) + 1} volte`}
              >
                <RotateCw size={10} />
                <span>{(book.rereads?.length ?? 0) + 1}ª lettura</span>
              </span>
            )}
          </div>
        )}

        {/* Se è Abbandonato (DNF): motivo opzionale + tasto rapido Riprendi */}
        {book.status === 'dnf' && (
          <div className="mt-2.5 pt-2 border-t border-stone-800/70 light:border-stone-200/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Ban size={13} className="text-rose-400 light:text-rose-600 shrink-0" />
              <span
                className="text-[11px] font-semibold truncate text-rose-300 light:text-rose-700"
                title={book.dnf_reason || undefined}
              >
                Abbandonato{book.dnf_reason ? ` · ${book.dnf_reason}` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleStatusChange('reading')}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-200 light:text-stone-800 font-semibold text-[11px] cursor-pointer active:scale-95 transition-all"
              title="Riprendi la lettura"
            >
              <Flame size={11} className="accent-ink shrink-0" />
              <span>Riprendi</span>
            </button>
          </div>
        )}
      </div>

      {/* Libro finito: chiede il voto e poi lo sposta tra i Letti */}
      {showFinishDialog && (
        <FinishBookDialog
          book={book}
          onCancel={() => setShowFinishDialog(false)}
          onConfirm={async (rating) => {
            await handleMarkAsFinished(rating);
            setShowFinishDialog(false);
          }}
        />
      )}

      {/* Modale spaziosa e funzionale per gestione note del libro */}
      {showNotesModal && (
        <Suspense fallback={null}>
          <BookNotesModal
            book={book}
            onClose={() => setShowNotesModal(false)}
            onUpdateBook={(updated) => {
              onUpdate(updated);
              if (updated.notes_count !== undefined) {
                setNotesCount(updated.notes_count);
              }
            }}
            initialNotes={notes}
          />
        </Suspense>
      )}
    </div>
  );
}

// Memo: la scheda si ridisegna solo quando cambiano i suoi dati (non a ogni lettera digitata nella ricerca)
export const BookCard = memo(BookCardComponent);
