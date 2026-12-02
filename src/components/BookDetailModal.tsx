import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Flame,
  Calendar,
  Layers,
  CheckCircle2,
  X,
  Sparkles,
  BookMarked,
  FileText,
  RefreshCw,
  Loader2,
  ChevronDown,
  ChevronUp,
  Building2,
  StickyNote,
  Pencil,
  Trash2,
  Search,
  Check,
  Clock,
  Heart,
} from 'lucide-react';
import { supabase, type Book } from '@/lib/supabase';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { StarRating } from './StarRating';
import { CoverImage } from './CoverImage';
import { BookNotesModal } from './BookNotesModal';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { FinishBookDialog } from './FinishBookDialog';
import { BookTagsEditor } from './BookTagsEditor';
import { useToast } from './Toast';
import {
  syncBookDateToSupabase,
  syncBookReadPagesToSupabase,
  syncBookPagesToSupabase,
  syncBookPlotToSupabase,
  syncBookTagsToSupabase,
  syncBookCharactersToSupabase,
  syncBookStartedReadingToSupabase,
  removeBookStartedReadingDate,
  formatReadingDuration,
  formatReadingStartDate,
  formatDaysAgo,
  formatCompletedReadingDuration,
  saveBookPlot,
} from '@/lib/bookDates';
import {
  fetchBookDetails,
  searchBookPlotsOnline,
  saveManualBookPlot,
  clearCachedBookDetails,
  formatPlotIntoParagraphs,
  type BookDetails,
  type PlotSearchResult,
} from '@/lib/bookCoverApi';

interface BookDetailModalProps {
  book: Book;
  onClose: () => void;
  onUpdateBook: (book: Book) => void;
  onEditBook: (book: Book) => void;
  onDeleteBook: (id: string) => void;
  priorityRank?: number;
  totalWantCount?: number;
  onShiftPriority?: (direction: 'left' | 'right' | 'first' | 'last') => void;
}

export function BookDetailModal({
  book: initialBook,
  onClose,
  onUpdateBook,
  onEditBook,
  onDeleteBook,
  priorityRank,
  totalWantCount,
  onShiftPriority,
}: BookDetailModalProps) {
  const [book, setBook] = useState<Book>(initialBook);
  const [bookDetails, setBookDetails] = useState<BookDetails | null>(() => {
    if (initialBook.plot) {
      return {
        description: initialBook.plot,
        publisher: null,
        publishedDate: null,
        categories: [],
        pageCount: initialBook.pages || null,
        isbn: null,
        subtitle: null,
        source: 'Google Books',
      };
    }
    return null;
  });
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [plotExpanded, setPlotExpanded] = useState(false);
  const [notesModalOpen, setNotesModalOpen] = useState(false);
  const [editingRating, setEditingRating] = useState(false);
  const [editingCharacters, setEditingCharacters] = useState(false);
  const [charactersInput, setCharactersInput] = useState(initialBook.characters || '');
  const touchStartYRef = useRef<number | null>(null);

  // Stato per la modifica manuale delle pagine lette
  const [editingProgress, setEditingProgress] = useState(false);
  const [progressInput, setProgressInput] = useState(
    initialBook.read_pages ? String(initialBook.read_pages) : ''
  );
  const [savingProgress, setSavingProgress] = useState(false);

  useEffect(() => {
    if (!editingProgress) {
      setProgressInput(book.read_pages ? String(book.read_pages) : '');
    }
  }, [book.read_pages, editingProgress]);

  // Percentuale reale calcolata
  const readingPercent = useMemo(() => {
    if (!book.pages || book.pages <= 0) return null;
    const current = book.read_pages || 0;
    return Math.min(100, Math.max(0, Math.round((current / book.pages) * 100)));
  }, [book.pages, book.read_pages]);

  // Percentuale live d'anteprima mentre l'utente digita nell'input
  const previewPercent = useMemo(() => {
    if (!book.pages || book.pages <= 0) return null;
    const val = parseInt(progressInput, 10);
    if (isNaN(val)) return null;
    return Math.min(100, Math.max(0, Math.round((val / book.pages) * 100)));
  }, [book.pages, progressInput]);

  // Paragrafi formattati della trama per una lettura ariosa e confortevole con a capo dedicati
  const plotParagraphs = useMemo<string[]>(
    () => formatPlotIntoParagraphs(bookDetails?.description),
    [bookDetails?.description]
  );

  const { toast } = useToast();

  const effectiveStartedAt = book.status === 'reading' ? (book.started_at || book.created_at) : null;
  const readingDuration = useMemo(
    () => (effectiveStartedAt ? formatReadingDuration(effectiveStartedAt) : null),
    [effectiveStartedAt]
  );
  const readingStartDateFormatted = useMemo(
    () => (effectiveStartedAt ? formatReadingStartDate(effectiveStartedAt) : null),
    [effectiveStartedAt]
  );
  const completedDaysAgo = useMemo(
    () => (book.status === 'completed' && book.read_at ? formatDaysAgo(book.read_at) : null),
    [book.status, book.read_at]
  );
  const completedReadingDuration = useMemo(
    () =>
      book.status === 'completed' &&
      book.read_at &&
      (book.started_at || (book.created_at && new Date(book.created_at) <= new Date(book.read_at)))
        ? formatCompletedReadingDuration(book.started_at || book.created_at, book.read_at)
        : null,
    [book.status, book.read_at, book.started_at, book.created_at]
  );
  const [editingStartDate, setEditingStartDate] = useState(false);
  const [startDateInput, setStartDateInput] = useState(
    effectiveStartedAt ? new Date(effectiveStartedAt).toISOString().split('T')[0] : ''
  );

  useEffect(() => {
    if (effectiveStartedAt) {
      setStartDateInput(new Date(effectiveStartedAt).toISOString().split('T')[0]);
    }
  }, [effectiveStartedAt]);

  const handleSaveStartDate = async (customDate?: string) => {
    const targetDate = customDate ?? startDateInput;
    if (!targetDate) return;
    const isoDate = new Date(targetDate).toISOString();
    await syncBookStartedReadingToSupabase(book.id, isoDate);
    const updated: Book = {
      ...book,
      started_at: isoDate,
    };
    setBook(updated);
    onUpdateBook(updated);
    setEditingStartDate(false);
    toast({ message: 'Data inizio lettura aggiornata', type: 'success' });
  };

  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlotSearchResult[]>([]);
  const [searchingPlots, setSearchingPlots] = useState(false);
  const [hasSearchedPlots, setHasSearchedPlots] = useState(false);
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<'all' | 'Google Books' | 'Apple Books' | 'Wikipedia IT' | 'Open Library'>('all');
  const [selectedLangFilter, setSelectedLangFilter] = useState<'all' | 'it' | 'en'>('all');
  const [showEditPlotModal, setShowEditPlotModal] = useState(false);
  const [customPlotText, setCustomPlotText] = useState('');
  const [confirmingRemovePlot, setConfirmingRemovePlot] = useState(false);

  const handleOpenSearchModal = (presetQuery?: string) => {
    const q = (presetQuery ?? `${book.title} ${book.author || ''}`).trim();
    setSearchQuery(q);
    setSearchResults([]);
    setHasSearchedPlots(false);
    setSelectedSourceFilter('all');
    setShowSearchModal(true);
    if (q) {
      executePlotSearch(q);
    }
  };

  const executePlotSearch = async (queryToSearch: string) => {
    const q = queryToSearch.trim();
    if (!q) return;
    setSearchingPlots(true);
    setHasSearchedPlots(true);
    try {
      const results = await searchBookPlotsOnline(q, book.author);
      setSearchResults(results);
    } catch {
      toast({ message: 'Errore durante la ricerca online della trama', type: 'error' });
    } finally {
      setSearchingPlots(false);
    }
  };

  const handleApplyPlot = async (result: PlotSearchResult) => {
    if (!result.description) {
      toast({ message: 'Questa voce non include un testo di trama', type: 'info' });
      return;
    }
    const formattedDesc = formatPlotIntoParagraphs(result.description).join('\n\n');
    const updated = saveManualBookPlot(book.title, book.author, formattedDesc, {
      publisher: result.publisher || bookDetails?.publisher || null,
      publishedDate: result.publishedDate || bookDetails?.publishedDate || null,
      categories:
        result.categories.length > 0
          ? result.categories
          : bookDetails?.categories || [],
      pageCount: result.pageCount || bookDetails?.pageCount || null,
      isbn: result.isbn || bookDetails?.isbn || null,
      subtitle: result.subtitle || bookDetails?.subtitle || null,
      source: result.source,
    });
    setBookDetails(updated);

    await syncBookPlotToSupabase(book.id, formattedDesc);

    let updatedPages = book.pages;
    if ((!book.pages || book.pages <= 0) && result.pageCount && result.pageCount > 0) {
      await syncBookPagesToSupabase(book.id, result.pageCount);
      updatedPages = result.pageCount;
    }

    const updatedBook = { ...book, plot: formattedDesc, pages: updatedPages };
    setBook(updatedBook);
    onUpdateBook(updatedBook);

    setShowSearchModal(false);
    toast({ message: `Trama impostata con successo da ${result.source}!`, type: 'success' });
  };

  const handleTagsChange = async (tags: string[]) => {
    const updatedBook = { ...book, tags };
    setBook(updatedBook);
    onUpdateBook(updatedBook);
    await syncBookTagsToSupabase(book.id, tags);
  };

  const handleSaveCharacters = async () => {
    const cleaned = charactersInput.trim() || null;
    const updatedBook = { ...book, characters: cleaned };
    setBook(updatedBook);
    setEditingCharacters(false);
    onUpdateBook(updatedBook);
    await syncBookCharactersToSupabase(book.id, cleaned);
    toast({
      message: cleaned ? 'Protagonisti salvati!' : 'Protagonisti rimossi',
      type: 'success',
    });
  };

  const handleOpenEditPlot = () => {
    const text = bookDetails?.description || book.plot || '';
    setCustomPlotText(formatPlotIntoParagraphs(text).join('\n\n'));
    setShowEditPlotModal(true);
  };

  const handleSaveCustomPlot = async () => {
    const trimmed = customPlotText.trim();
    if (!trimmed) {
      toast({ message: 'Inserisci un testo per la trama', type: 'info' });
      return;
    }
    const formatted = formatPlotIntoParagraphs(trimmed).join('\n\n');
    const updated = saveManualBookPlot(book.title, book.author, formatted, {
      source: 'Google Books',
    });
    setBookDetails(updated);

    await syncBookPlotToSupabase(book.id, formatted);
    const updatedBook = { ...book, plot: formatted };
    setBook(updatedBook);
    onUpdateBook(updatedBook);

    setShowEditPlotModal(false);
    toast({ message: 'Trama salvata con successo!', type: 'success' });
  };

  const handleRemovePlot = async () => {
    try {
      await syncBookPlotToSupabase(book.id, null);
      clearCachedBookDetails(book.title, book.author);
      setBookDetails((prev) => (prev ? { ...prev, description: null } : null));
      const updatedBook = { ...book, plot: null };
      setBook(updatedBook);
      onUpdateBook(updatedBook);
      toast({ message: 'Trama rimossa con successo', type: 'info' });
    } catch {
      toast({ message: 'Impossibile rimuovere la trama', type: 'error' });
    }
  };

  const handleHeaderTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleHeaderTouchEnd = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const deltaY = endY - touchStartYRef.current;
    touchStartYRef.current = null;
    if (deltaY > 55) {
      onClose();
    }
  };

  // Sincronizza se il libro cambia esternamente
  useEffect(() => {
    setBook(initialBook);
  }, [initialBook]);

  // Blocca lo scroll del body quando la Scheda Libro è aperta
  useBodyScrollLock();

  // Gestione tasto Escape per chiudere la Scheda Libro
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !notesModalOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, notesModalOpen]);

  // Recupera trama e metadati editoriali in italiano
  useEffect(() => {
    let isMounted = true;
    setLoadingDetails(true);
    setPlotExpanded(false);

    fetchBookDetails(book.title, book.author, false, book.plot)
      .then(async (details) => {
        if (!isMounted) return;
        setBookDetails(details);

        let updatedBook = book;
        let hasUpdates = false;

        // Se l'API ha trovato una trama e il libro non l'aveva in cache locale, salviamola localmente per non richiederla più
        if (!book.plot && details.description) {
          saveBookPlot(book.id, details.description);
          updatedBook = { ...updatedBook, plot: details.description };
          hasUpdates = true;
        }

        // Se il libro non aveva il numero di pagine salvato ma l'API lo ha trovato, aggiorniamolo silenziosamente
        if ((!book.pages || book.pages <= 0) && details.pageCount && details.pageCount > 0) {
          await syncBookPagesToSupabase(book.id, details.pageCount);
          updatedBook = { ...updatedBook, pages: details.pageCount };
          hasUpdates = true;
        }

        if (hasUpdates && isMounted) {
          setBook(updatedBook);
          onUpdateBook(updatedBook);
        }
      })
      .catch(() => {
        if (isMounted) setBookDetails(null);
      })
      .finally(() => {
        if (isMounted) setLoadingDetails(false);
      });

    return () => {
      isMounted = false;
    };
  }, [book.id, book.title, book.author]);

  const handleRefreshDetails = async () => {
    if (loadingDetails) return;
    setLoadingDetails(true);
    try {
      const details = await fetchBookDetails(book.title, book.author, true);
      setBookDetails(details);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleQuickAddPages = async (added: number) => {
    const current = book.read_pages || 0;
    const max = book.pages || 999999;
    const next = Math.min(max, current + added);
    const now = new Date().toISOString();
    try {
      await supabase
        .from('books')
        .update({ read_pages: next, updated_at: now })
        .eq('id', book.id);
      await syncBookReadPagesToSupabase(book.id, next);
      const updated = { ...book, read_pages: next, updated_at: now };
      setBook(updated);
      setProgressInput(String(next));
      onUpdateBook(updated);
    } catch (e) {
      console.error(e);
      toast({ message: 'Errore durante l\'aggiornamento delle pagine', type: 'error' });
    }
  };

  const handleSaveReadPages = async (newPage: number) => {
    const maxPages = book.pages || 999999;
    const clamped = Math.max(0, Math.min(maxPages, newPage));
    setSavingProgress(true);
    const now = new Date().toISOString();
    try {
      await supabase
        .from('books')
        .update({ read_pages: clamped, updated_at: now })
        .eq('id', book.id);
      await syncBookReadPagesToSupabase(book.id, clamped);
      const updated: Book = { ...book, read_pages: clamped, updated_at: now };
      setBook(updated);
      setProgressInput(String(clamped));
      onUpdateBook(updated);
      setEditingProgress(false);
      toast({ message: `Progresso aggiornato: pag. ${clamped}`, type: 'success' });
    } catch (e) {
      console.error(e);
      toast({ message: 'Errore durante il salvataggio della pagina', type: 'error' });
    } finally {
      setSavingProgress(false);
    }
  };

  const [showFinishDialog, setShowFinishDialog] = useState(false);

  /** Completa il libro; se `rating` > 0 salva anche il voto scelto nella finestra "Libro finito" */
  const handleMarkAsFinished = async (rating = 0) => {
    const now = new Date().toISOString();
    const finalPages = book.pages ?? book.read_pages ?? null;
    await syncBookDateToSupabase(book.id, now);
    const existingStartedAt = book.started_at || book.created_at || null;
    if (finalPages) {
      await syncBookReadPagesToSupabase(book.id, finalPages);
    }
    await supabase
      .from('books')
      .update({ status: 'completed', read_at: now, updated_at: now, ...(rating > 0 ? { rating } : {}) })
      .eq('id', book.id);
    const updated: Book = {
      ...book,
      status: 'completed',
      read_at: now,
      started_at: existingStartedAt,
      read_pages: finalPages,
      ...(rating > 0 ? { rating } : {}),
    };
    setBook(updated);
    onUpdateBook(updated);
    toast({ message: `Hai completato "${book.title}"! 🎉`, type: 'success' });
  };

  const handleStatusChange = async (newStatus: Book['status']) => {
    if (book.status === newStatus) return;
    if (newStatus === 'completed') {
      // Prima di spostarlo tra i Letti chiede il voto
      setShowFinishDialog(true);
      return;
    }
    const now = new Date().toISOString();
    // Se si riporta un libro da 'completed' a 'reading' o 'want', pulisce la data di completamento
    if (book.status === 'completed') {
      await syncBookDateToSupabase(book.id, null);
    }

    let newStartedAt = book.started_at;
    if (newStatus === 'reading' && book.status !== 'reading') {
      newStartedAt = now;
      await syncBookStartedReadingToSupabase(book.id, now);
    } else if (newStatus === 'want' && book.status === 'reading') {
      newStartedAt = null;
      removeBookStartedReadingDate(book.id);
    }

    await supabase
      .from('books')
      .update({
        status: newStatus,
        read_at: book.status === 'completed' ? null : book.read_at,
        updated_at: now,
      })
      .eq('id', book.id);
    const updated: Book = {
      ...book,
      status: newStatus,
      read_at: book.status === 'completed' ? null : book.read_at,
      started_at: newStartedAt,
      updated_at: now,
    };
    setBook(updated);
    onUpdateBook(updated);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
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

      {/* Conferma rimozione trama */}
      {confirmingRemovePlot && (
        <ConfirmDeleteDialog
          title="Rimuovere la trama?"
          description={`Vuoi davvero cancellare la trama salvata per "${book.title}"?`}
          confirmLabel="Rimuovi trama"
          cancelLabel="Annulla"
          onCancel={() => setConfirmingRemovePlot(false)}
          onConfirm={async () => {
            setConfirmingRemovePlot(false);
            await handleRemovePlot();
          }}
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="book-detail-title"
        className="fixed inset-0 bg-stone-950/85 light:bg-stone-900/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-5"
        onClick={onClose}
      >
        <div
          className="bg-stone-900 light:bg-white rounded-t-3xl sm:rounded-3xl border-t sm:border border-stone-800 light:border-stone-200 max-w-xl w-full h-[94dvh] sm:h-auto sm:max-h-[85dvh] flex flex-col shadow-2xl overflow-hidden modal-sheet overscroll-contain"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header Editoriale Compatto della Scheda Libro (con supporto swipe-down da mobile) */}
          <div
            onTouchStart={handleHeaderTouchStart}
            onTouchEnd={handleHeaderTouchEnd}
            className="relative px-3.5 pt-2.5 pb-3.5 sm:p-5 border-b border-stone-800 light:border-stone-200 shrink-0 bg-stone-900 light:bg-white overflow-hidden"
          >
            {/* Indicatore visivo di trascinamento verso il basso su mobile */}
            <div className="w-10 h-1 rounded-full bg-stone-700 light:bg-stone-300 mx-auto mb-2.5 sm:hidden" />

            {/* Copertina 3D + Info Principali + Pulsante Chiudi prominente */}
            <div className="relative z-10 flex items-start gap-3 sm:gap-4">
              <div className="w-16 sm:w-20 md:w-24 aspect-[2/3] rounded-xl bg-stone-800 light:bg-stone-100 border border-stone-700 light:border-stone-300 overflow-hidden shrink-0 shadow-xl relative book-spine-effect">
                {book.cover_url ? (
                  <CoverImage
                    src={book.cover_url}
                    alt={book.title}
                    priority
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-1.5 text-center bg-stone-850 light:bg-stone-100">
                    <BookMarked size={18} className="text-stone-500 mb-0.5" />
                    <span className="text-[11px] text-stone-400 leading-tight">
                      Nessuna copertina
                    </span>
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3
                      id="book-detail-title"
                      className="font-serif font-bold text-base sm:text-xl text-stone-100 light:text-stone-900 leading-snug line-clamp-2"
                    >
                      {book.title}
                    </h3>
                    {bookDetails?.subtitle && (
                      <p className="text-[11px] sm:text-xs text-stone-400 light:text-stone-500 italic line-clamp-1 mt-0.5">
                        {bookDetails.subtitle}
                      </p>
                    )}
                    <p className="text-xs sm:text-sm font-semibold text-amber-400 light:text-amber-700 mt-0.5 truncate">
                      {book.author}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={onClose}
                    className="w-9 h-9 rounded-full bg-stone-800/90 light:bg-stone-100 border border-stone-700 light:border-stone-300 flex items-center justify-center text-stone-200 light:text-stone-700 hover:text-stone-100 light:hover:text-stone-950 hover:bg-stone-750 light:hover:bg-stone-200 transition-all shrink-0 cursor-pointer active:scale-95 shadow-sm"
                    aria-label="Chiudi scheda libro"
                    title="Chiudi scheda libro"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Metadati editoriali (Pagine, Anno, Editore) */}
                <div className="flex items-center gap-1 pt-0.5 flex-wrap">
                  {(book.pages || bookDetails?.pageCount) && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-stone-800/90 light:bg-stone-100 text-stone-300 light:text-stone-700 border border-stone-700/80 light:border-stone-200 tabular-nums">
                      <Layers size={10} className="text-amber-400 light:text-amber-600" />
                      <span>{book.pages || bookDetails?.pageCount} pag.</span>
                    </span>
                  )}

                  {bookDetails?.publishedDate && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-stone-800/90 light:bg-stone-100 text-stone-300 light:text-stone-700 border border-stone-700/80 light:border-stone-200 tabular-nums">
                      <Calendar size={10} className="text-amber-400 light:text-amber-600" />
                      <span>{bookDetails.publishedDate}</span>
                    </span>
                  )}

                  {bookDetails?.publisher && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-stone-800/90 light:bg-stone-100 text-stone-300 light:text-stone-700 border border-stone-700/80 light:border-stone-200 max-w-[140px] truncate">
                      <Building2 size={10} className="text-amber-400 light:text-amber-600 shrink-0" />
                      <span className="truncate">{bookDetails.publisher}</span>
                    </span>
                  )}
                </div>

                {/* Categorie / Generi letterari in italiano */}
                {bookDetails?.categories && bookDetails.categories.length > 0 && (
                  <div className="flex items-center gap-1 pt-0.5 flex-wrap">
                    {bookDetails.categories.map((cat, idx) => (
                      <span
                        key={idx}
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 light:bg-amber-50 text-amber-300 light:text-amber-800 border border-amber-500/25 light:border-amber-200"
                      >
                        {cat}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Contenuto scrollabile della Scheda Libro */}
          <div className="p-3.5 sm:p-5 overflow-y-auto space-y-3 sm:space-y-4 flex-1">
            {/* PROTAGONISTI / COPPIA DELLA STORIA */}
            {editingCharacters ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSaveCharacters();
                }}
                className="bg-rose-500/10 light:bg-rose-50/80 border border-rose-400/35 light:border-rose-200 rounded-2xl p-3 space-y-2"
              >
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-300 light:text-rose-800">
                  <Heart size={12} className="text-rose-400 light:text-rose-500 fill-rose-400/30 shrink-0" />
                  <span>Protagonisti / Coppia</span>
                </label>
                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                  <input
                    type="text"
                    autoFocus
                    maxLength={120}
                    value={charactersInput}
                    onChange={(e) => setCharactersInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setEditingCharacters(false);
                        setCharactersInput(book.characters || '');
                      }
                    }}
                    placeholder="Es. Kai & Miller, oppure nomi protagonisti..."
                    className="flex-1 min-w-0 px-3 py-1.5 bg-stone-900/90 light:bg-white border border-stone-700 light:border-rose-200 rounded-xl text-base sm:text-sm text-stone-100 light:text-stone-900 placeholder:text-stone-500 focus:outline-none focus:border-rose-400"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-xl btn-amber text-stone-950 font-semibold text-xs cursor-pointer active:scale-95 transition-all"
                    >
                      Salva
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCharacters(false);
                        setCharactersInput(book.characters || '');
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-300 light:text-stone-700 text-xs font-medium border border-stone-700 light:border-stone-300 cursor-pointer transition-colors"
                    >
                      Annulla
                    </button>
                  </div>
                </div>
              </form>
            ) : book.characters ? (
              <div className="bg-gradient-to-r from-rose-500/12 via-amber-500/8 to-transparent light:from-rose-50 light:via-amber-50/70 light:to-white border border-rose-400/30 light:border-rose-200 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-xl bg-rose-500/20 light:bg-rose-100 border border-rose-400/30 light:border-rose-200 flex items-center justify-center shrink-0">
                    <Heart size={13} className="text-rose-400 light:text-rose-600 fill-rose-400/35" />
                  </div>
                  <div className="min-w-0">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-rose-300/90 light:text-rose-700">
                      Protagonisti / Coppia
                    </span>
                    <p className="font-serif font-bold text-sm sm:text-base text-rose-100 light:text-rose-950 leading-snug break-words">
                      {book.characters}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCharactersInput(book.characters || '');
                    setEditingCharacters(true);
                  }}
                  className="p-1.5 rounded-lg text-stone-400 light:text-stone-500 hover:text-rose-300 light:hover:text-rose-700 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                  title="Modifica protagonisti o coppia"
                  aria-label="Modifica protagonisti o coppia"
                >
                  <Pencil size={13} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCharactersInput('');
                  setEditingCharacters(true);
                }}
                className="w-full px-3.5 py-2 rounded-xl border border-dashed border-stone-750 light:border-stone-300 bg-stone-850/40 light:bg-stone-50/60 hover:border-rose-400/45 light:hover:border-rose-300 hover:bg-rose-500/[0.04] flex items-center gap-2 text-xs text-stone-400 light:text-stone-600 hover:text-rose-200 light:hover:text-rose-800 transition-colors cursor-pointer text-left"
              >
                <Heart size={13} className="text-rose-400/80 light:text-rose-500 shrink-0" />
                <span>Aggiungi protagonisti o coppia della storia...</span>
              </button>
            )}

            {/* 1. SEZIONE AVANZAMENTO RAPIDO SE IN LETTURA */}
            {book.status === 'reading' && (
              <div className="bg-amber-500/10 light:bg-amber-50/80 border border-amber-500/25 light:border-amber-300/80 rounded-2xl p-3.5 sm:p-4 space-y-2.5 shadow-xs transition-all">
                {editingProgress ? (
                  /* MODALITÀ MODIFICA MANUALE DELLE PAGINE */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-1.5 font-semibold text-amber-300 light:text-amber-800">
                        <Flame size={14} className="text-amber-400 light:text-amber-600 shrink-0" />
                        <span>Modifica pagina letta</span>
                      </div>
                      {previewPercent !== null && (
                        <span className="px-2 py-0.5 rounded-full text-xs font-black bg-amber-500/25 light:bg-amber-200/80 text-amber-300 light:text-amber-900 border border-amber-500/40 light:border-amber-300 tabular-nums">
                          {previewPercent}% completato
                        </span>
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const val = parseInt(progressInput, 10);
                        if (!isNaN(val)) handleSaveReadPages(val);
                      }}
                      className="space-y-2.5"
                    >
                      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                          <span className="text-xs text-stone-400 light:text-stone-600 font-medium">Pagina:</span>
                          <input
                            type="number"
                            min="0"
                            max={book.pages || undefined}
                            value={progressInput}
                            onChange={(e) => setProgressInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingProgress(false);
                            }}
                            autoFocus
                            placeholder="0"
                            className="w-28 px-3 py-1.5 bg-stone-900 light:bg-white border-2 border-amber-500 rounded-xl text-base sm:text-sm font-bold text-stone-100 light:text-stone-900 outline-none focus:ring-2 focus:ring-amber-400/50 tabular-nums shadow-inner"
                          />
                          {book.pages && book.pages > 0 && (
                            <span className="text-xs text-stone-400 light:text-stone-600 font-medium">
                              di {book.pages} tot.
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="submit"
                            disabled={savingProgress}
                            className="flex items-center gap-1 px-3.5 py-1.5 btn-amber text-stone-950 font-semibold text-xs rounded-xl transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                          >
                            {savingProgress ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} className="stroke-[3]" />}
                            <span>Salva</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setProgressInput(book.read_pages ? String(book.read_pages) : '');
                              setEditingProgress(false);
                            }}
                            className="px-3 py-1.5 rounded-xl border border-stone-700 light:border-stone-300 text-stone-300 light:text-stone-700 hover:bg-stone-800 light:hover:bg-stone-100 text-xs font-medium transition-colors cursor-pointer"
                          >
                            Annulla
                          </button>
                        </div>
                      </div>

                      {/* Barra di anteprima reattiva durante la digitazione */}
                      {book.pages && book.pages > 0 && (
                        <div className="w-full bg-stone-800/90 light:bg-stone-200/90 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-amber-400 h-full rounded-full transition-all duration-150"
                            style={{
                              width: `${previewPercent !== null ? previewPercent : 0}%`,
                            }}
                          />
                        </div>
                      )}
                    </form>
                  </div>
                ) : (
                  /* MODALITÀ VISUALIZZAZIONE NORMALE CON PERCENTUALE E ACCESSO RAPIDO */
                  <>
                    <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-300 light:text-amber-800">
                          <Flame size={14} className="text-amber-400 light:text-amber-600 shrink-0" />
                          <span>Progresso di lettura</span>
                        </div>
                        {readingDuration && (
                          <div className="flex items-center gap-1 text-[11px] font-medium text-amber-300/85 light:text-amber-800/85">
                            <Clock size={11} className="text-amber-400 light:text-amber-600 shrink-0" />
                            <span>{readingDuration}</span>
                            {readingStartDateFormatted && (
                              <span className="opacity-75">({readingStartDateFormatted})</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setProgressInput(book.read_pages ? String(book.read_pages) : '');
                            setEditingProgress(true);
                          }}
                          className="group flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-stone-900/80 light:bg-white border border-amber-500/30 light:border-amber-300/80 hover:border-amber-400 text-stone-200 light:text-stone-800 transition-all cursor-pointer shadow-xs active:scale-95"
                          title="Clicca per inserire la pagina esatta"
                        >
                          <span className="font-bold tabular-nums text-xs text-amber-300 light:text-amber-900">
                            Pag. {book.read_pages || 0}
                            {book.pages ? ` di ${book.pages}` : ''}
                          </span>
                          {readingPercent !== null && (
                            <span className="px-1.5 py-0.2 rounded-full text-[11px] font-black bg-amber-500/20 light:bg-amber-100 text-amber-300 light:text-amber-800 tabular-nums">
                              {readingPercent}%
                            </span>
                          )}
                          <Pencil size={11} className="text-stone-400 group-hover:text-amber-400 transition-colors shrink-0 ml-0.5" />
                        </button>
                      </div>
                    </div>

                    {/* Barra di progresso grafica con animazione fluida */}
                    {book.pages && book.pages > 0 && (
                      <div
                        onClick={() => {
                          setProgressInput(book.read_pages ? String(book.read_pages) : '');
                          setEditingProgress(true);
                        }}
                        className="w-full bg-stone-950/70 light:bg-stone-200/90 h-2 rounded-full cursor-pointer group"
                        title="Clicca per modificare la pagina"
                      >
                        <div
                          className={`bg-gradient-to-r from-amber-300 via-amber-500 to-orange-600 h-full rounded-full transition-all duration-300 group-hover:brightness-110 ${readingPercent && readingPercent > 0 ? 'shadow-[0_0_10px_1px_rgba(249,115,22,0.55)]' : ''}`}
                          style={{
                            width: `${readingPercent !== null ? readingPercent : 0}%`,
                          }}
                        />
                      </div>
                    )}

                    {/* Controlli rapidi: Avanza +10/+25/+50 e tasto Finito separati per evitare tocchi accidentali */}
                    <div className="pt-1.5 space-y-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] text-stone-400 light:text-stone-600 font-medium">Avanza:</span>
                        {[10, 25, 50].map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => handleQuickAddPages(num)}
                            className="text-xs px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 light:text-amber-800 font-bold border border-amber-500/30 cursor-pointer active:scale-95 tabular-nums transition-colors"
                            title={`Aggiungi ${num} pagine lette`}
                          >
                            +{num}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-amber-500/15 light:border-amber-200/60">
                        <span className="text-[11px] text-stone-400 light:text-stone-600">
                          Hai terminato il libro?
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowFinishDialog(true)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 light:text-emerald-700 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer active:scale-95"
                          title="Ho finito di leggere tutto il libro! Segna come Letto"
                        >
                          <CheckCircle2 size={12} />
                          <span>Finito</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* 3. STATO DI LETTURA E VALUTAZIONE PERSONALE */}
            <div className="bg-stone-850/60 light:bg-stone-50/70 border border-stone-800 light:border-stone-200 rounded-2xl p-3 sm:p-4 space-y-2.5">
              <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-2 pb-2.5 border-b border-stone-800/80 light:border-stone-200/80">
                <span className="text-xs font-semibold text-stone-300 light:text-stone-700">
                  Stato nella tua libreria:
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'want', label: 'Da leggere' },
                      { value: 'reading', label: 'In lettura' },
                      { value: 'completed', label: 'Completato' },
                    ] as const
                  ).map((opt) => {
                    const active = book.status === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleStatusChange(opt.value)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${active
                            ? opt.value === 'reading'
                              ? 'bg-amber-500/20 light:bg-amber-100 text-amber-300 light:text-amber-800 border-amber-500/40'
                              : opt.value === 'completed'
                                ? 'bg-emerald-500/20 light:bg-emerald-100 text-emerald-300 light:text-emerald-800 border-emerald-500/40'
                                : 'bg-sky-500/20 light:bg-sky-100 text-sky-300 light:text-sky-800 border-sky-500/40'
                            : 'bg-stone-900/70 light:bg-white text-stone-400 light:text-stone-600 border-stone-750 light:border-stone-200 hover:text-stone-200'
                          }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Controllo Priorità se il libro è nella lista Da Leggere */}
              {book.status === 'want' && priorityRank !== undefined && (
                <div className="p-2.5 rounded-xl bg-sky-950/40 light:bg-sky-50 border border-sky-500/25 flex flex-col xs:flex-row xs:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg shrink-0 flex items-center justify-center font-bold text-xs shadow-xs ${
                        priorityRank === 1
                          ? 'bg-gradient-to-br from-amber-400 to-amber-500 text-stone-950 ring-1 ring-amber-300'
                          : 'bg-sky-500/20 text-sky-300 light:text-sky-800 border border-sky-500/30'
                      }`}
                    >
                      #{priorityRank}
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-stone-100 light:text-stone-900 block truncate">
                        {priorityRank === 1 ? '★ Prossima lettura in programma' : `Priorità #${priorityRank} nella lista da leggere`}
                      </span>
                      <p className="text-[11px] text-stone-400 light:text-stone-600 truncate">
                        {priorityRank === 1
                          ? 'Questo è il 1° libro che leggerai'
                          : `Posizione ${priorityRank} di ${totalWantCount || 'varie'} libri da leggere`}
                      </p>
                    </div>
                  </div>

                  {onShiftPriority && totalWantCount && totalWantCount > 1 && (
                    <div className="flex items-center gap-1.5 self-end xs:self-auto shrink-0">
                      {priorityRank !== 1 && (
                        <button
                          type="button"
                          onClick={() => onShiftPriority('first')}
                          className="px-2 py-1 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-stone-950 transition-colors cursor-pointer"
                          title="Metti come prima lettura assoluta"
                        >
                          ★ 1°
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={priorityRank === 1}
                        onClick={() => onShiftPriority('left')}
                        className="w-7 h-7 rounded-lg bg-stone-800 light:bg-white border border-stone-700 light:border-stone-300 text-stone-200 light:text-stone-800 hover:border-amber-500/50 disabled:opacity-20 flex items-center justify-center text-sm font-bold cursor-pointer"
                        title="Sposta prima (aumenta priorità)"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        disabled={priorityRank === totalWantCount}
                        onClick={() => onShiftPriority('right')}
                        className="w-7 h-7 rounded-lg bg-stone-800 light:bg-white border border-stone-700 light:border-stone-300 text-stone-200 light:text-stone-800 hover:border-amber-500/50 disabled:opacity-20 flex items-center justify-center text-sm font-bold cursor-pointer"
                        title="Sposta dopo (diminuisci priorità)"
                      >
                        ›
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Valutazione con stelle (solo per i libri già letti, bloccata di default se già votato) */}
              {book.status === 'completed' && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-stone-300 light:text-stone-700 font-semibold">
                    La tua valutazione:
                  </span>
                  <div className="flex items-center gap-2">
                    <StarRating
                      value={book.rating}
                      readOnly={book.rating > 0 && !editingRating}
                      onChange={async (newRating) => {
                        const updated = { ...book, rating: newRating };
                        setBook(updated);
                        setEditingRating(false);
                        onUpdateBook(updated);
                        await supabase
                          .from('books')
                          .update({ rating: newRating, updated_at: new Date().toISOString() })
                          .eq('id', book.id);
                      }}
                      size={19}
                    />
                    {book.rating > 0 && (
                      <button
                        type="button"
                        onClick={() => setEditingRating((v) => !v)}
                        className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-300 light:text-stone-700 border border-stone-700 light:border-stone-300 cursor-pointer transition-colors"
                      >
                        {editingRating ? 'Blocca' : 'Cambia'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. SEZIONE TRAMA E SINOSSI (VERIFICATA IN ITALIANO + RICERCA MULTI-FONTE) */}
            <div className="bg-stone-850/90 light:bg-stone-50/90 border border-stone-800 light:border-stone-200/90 rounded-2xl p-3.5 sm:p-4 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-amber-500/15 light:bg-amber-100 border border-amber-500/30 light:border-amber-300 flex items-center justify-center text-amber-400 light:text-amber-700">
                    <FileText size={13} />
                  </div>
                  <h4 className="font-serif font-bold text-sm sm:text-base text-stone-100 light:text-stone-900">
                    Trama del libro
                  </h4>
                  {bookDetails?.source && bookDetails.description && (
                    <span className="hidden sm:inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-800 light:bg-stone-200/80 text-stone-400 light:text-stone-600 border border-stone-700 light:border-stone-300">
                      da {bookDetails.source}
                    </span>
                  )}
                </div>

                {bookDetails?.description && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {/* Tasto Cerca Online (Google Books + Wikipedia IT + Open Library) */}
                    <button
                      type="button"
                      onClick={() => handleOpenSearchModal()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-stone-800/90 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-300 light:text-stone-700 hover:text-amber-400 light:hover:text-amber-600 border border-stone-700/80 light:border-stone-300/80 transition-all cursor-pointer shadow-xs"
                      title="Cerca edizioni e trame verificate nei cataloghi online"
                    >
                      <Search size={12} className="text-amber-400 light:text-amber-600" />
                      <span>Cerca trama online</span>
                    </button>

                    {/* Tasto Modifica Manuale */}
                    <button
                      type="button"
                      onClick={handleOpenEditPlot}
                      className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-lg bg-stone-800/90 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-300 light:text-stone-700 hover:text-amber-400 light:hover:text-amber-600 border border-stone-700/80 light:border-stone-300/80 transition-all cursor-pointer shadow-xs"
                      title="Modifica o scrivi la trama manualmente"
                    >
                      <Pencil size={12} />
                      <span className="hidden xs:inline">Modifica</span>
                    </button>

                    {/* Tasto Rimuovi Trama Errata */}
                    <button
                      type="button"
                      onClick={() => setConfirmingRemovePlot(true)}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-red-400 hover:bg-stone-800 light:hover:bg-stone-200/70 transition-colors cursor-pointer"
                      title="Rimuovi trama errata"
                      aria-label="Rimuovi trama errata"
                    >
                      <Trash2 size={13} />
                    </button>

                    {/* Tasto Ricarica Automatica */}
                    <button
                      type="button"
                      onClick={handleRefreshDetails}
                      disabled={loadingDetails}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-amber-400 hover:bg-stone-800 light:hover:bg-stone-200/70 transition-colors cursor-pointer disabled:opacity-40"
                      title="Ricarica trama automatica dai cataloghi"
                      aria-label="Ricarica trama automatica"
                    >
                      <RefreshCw
                        size={13}
                        className={loadingDetails ? 'animate-spin text-amber-400' : ''}
                      />
                    </button>
                  </div>
                )}
              </div>

              {loadingDetails ? (
                <div className="py-3 space-y-2">
                  <div className="flex items-center gap-2 text-xs text-amber-400 light:text-amber-700 font-medium">
                    <Loader2 size={14} className="animate-spin" />
                    <span>Ricerca della trama in italiano...</span>
                  </div>
                  <div className="space-y-1.5 animate-pulse">
                    <div className="h-2.5 bg-stone-800 light:bg-stone-200 rounded w-full" />
                    <div className="h-2.5 bg-stone-800 light:bg-stone-200 rounded w-11/12" />
                    <div className="h-2.5 bg-stone-800 light:bg-stone-200 rounded w-4/5" />
                  </div>
                </div>
              ) : bookDetails?.description ? (
                <div>
                  <div className="relative">
                    <div
                      className={`space-y-4 font-serif text-[13px] sm:text-[13.5px] text-stone-200 light:text-stone-850 leading-[1.8] tracking-[0.015em] transition-all duration-300 ${
                        !plotExpanded && bookDetails.description.length > 280
                          ? 'max-h-36 sm:max-h-44 overflow-hidden'
                          : ''
                      }`}
                    >
                      {plotParagraphs.map((paragraph, idx) => {
                        const isQuote =
                          paragraph.startsWith('«') ||
                          paragraph.startsWith('"') ||
                          paragraph.startsWith('“');
                        return (
                          <p
                            key={idx}
                            className={`whitespace-pre-line ${
                              isQuote
                                ? 'italic text-amber-300/90 light:text-amber-900 border-l-2 border-amber-500/40 pl-3 py-1 my-1'
                                : ''
                            }`}
                          >
                            {paragraph}
                          </p>
                        );
                      })}
                    </div>
                    {!plotExpanded && bookDetails.description.length > 280 && (
                      <div className="absolute bottom-0 left-0 right-0 h-14 bg-gradient-to-t from-stone-850 light:from-stone-50 to-transparent pointer-events-none" />
                    )}
                  </div>
                  {bookDetails.description.length > 280 && (
                    <button
                      type="button"
                      onClick={() => setPlotExpanded((prev) => !prev)}
                      className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-amber-400 light:text-amber-700 hover:text-amber-300 cursor-pointer select-none"
                    >
                      {plotExpanded ? (
                        <>
                          <span>Mostra meno</span>
                          <ChevronUp size={14} />
                        </>
                      ) : (
                        <>
                          <span>Leggi tutta la trama</span>
                          <ChevronDown size={14} />
                        </>
                      )}
                    </button>
                  )}
                </div>
              ) : (
                <div className="py-2 text-xs text-stone-300 light:text-stone-600 space-y-2.5">
                  <p>
                    Nessuna trama verificata trovata automaticamente per questo libro. Puoi cercarla tra le edizioni online o incollarla manualmente:
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleOpenSearchModal()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/20 light:bg-amber-100 text-amber-300 light:text-amber-800 border border-amber-500/35 hover:bg-amber-500/30 font-semibold cursor-pointer transition-all active:scale-95 shadow-xs"
                    >
                      <Search size={13} />
                      <span>Cerca trama online</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenEditPlot}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-800 light:bg-stone-200 text-stone-200 light:text-stone-800 border border-stone-700 light:border-stone-300 hover:bg-stone-750 font-medium cursor-pointer transition-all active:scale-95 shadow-xs"
                    >
                      <Pencil size={13} />
                      <span>Inserisci trama manualmente</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshDetails}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-800/60 light:bg-stone-100 text-stone-400 light:text-stone-600 hover:text-stone-200 border border-stone-750 light:border-stone-300 font-medium cursor-pointer"
                      title="Riprova ricerca automatica"
                    >
                      <Sparkles size={12} className="text-amber-400" />
                      <span>Riprova auto</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <BookTagsEditor tags={book.tags || []} onChange={handleTagsChange} />

            {/* Data inizio lettura se in lettura */}
            {book.status === 'reading' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-stone-400 light:text-stone-500 bg-stone-850/50 light:bg-stone-100/70 p-2.5 sm:p-3 rounded-xl border border-stone-800 light:border-stone-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <Clock size={14} className="text-amber-400 light:text-amber-600 shrink-0" />
                    <span className="truncate">
                      <strong className="text-amber-300 light:text-amber-800 font-semibold">
                        {readingDuration || 'In lettura'}
                      </strong>
                      {readingStartDateFormatted && (
                        <span className="ml-1 opacity-80">(dal {readingStartDateFormatted})</span>
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!startDateInput && effectiveStartedAt) {
                        setStartDateInput(new Date(effectiveStartedAt).toISOString().split('T')[0]);
                      }
                      setEditingStartDate((v) => !v);
                    }}
                    className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-300 light:text-stone-700 border border-stone-700 light:border-stone-300 cursor-pointer transition-colors shrink-0"
                  >
                    {editingStartDate ? 'Chiudi' : 'Modifica data'}
                  </button>
                </div>

                {editingStartDate && (
                  <div className="p-3 bg-stone-900/90 light:bg-white rounded-xl border border-amber-500/30 flex items-center gap-2 flex-wrap text-xs shadow-inner">
                    <span className="text-stone-400 light:text-stone-600 font-medium">Iniziato il:</span>
                    <input
                      type="date"
                      value={startDateInput}
                      onChange={(e) => setStartDateInput(e.target.value)}
                      className="px-2.5 py-1 bg-stone-950 light:bg-stone-50 border border-stone-700 light:border-stone-300 rounded-lg text-stone-100 light:text-stone-900 text-base sm:text-xs focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveStartDate()}
                      className="px-3 py-1 btn-amber text-stone-950 font-semibold rounded-lg text-xs cursor-pointer active:scale-95 transition-all"
                    >
                      Salva data
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Data di lettura se completato */}
            {book.status === 'completed' && book.read_at && (
              <div className="flex items-center gap-2 text-xs text-stone-400 light:text-stone-500 bg-stone-850/50 light:bg-stone-100/70 p-2.5 sm:p-3 rounded-xl border border-stone-800 light:border-stone-200 flex-wrap">
                <Calendar size={14} className="text-emerald-400 light:text-emerald-600 shrink-0" />
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span>
                    Completato il{' '}
                    <strong className="text-stone-200 light:text-stone-800 font-semibold">
                      {new Date(book.read_at).toLocaleDateString('it-IT', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </strong>
                  </span>
                  {completedDaysAgo && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 light:bg-emerald-100 text-emerald-400 light:text-emerald-800 border border-emerald-500/30 light:border-emerald-300">
                      {completedDaysAgo}
                    </span>
                  )}
                  {completedReadingDuration && (
                    <span className="text-stone-300 light:text-stone-600 font-medium text-[11px] inline-flex items-center gap-1">
                      · ⏱️ letto in {completedReadingDuration}
                    </span>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Footer con azioni del libro: Note, Modifica, Elimina */}
          <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0.75rem))] sm:p-4 border-t border-stone-800 light:border-stone-200 shrink-0 bg-stone-900 light:bg-white">
            <button
              type="button"
              onClick={() => setNotesModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 light:bg-amber-50 hover:bg-amber-500/25 light:hover:bg-amber-100 text-amber-300 light:text-amber-800 text-xs font-semibold border border-amber-500/30 light:border-amber-300 transition-colors cursor-pointer shadow-xs active:scale-95"
            >
              <StickyNote size={14} className="text-amber-400 light:text-amber-600 shrink-0" />
              <span>Note e Citazioni ({book.notes_count || 0})</span>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onEditBook(book);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-stone-300 light:text-stone-700 hover:text-amber-400 light:hover:text-amber-700 bg-stone-800/80 light:bg-stone-100 hover:bg-stone-800 light:hover:bg-stone-200 border border-stone-700/70 light:border-stone-300 transition-colors cursor-pointer"
                title="Modifica libro"
              >
                <Pencil size={13} />
                <span>Modifica</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteBook(book.id)}
                className="p-2 rounded-xl text-stone-400 hover:text-red-400 hover:bg-stone-800 light:hover:bg-stone-100 transition-colors cursor-pointer"
                title="Elimina libro"
                aria-label="Elimina libro"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {notesModalOpen && (
        <BookNotesModal
          book={book}
          onClose={() => setNotesModalOpen(false)}
          onUpdateBook={(updated) => {
            setBook(updated);
            onUpdateBook(updated);
          }}
        />
      )}

      {/* Modale Ricerca Multi-Fonte Trama (Google Books + Wikipedia IT + Open Library) */}
      {showSearchModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-stone-950/85 light:bg-stone-900/60 backdrop-blur-sm z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-up"
          onClick={() => setShowSearchModal(false)}
        >
          <div
            className="bg-stone-900 light:bg-white rounded-t-3xl sm:rounded-2xl border-t sm:border border-stone-800 light:border-stone-200 max-w-xl w-full h-[94dvh] sm:h-auto sm:max-h-[85dvh] flex flex-col shadow-2xl overflow-hidden modal-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header del modal */}
            <div className="w-10 h-1 rounded-full bg-stone-700 light:bg-stone-300 mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className="p-4 border-b border-stone-800 light:border-stone-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 light:bg-amber-100 border border-amber-500/30 flex items-center justify-center text-amber-400 light:text-amber-700 shrink-0">
                  <Search size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-serif font-bold text-base text-stone-100 light:text-stone-900 leading-tight">
                    Cerca Trama nei Cataloghi Online
                  </h3>
                  <p className="text-xs text-stone-400 light:text-stone-500 truncate">
                    Google Books • Wikipedia Italia • Open Library
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSearchModal(false)}
                className="w-8 h-8 rounded-full bg-stone-800 light:bg-stone-100 border border-stone-700 light:border-stone-300 flex items-center justify-center text-stone-300 light:text-stone-600 hover:text-stone-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Barra di ricerca */}
            <div className="p-3.5 bg-stone-850/60 light:bg-stone-50 border-b border-stone-800 light:border-stone-200 shrink-0 space-y-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  executePlotSearch(searchQuery);
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Titolo, autore o parole chiave..."
                    className="w-full pl-3 pr-8 py-2 bg-stone-800 light:bg-white border border-stone-700 light:border-stone-300 rounded-xl text-stone-100 light:text-stone-900 text-base sm:text-sm focus:outline-none focus:border-amber-500/60"
                    autoFocus
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-200 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={searchingPlots || !searchQuery.trim()}
                  className="px-4 py-2 rounded-xl btn-amber disabled:opacity-50 text-stone-950 font-semibold text-sm flex items-center gap-1.5 cursor-pointer transition-all active:scale-95 shrink-0"
                >
                  {searchingPlots ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                  <span>Cerca</span>
                </button>
              </form>

              {/* Filtri per fonte e lingua (su righe avvolgibili per non tagliare i filtri lingua su mobile) */}
              <div className="flex flex-col gap-1.5 pt-0.5 text-[11px]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSelectedSourceFilter('all')}
                      className={`px-2 py-0.5 rounded-lg font-medium transition-colors cursor-pointer ${selectedSourceFilter === 'all'
                          ? 'bg-amber-500 text-stone-950 font-bold'
                          : 'bg-stone-800 light:bg-stone-200 text-stone-300 light:text-stone-700 hover:text-amber-400'
                        }`}
                    >
                      Tutti ({searchResults.length})
                    </button>
                    {(['Apple Books', 'Google Books', 'Wikipedia IT', 'Open Library'] as const).map((src) => {
                      const count = searchResults.filter((r) => r.source === src).length;
                      if (count === 0 && searchResults.length > 0) return null;
                      return (
                        <button
                          key={src}
                          type="button"
                          onClick={() => setSelectedSourceFilter(src)}
                          className={`px-2 py-0.5 rounded-lg font-medium transition-colors cursor-pointer ${selectedSourceFilter === src
                              ? 'bg-amber-500 text-stone-950 font-bold'
                              : 'bg-stone-800 light:bg-stone-200 text-stone-300 light:text-stone-700 hover:text-amber-400'
                            }`}
                        >
                          {src} {count > 0 && `(${count})`}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedLangFilter('all')}
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${selectedLangFilter === 'all'
                          ? 'bg-stone-700 light:bg-stone-300 text-amber-400 font-bold'
                          : 'bg-stone-800/80 light:bg-stone-200 text-stone-400 light:text-stone-600 hover:text-amber-400'
                        }`}
                    >
                      Tutte le lingue
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedLangFilter('it')}
                      className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${selectedLangFilter === 'it'
                          ? 'bg-emerald-600/30 text-emerald-300 font-bold border border-emerald-500/40'
                          : 'bg-stone-800/80 light:bg-stone-200 text-stone-400 light:text-stone-600 hover:text-emerald-400'
                        }`}
                    >
                      Solo 🇮🇹 Italiano
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 text-[11px]">
                  <span className="text-stone-500">Query rapida:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const q = book.title.trim();
                      setSearchQuery(q);
                      executePlotSearch(q);
                    }}
                    className="px-1.5 py-0.5 rounded bg-stone-800/80 light:bg-stone-200 text-stone-400 light:text-stone-600 hover:text-amber-400 cursor-pointer"
                  >
                    Solo titolo
                  </button>
                  {book.author && (
                    <button
                      type="button"
                      onClick={() => {
                        const q = `${book.title} ${book.author}`.trim();
                        setSearchQuery(q);
                        executePlotSearch(q);
                      }}
                      className="px-1.5 py-0.5 rounded bg-stone-800/80 light:bg-stone-200 text-stone-400 light:text-stone-600 hover:text-amber-400 cursor-pointer"
                    >
                      Titolo + Autore
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Lista dei risultati trovati */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
              {searchingPlots ? (
                <div className="py-14 flex flex-col items-center justify-center gap-3 text-stone-400 light:text-stone-500">
                  <Loader2 size={30} className="animate-spin text-amber-500" />
                  <span className="text-sm font-medium">Interrogazione in corso su Apple Books, Google Books, Wikipedia e Open Library...</span>
                </div>
              ) : searchResults.length > 0 ? (
                searchResults
                  .filter((res) => {
                    const matchSource = selectedSourceFilter === 'all' || res.source === selectedSourceFilter;
                    const matchLang = selectedLangFilter === 'all' || res.language === selectedLangFilter;
                    return matchSource && matchLang;
                  })
                  .map((res) => (
                    <div
                      key={res.id}
                      className="bg-stone-850/80 light:bg-stone-50 border border-stone-800 light:border-stone-200 rounded-2xl p-3.5 space-y-2.5 transition-all hover:border-amber-500/40"
                    >
                      <div className="flex items-start gap-3">
                        {res.coverUrl ? (
                          <img
                            src={res.coverUrl}
                            alt={res.title}
                            className="w-12 h-16 object-cover rounded-lg shrink-0 shadow-sm border border-stone-700/60 light:border-stone-300"
                          />
                        ) : (
                          <div className="w-12 h-16 rounded-lg bg-stone-800 light:bg-stone-200 flex items-center justify-center shrink-0 border border-stone-700/60 light:border-stone-300">
                            <BookMarked size={16} className="text-stone-500" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${res.source === 'Google Books'
                                  ? 'bg-amber-500/15 text-amber-300 light:text-amber-800 border-amber-500/30'
                                  : res.source === 'Apple Books'
                                    ? 'bg-rose-500/15 text-rose-300 light:text-rose-800 border-rose-500/30'
                                    : res.source === 'Wikipedia IT'
                                      ? 'bg-sky-500/15 text-sky-300 light:text-sky-800 border-sky-500/30'
                                      : 'bg-purple-500/15 text-purple-300 light:text-purple-800 border-purple-500/30'
                                }`}
                            >
                              {res.source}
                            </span>
                            {res.language === 'it' ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 light:text-emerald-800 border border-emerald-500/30">
                                🇮🇹 Italiano
                              </span>
                            ) : res.language === 'en' ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 light:text-indigo-800 border border-indigo-500/30">
                                🇬🇧 Lingua originale
                              </span>
                            ) : null}
                            {res.publishedDate && (
                              <span className="text-[11px] text-stone-400 light:text-stone-500">
                                • {res.publishedDate}
                              </span>
                            )}
                            {res.pageCount && (
                              <span className="text-[11px] text-stone-400 light:text-stone-500">
                                • {res.pageCount} pag.
                              </span>
                            )}
                          </div>

                          <h4 className="font-serif font-bold text-sm text-stone-100 light:text-stone-900 leading-snug mt-1">
                            {res.title}
                          </h4>
                          {res.authors.length > 0 && (
                            <p className="text-xs text-amber-400/90 light:text-amber-700 mt-0.5">
                              {res.authors.join(', ')}
                            </p>
                          )}
                          {res.publisher && (
                            <p className="text-[11px] text-stone-400 light:text-stone-500 mt-0.5 truncate">
                              Editore: {res.publisher}
                            </p>
                          )}
                        </div>
                      </div>

                      {res.description && (
                        <div className="space-y-2">
                          <div className="font-serif text-[12.5px] text-stone-200 light:text-stone-850 line-clamp-5 leading-[1.75] tracking-[0.015em] bg-stone-900/60 light:bg-white p-3 rounded-xl border border-stone-800/80 light:border-stone-200/80 space-y-2">
                            {formatPlotIntoParagraphs(res.description).slice(0, 3).map((p, idx) => (
                              <p key={idx}>{p}</p>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleApplyPlot(res)}
                            className="w-full py-2 px-3 rounded-xl btn-amber text-stone-950 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98]"
                          >
                            <Check size={14} strokeWidth={2.5} />
                            <span>Usa questa trama</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))
              ) : hasSearchedPlots ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-sm text-stone-400 light:text-stone-500">
                    Nessuna trama trovata per "{searchQuery}".
                  </p>
                  <p className="text-xs text-stone-500">
                    Prova a cercare usando solo il titolo o a incollare il testo manualmente.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSearchModal(false);
                      handleOpenEditPlot();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-800 light:bg-stone-200 text-stone-200 light:text-stone-800 font-medium text-xs hover:bg-stone-750 cursor-pointer"
                  >
                    <Pencil size={12} />
                    <span>Scrivi la trama manualmente</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Modale Inserimento/Modifica Manuale Trama */}
      {showEditPlotModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 bg-stone-950/85 light:bg-stone-900/60 backdrop-blur-sm z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-up"
          onClick={() => setShowEditPlotModal(false)}
        >
          <div
            className="bg-stone-900 light:bg-white rounded-t-3xl sm:rounded-2xl border-t sm:border border-stone-800 light:border-stone-200 max-w-lg w-full max-h-[92dvh] sm:max-h-[85dvh] flex flex-col shadow-2xl overflow-hidden modal-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-stone-700 light:bg-stone-300 mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className="p-4 border-b border-stone-800 light:border-stone-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 light:bg-amber-100 border border-amber-500/30 flex items-center justify-center text-amber-400 light:text-amber-700">
                  <Pencil size={15} />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-base text-stone-100 light:text-stone-900">
                    Modifica Trama
                  </h3>
                  <p className="text-xs text-stone-400 light:text-stone-500">
                    {book.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEditPlotModal(false)}
                className="w-8 h-8 rounded-full bg-stone-800 light:bg-stone-100 border border-stone-700 light:border-stone-300 flex items-center justify-center text-stone-300 light:text-stone-600 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom,1rem))] sm:pb-4 space-y-3 overflow-y-auto flex-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs text-stone-400 light:text-stone-600">
                  Puoi incollare la trama da un sito, riassunto o retro di copertina:
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (!customPlotText.trim()) return;
                    setCustomPlotText(formatPlotIntoParagraphs(customPlotText).join('\n\n'));
                    toast({ message: 'Paragrafi e spazi a capo formattati!', type: 'success' });
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-400 light:text-amber-700 hover:text-amber-300 bg-amber-500/15 light:bg-amber-100 hover:bg-amber-500/25 px-2.5 py-1 rounded-lg border border-amber-500/30 transition-all cursor-pointer shrink-0 active:scale-95 shadow-xs"
                  title="Aggiungi automaticamente gli spazi e vai a capo tra i paragrafi"
                >
                  <Sparkles size={12} />
                  <span>Formatta a capo</span>
                </button>
              </div>
              <textarea
                value={customPlotText}
                onChange={(e) => setCustomPlotText(e.target.value)}
                placeholder="Incolla o scrivi qui la trama del libro..."
                rows={8}
                className="w-full p-3.5 bg-stone-850 light:bg-stone-50 border border-stone-700 light:border-stone-300 rounded-xl text-stone-100 light:text-stone-900 font-serif text-base sm:text-sm leading-relaxed focus:outline-none focus:border-amber-500/60 resize-y"
                autoFocus
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEditPlotModal(false)}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-stone-400 hover:text-stone-200 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="button"
                  onClick={handleSaveCustomPlot}
                  className="px-4 py-2 rounded-xl btn-amber text-stone-950 font-semibold text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                >
                  <Check size={14} />
                  <span>Salva Trama</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}

