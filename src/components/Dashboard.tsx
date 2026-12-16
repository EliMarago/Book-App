import { useEffect, useState, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import {
  BookOpen,
  Plus,
  LogOut,
  Library,
  Search,
  BookMarked,
  Trophy,
  Bookmark,
  Flame,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Sun,
  Moon,
  SunMoon,
  ArrowUpDown,
  ChevronDown,
  Database,
  Calendar,
  X,
  LayoutGrid,
  Pencil,
  BarChart3,
  Ban,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/hooks/useTheme';
import { supabase, safeRefreshSession, type Book } from '@/lib/supabase';
import { matchesBookSearch } from '@/lib/bookSearch';
import {
  getStoredDates,
  removeBookDate,
  getStoredPages,
  removeBookPages,
  getStoredReadPages,
  removeBookReadPages,
  getStoredPlots,
  getStoredTags,
  getStoredCharacters,
  getStoredStartedReadingDates,
  getStoredRereads,
  getStoredDnfReasons,
  saveBookStartedReadingDate,
  removeBookStartedReadingDate,
  syncBookStartedReadingToSupabase,
  removeBookPlot,
  fetchNotesMetadataFromSupabase,
  markLocalMutation,
  isRecentLocalMutation,
} from '@/lib/bookDates';
import { checkForAppUpdate } from '@/lib/pwaUpdater';
import { BookCard } from './BookCard';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { EmptyReadingShelf } from './EmptyReadingShelf';
import { ReadingChallenge } from './ReadingChallenge';
import { READER_AVATARS, getStoredProfileAvatar } from '@/lib/profileAvatars';

const loadBookshelfView = () =>
  import('./BookshelfView').then((m) => ({ default: m.BookshelfView }));

// Se l'utente apre abitualmente l'app in vista Scaffale, avvia subito il download parallelo del chunk
try {
  if (typeof window !== 'undefined' && localStorage.getItem('bookshelf_display_mode') === 'shelf') {
    void loadBookshelfView();
  }
} catch {
  // ignore
}

const BookshelfView = lazy(loadBookshelfView);
const ReadBooksByYear = lazy(() =>
  import('./ReadBooksByYear').then((m) => ({ default: m.ReadBooksByYear }))
);
const ProfileSettingsModal = lazy(() =>
  import('./ProfileSettingsModal').then((m) => ({ default: m.ProfileSettingsModal }))
);
const BookDetailModal = lazy(() =>
  import('./BookDetailModal').then((m) => ({ default: m.BookDetailModal }))
);
const AddBookModal = lazy(() =>
  import('./AddBookModal').then((m) => ({ default: m.AddBookModal }))
);
const BackupManager = lazy(() =>
  import('./BackupManager').then((m) => ({ default: m.BackupManager }))
);
const ReadingStatsModal = lazy(() =>
  import('./ReadingStatsModal').then((m) => ({ default: m.ReadingStatsModal }))
);
import { useReadingGoals } from '@/hooks/useReadingGoals';
import { useBookPriority } from '@/hooks/useBookPriority';
import { useUserPreferences, getStoredUserPreferences } from '@/hooks/useUserPreferences';
import { orderWantBooks } from '@/lib/bookPriority';
import { useToast } from './Toast';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { LibrarySkeleton } from './Skeletons';
import { SORT_OPTIONS, sortBooks, getStoredSort, storeSort, type SortKey } from '@/lib/sortBooks';
import { APP_VERSION_LABEL } from '@/version';

// Tempo a disposizione per annullare l'eliminazione di un libro
const UNDO_DELETE_MS = 6000;
// Intervallo minimo tra sincronizzazioni automatiche in background quando si riapre l'app (5 minuti)
const AUTO_SYNC_COOLDOWN_MS = 5 * 60 * 1000;
const BOOKS_CACHE_KEY = 'bookapp_cached_books_v1';

function getBooksCacheKey(userId?: string): string {
  return userId ? `${BOOKS_CACHE_KEY}_${userId}` : BOOKS_CACHE_KEY;
}

function getCachedBooks(userId?: string): Book[] {
  try {
    if (userId) {
      const scopedRaw = localStorage.getItem(getBooksCacheKey(userId));
      if (scopedRaw) {
        const parsed = JSON.parse(scopedRaw);
        if (Array.isArray(parsed)) return parsed;
      }
    }
    const raw = localStorage.getItem(BOOKS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    if (userId) {
      return parsed.filter((b: Book) => !b.user_id || b.user_id === userId);
    }
    return parsed;
  } catch {
    return [];
  }
}

function saveCachedBooks(books: Book[], userId?: string) {
  try {
    localStorage.setItem(getBooksCacheKey(userId), JSON.stringify(books));
  } catch {
    // ignore quota errors
  }
}

type ViewTab = 'all' | 'reading' | 'completed' | 'want';

export function Dashboard() {
  const { signOut, user, session, authReady } = useAuth();
  const userId = user?.id;
  const { isDark, themePreference, toggleTheme } = useTheme();
  const { toast } = useToast();
  const {
    priorityOrder,
    setPriority,
    sortWantBooks,
    shiftBook,
    reorderOnDrop,
    bestBooksOrder,
    setBestBooksOrder,
    refreshPriority,
  } = useBookPriority();
  const [isReorderingWantCards, setIsReorderingWantCards] = useState(false);
  const [draggedCardBookId, setDraggedCardBookId] = useState<string | null>(null);
  const [dragOverCardBookId, setDragOverCardBookId] = useState<string | null>(null);
  const [rawBooks, setBooks] = useState<Book[]>(() => getCachedBooks(userId));
  const rawBooksRef = useRef<Book[]>(rawBooks);
  rawBooksRef.current = rawBooks;
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const pendingDeletes = useRef<Map<string, { book: Book; timer: ReturnType<typeof setTimeout> }>>(new Map());
  const [sortBy, setSortBy] = useState<SortKey>(() => getStoredSort());
  const [loading, setLoading] = useState<boolean>(() => rawBooks.length === 0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  useBodyScrollLock(showBackupModal || showSignOutConfirm);
  const [profileAvatar, setProfileAvatar] = useState(() =>
    getStoredProfileAvatar((user?.user_metadata?.avatar_icon as string | undefined) ?? null)
  );

  useEffect(() => {
    setProfileAvatar(
      getStoredProfileAvatar((user?.user_metadata?.avatar_icon as string | undefined) ?? null)
    );
  }, [user?.user_metadata]);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [inspectingBook, setInspectingBook] = useState<Book | null>(null);
  const { preferences, updatePreferences } = useUserPreferences();
  const [activeTab, setActiveTab] = useState<ViewTab>(() => getStoredUserPreferences().defaultTab);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'shelf'>(() => {
    try {
      const saved = localStorage.getItem('bookshelf_display_mode');
      return saved === 'shelf' ? 'shelf' : 'grid';
    } catch {
      return 'grid';
    }
  });

  const handleViewModeChange = (mode: 'grid' | 'shelf') => {
    setViewMode(mode);
    try {
      localStorage.setItem('bookshelf_display_mode', mode);
    } catch {
      // ignore
    }
  };

  const { goals, setGoal, refreshGoals } = useReadingGoals();

  // Scorrimento fluido verso la sezione selezionata
  const scrollToSection = useCallback((tab: ViewTab) => {
    // Se l'utente seleziona "Tutti", riporta la vista in cima alla pagina principale
    if (tab === 'all') {
      window.scrollTo({
        top: 0,
        behavior: 'smooth',
      });
      return;
    }

    const getTarget = (): HTMLElement | null => {
      return (
        document.getElementById(`section-${tab}`) ||
        document.getElementById(`section-${tab}-in-all`) ||
        document.getElementById('search-filter-bar')
      );
    };

    const doScroll = (element: HTMLElement) => {
      // Header non-sticky a scorrimento naturale su tutti i dispositivi
      const headerOffset = 16;
      const elementPosition = element.getBoundingClientRect().top;
      const offsetPosition = elementPosition + window.pageYOffset - headerOffset;

      window.scrollTo({
        top: Math.max(0, offsetPosition),
        behavior: 'smooth',
      });
    };

    // Se l'elemento esiste già nel DOM ed è già attivo il tab, scrolla subito
    const existing = getTarget();
    if (existing && activeTab === tab) {
      doScroll(existing);
      return;
    }

    // Se stiamo cambiando tab, attendiamo che React aggiorni il DOM
    setTimeout(() => {
      const el = getTarget();
      if (el) {
        doScroll(el);
      }
    }, 60);
  }, [activeTab]);

  // Feedback tattile stile Apple Taptic Engine su dispositivi supportati
  const triggerHaptic = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // Vibrazione non supportata: nessun problema
    }
  }, []);

  const handleSelectTab = useCallback(
    (tab: ViewTab, forceScroll = false) => {
      triggerHaptic();
      // Se l'utente clicca dalla barra di navigazione inferiore sul tab già attivo, torna sempre in cima alla pagina
      if (forceScroll && activeTab === tab) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      setActiveTab(tab);

      // Scorrimento automatico solo se richiesto esplicitamente dalla barra inferiore
      if (forceScroll) {
        scrollToSection(tab);
      }
    },
    [activeTab, scrollToSection, triggerHaptic]
  );

  // I libri in attesa di eliminazione definitiva restano nascosti anche dopo una sincronizzazione
  const books = useMemo(
    () => (pendingDeleteIds.length ? rawBooks.filter((b) => !pendingDeleteIds.includes(b.id)) : rawBooks),
    [rawBooks, pendingDeleteIds]
  );

  const loadInFlightRef = useRef(false);
  const lastSyncTimestampRef = useRef<number>(0);

  const loadBooks = useCallback(
    async (showFullLoader = false, options?: { silent?: boolean; force?: boolean; manual?: boolean }) => {
      const silent = options?.silent ?? false;
      const force = options?.force ?? false;
      const manual = options?.manual ?? false;

      if (!authReady || !userId) {
        return;
      }

      if (loadInFlightRef.current && !force) {
        return;
      }

      if (!showFullLoader && !force && Date.now() - lastSyncTimestampRef.current < AUTO_SYNC_COOLDOWN_MS) {
        return;
      }

      loadInFlightRef.current = true;
      if (showFullLoader) {
        setLoading(true);
      }
      if (!silent) {
        setIsSyncing(true);
      }

      try {
        // Controlla nuove versioni dell'app solo quando richiesto manualmente (il SW verifica già in autonomia)
        if (manual) {
          checkForAppUpdate().catch(() => {});
          window.dispatchEvent(new CustomEvent('bookapp:sync-now'));
          void refreshPriority(true);
          void refreshGoals(true);
        }

        const fetchBooksQuery = () =>
          supabase
            .from('books')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

        // Esegue la query dei libri e quella dei metadati note IN PARALLELO anziché in sequenza
        const [
          initialBooksRes,
          storedLocalDates,
          storedLocalPages,
          storedLocalReadPages,
          storedLocalPlots,
          storedLocalTags,
          storedLocalCharacters,
          storedLocalStartedDates,
          storedLocalRereads,
          storedLocalDnfReasons,
          initialNotesMeta,
        ] = await Promise.all([
          fetchBooksQuery(),
          getStoredDates(),
          getStoredPages(),
          getStoredReadPages(),
          getStoredPlots(),
          getStoredTags(),
          getStoredCharacters(),
          getStoredStartedReadingDates(),
          getStoredRereads(),
          getStoredDnfReasons(),
          fetchNotesMetadataFromSupabase(),
        ]);

        let booksRes = initialBooksRes;
        let notesMeta = initialNotesMeta;

        // Se la query fallisce per token JWT scaduto al risveglio su mobile, rinfresca la sessione e riprova una volta
        if (booksRes.error) {
          const msg = (booksRes.error.message || '').toLowerCase();
          const code = (booksRes.error as { code?: string }).code || '';
          const isAuthErr =
            msg.includes('jwt') ||
            msg.includes('expired') ||
            msg.includes('unauthorized') ||
            code === 'PGRST301' ||
            code === '401';

          if (isAuthErr && navigator.onLine) {
            const { session: refreshedSession } = await safeRefreshSession(true);
            if (refreshedSession) {
              const [retryBooksRes, retryNotesMeta] = await Promise.all([
                fetchBooksQuery(),
                notesMeta.ok ? Promise.resolve(notesMeta) : fetchNotesMetadataFromSupabase(),
              ]);
              booksRes = retryBooksRes;
              notesMeta = retryNotesMeta;
            }
          }
        }

        // CRITICO: se la query libri fallisce, NON sovrascrivere mai stato e cache locale con array vuoto!
        if (booksRes.error) {
          console.error('Errore caricamento libri da Supabase:', booksRes.error);
          setSyncError(
            navigator.onLine
              ? 'Sincronizzazione con il cloud non riuscita. Mostro i dati salvati sul dispositivo.'
              : 'Sei offline: mostro i libri salvati in memoria sul dispositivo.'
          );
          return;
        }

        const data = booksRes.data ?? [];
        const prevMap = new Map(rawBooksRef.current.map((b) => [b.id, b]));

        const booksWithDatesAndPages = data.map((b) => {
          const prev = prevMap.get(b.id);
          return {
            ...b,
            read_at:
              b.read_at ||
              (notesMeta.ok ? notesMeta.dates[b.id] : prev?.read_at) ||
              storedLocalDates[b.id] ||
              null,
            started_at:
              (b as any).started_at ||
              (notesMeta.ok ? notesMeta.startedDates[b.id] : prev?.started_at) ||
              storedLocalStartedDates[b.id] ||
              (b.status === 'reading' ? b.created_at : null),
            pages:
              b.pages !== undefined && b.pages !== null
                ? Number(b.pages)
                : ((notesMeta.ok ? notesMeta.pages[b.id] : prev?.pages) || storedLocalPages[b.id] || null),
            read_pages:
              b.read_pages !== undefined && b.read_pages !== null
                ? Number(b.read_pages)
                : ((notesMeta.ok ? notesMeta.readPages[b.id] : prev?.read_pages) !== undefined
                    ? (notesMeta.ok ? notesMeta.readPages[b.id] : prev?.read_pages)!
                    : (storedLocalReadPages[b.id] !== undefined
                        ? storedLocalReadPages[b.id]
                        : (b.status === 'completed' && b.pages ? Number(b.pages) : 0))),
            notes_count: notesMeta.ok ? (notesMeta.counts[b.id] || 0) : (prev?.notes_count || 0),
            plot: b.plot || (notesMeta.ok ? notesMeta.plots[b.id] : prev?.plot) || storedLocalPlots[b.id] || null,
            tags: notesMeta.ok ? (notesMeta.tags[b.id] || storedLocalTags[b.id] || []) : (prev?.tags || storedLocalTags[b.id] || []),
            characters:
              (notesMeta.ok ? notesMeta.characters[b.id] : prev?.characters) || storedLocalCharacters[b.id] || null,
            rereads: notesMeta.ok
              ? (notesMeta.rereads[b.id] || storedLocalRereads[b.id] || [])
              : (prev?.rereads || storedLocalRereads[b.id] || []),
            dnf_reason:
              (notesMeta.ok ? notesMeta.dnfReasons[b.id] : prev?.dnf_reason) || storedLocalDnfReasons[b.id] || null,
          };
        });

        setSyncError(null);
        // Evita re-render e "scatti" inutili se i libri sul cloud sono identici a quelli già mostrati in cache
        if (
          rawBooksRef.current.length === 0 ||
          JSON.stringify(booksWithDatesAndPages) !== JSON.stringify(rawBooksRef.current)
        ) {
          setBooks(booksWithDatesAndPages);
          saveCachedBooks(booksWithDatesAndPages, userId);
        }
        const now = new Date();
        lastSyncTimestampRef.current = now.getTime();
        setLastSyncedAt(now);
      } catch (err) {
        console.error('Errore durante la sincronizzazione:', err);
        setSyncError('Errore di rete durante la sincronizzazione. Controlla la connessione e riprova.');
      } finally {
        loadInFlightRef.current = false;
        setLoading(false);
        if (!silent) {
          setIsSyncing(false);
        }
      }
    },
    [authReady, userId, refreshPriority, refreshGoals]
  );

  // Sincronizza la cache locale ogni volta che i libri vengono modificati/aggiunti/rimossi localmente
  useEffect(() => {
    if (rawBooks.length > 0) {
      saveCachedBooks(rawBooks, userId);
    }
  }, [rawBooks, userId]);

  useEffect(() => {
    if (!authReady || !userId) {
      return;
    }

    // Se abbiamo già i libri in cache locale, mostriamo subito la libreria in 0ms
    // e rimandiamo di pochi istanti la sincronizzazione cloud e il canale WebSocket così
    // il primo disegno e le miniature delle copertine sono istantanei e fluidi
    let initialSyncTimer: ReturnType<typeof setTimeout> | null = null;
    let channelTimer: ReturnType<typeof setTimeout> | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    let hasCached = rawBooksRef.current.length > 0;
    if (!hasCached) {
      const cached = getCachedBooks(userId);
      if (cached.length > 0) {
        hasCached = true;
        setBooks(cached);
        setLoading(false);
      }
    }

    if (hasCached) {
      initialSyncTimer = setTimeout(() => {
        loadBooks(false, { silent: true, force: true });
      }, 350);
    } else {
      loadBooks(true, { silent: false, force: true });
    }

    let realtimeTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSilentRealtimeSync = () => {
      if (isRecentLocalMutation(5000)) {
        return;
      }
      if (realtimeTimer) clearTimeout(realtimeTimer);
      realtimeTimer = setTimeout(() => {
        if (!isRecentLocalMutation(5000)) {
          loadBooks(false, { silent: true, force: true });
        }
      }, 1500);
    };

    const connectRealtime = () => {
      if (channel || document.visibilityState === 'hidden' || !navigator.onLine) return;
      channel = supabase
        .channel('books-realtime-sync')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'books' },
          scheduleSilentRealtimeSync
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notes' },
          scheduleSilentRealtimeSync
        )
        .subscribe();
    };

    const disconnectRealtime = () => {
      if (channelTimer) {
        clearTimeout(channelTimer);
        channelTimer = null;
      }
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    };

    // 1. Connessione Realtime attiva solo quando l'app è visibile (zero consumo in background)
    channelTimer = setTimeout(connectRealtime, hasCached ? 1500 : 600);

    // 2. Sospende il WebSocket quando l'app va in background e sincronizza silenziosamente al risveglio
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        disconnectRealtime();
      } else if (document.visibilityState === 'visible') {
        connectRealtime();
        loadBooks(false, { silent: true });
      }
    };

    const handleOnline = () => {
      if (document.visibilityState === 'visible') {
        connectRealtime();
        loadBooks(false, { silent: true, force: true });
      }
    };

    const handleOffline = () => {
      disconnectRealtime();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      if (initialSyncTimer) clearTimeout(initialSyncTimer);
      if (realtimeTimer) clearTimeout(realtimeTimer);
      disconnectRealtime();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [authReady, userId, loadBooks]);

  // Se il token di sessione viene rinfrescato dopo un errore di sync precedente, ritenta subito
  useEffect(() => {
    if (authReady && userId && session?.access_token && syncError) {
      loadBooks(rawBooksRef.current.length === 0, { silent: false, force: true });
    }
  }, [authReady, userId, session?.access_token, syncError, loadBooks]);

  const handleAddBook = (book: Book) => {
    markLocalMutation();
    setBooks((prev) => [{ ...book, notes_count: book.notes_count ?? 0 }, ...prev]);
    setShowAddModal(false);
    toast({ message: `"${book.title}" aggiunto alla libreria`, type: 'success' });
  };

  const handleOpenEditBook = useCallback((book: Book) => {
    setEditingBook(book);
    setShowAddModal(true);
  }, []);

  // Avvia la lettura del prossimo libro in lista (da "Da leggere" a "In lettura")
  const handleStartReading = async (book: Book) => {
    markLocalMutation();
    const now = new Date().toISOString();
    await syncBookStartedReadingToSupabase(book.id, now);
    const { data, error } = await supabase
      .from('books')
      .update({ status: 'reading', updated_at: now })
      .eq('id', book.id)
      .select()
      .single();
    if (error || !data) {
      toast({ message: `Impossibile avviare "${book.title}". Riprova.`, type: 'error' });
      return;
    }
    setBooks((prev) =>
      prev.map((b) => (b.id === book.id ? { ...b, ...data, started_at: now, read_at: b.read_at, notes_count: b.notes_count } : b))
    );
    toast({ message: `Buona lettura con "${book.title}"! 📖`, type: 'success' });
  };

  const handleUpdateBook = useCallback((updated: Book) => {
    markLocalMutation();
    setBooks((prev) =>
      prev.map((b) =>
        b.id === updated.id
          ? { ...b, ...updated, notes_count: updated.notes_count ?? b.notes_count ?? 0 }
          : b
      )
    );
    setEditingBook(null);
    setShowAddModal(false);
  }, []);

  // Eliminazione definitiva (dopo il periodo di "Annulla")
  const finalizeDelete = useCallback(async (book: Book) => {
    markLocalMutation();
    pendingDeletes.current.delete(book.id);
    const { error } = await supabase.from('books').delete().eq('id', book.id);
    if (error) {
      // Se fallisce, il libro torna visibile e avvisiamo l'utente
      setPendingDeleteIds((prev) => prev.filter((id) => id !== book.id));
      toast({ message: `Impossibile eliminare "${book.title}". Riprova.`, type: 'error' });
      return;
    }
    removeBookDate(book.id);
    removeBookStartedReadingDate(book.id);
    removeBookPages(book.id);
    removeBookReadPages(book.id);
    removeBookPlot(book.id);
    setBooks((prev) => prev.filter((b) => b.id !== book.id));
    setPendingDeleteIds((prev) => prev.filter((id) => id !== book.id));
  }, [toast]);

  const [bookToConfirmDelete, setBookToConfirmDelete] = useState<Book | null>(null);

  const executeDeleteBook = useCallback((book: Book) => {
    const id = book.id;

    // Se era aperta la Scheda Libro di questo volume, la chiude dopo la conferma
    setInspectingBook((prev) => (prev?.id === id ? null : prev));

    // 1. Nasconde subito il libro
    setPendingDeleteIds((prev) => (prev.includes(id) ? prev : [...prev, id]));

    // 2. Pianifica l'eliminazione definitiva
    const timer = setTimeout(() => finalizeDelete(book), UNDO_DELETE_MS);
    pendingDeletes.current.set(id, { book, timer });

    // 3. Offre anche la possibilità di annullare dal toast
    toast({
      message: `"${book.title}" eliminato`,
      type: 'info',
      duration: UNDO_DELETE_MS,
      actionLabel: 'Annulla',
      onAction: () => {
        const pending = pendingDeletes.current.get(id);
        if (pending) {
          clearTimeout(pending.timer);
          pendingDeletes.current.delete(id);
        }
        setPendingDeleteIds((prev) => prev.filter((x) => x !== id));
      },
    });
  }, [finalizeDelete, toast]);

  const handleDeleteBook = useCallback((id: string) => {
    const book = rawBooksRef.current.find((b) => b.id === id);
    if (!book) return;
    setBookToConfirmDelete(book);
  }, []);

  // Se l'utente esce dalla pagina o dalla Dashboard, conclude subito le eliminazioni in sospeso
  useEffect(() => {
    const flushPending = () => {
      pendingDeletes.current.forEach(({ book, timer }) => {
        clearTimeout(timer);
        finalizeDelete(book);
      });
    };
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      flushPending();
    };
  }, [finalizeDelete]);

  const handleSortChange = (key: SortKey) => {
    setSortBy(key);
    storeSort(key);
  };

  // Libri filtrati per ricerca globale intelligente
  const searchFilter = (b: Book) => matchesBookSearch(b, search);

  // Suddivisione dei libri per stato (filtrati per ricerca e ordinati)
  const readingBooks = useMemo(
    () => sortBooks(books.filter((b) => b.status === 'reading' && searchFilter(b)), sortBy),
    [books, search, sortBy]
  );

  const wantBooks = useMemo(() => {
    const filtered = books.filter((b) => b.status === 'want' && searchFilter(b));
    if (sortBy === 'title' || sortBy === 'author' || sortBy === 'rating' || sortBy === 'oldest') {
      return sortBooks(filtered, sortBy, priorityOrder);
    }
    return orderWantBooks(filtered, priorityOrder);
  }, [books, search, sortBy, priorityOrder]);

  // Prossime 3 letture secondo la priorità (indipendenti da ricerca e ordinamento)
  const nextWantBooks = useMemo(
    () => orderWantBooks(books.filter((b) => b.status === 'want'), priorityOrder).slice(0, 3),
    [books, priorityOrder]
  );

  const handleCardDropReorder = useCallback(
    (sourceId: string, targetId: string) => {
      if (sourceId === targetId) return;
      reorderOnDrop(wantBooks, sourceId, targetId);
      if (sortBy !== 'priority') {
        setSortBy('priority');
        storeSort('priority');
      }
    },
    [reorderOnDrop, wantBooks, sortBy]
  );

  const completedBooks = useMemo(
    () => sortBooks(books.filter((b) => b.status === 'completed' && searchFilter(b)), sortBy),
    [books, search, sortBy]
  );

  const dnfBooks = useMemo(
    () => sortBooks(books.filter((b) => b.status === 'dnf' && searchFilter(b)), sortBy),
    [books, search, sortBy]
  );

  const inspectingWantRank = useMemo(() => {
    if (!inspectingBook || inspectingBook.status !== 'want') return undefined;
    const sorted = sortWantBooks(rawBooks.filter((b) => b.status === 'want'));
    const idx = sorted.findIndex((b) => b.id === inspectingBook.id);
    return idx >= 0 ? idx + 1 : undefined;
  }, [inspectingBook, rawBooks, sortWantBooks]);


  const totalPagesReading = useMemo(
    () => books.filter((b) => b.status === 'reading').reduce((acc, b) => acc + (b.read_pages || 0), 0),
    [books]
  );

  const stats = useMemo(() => {
    let reading = 0;
    let completed = 0;
    let want = 0;
    for (const b of books) {
      if (b.status === 'reading') reading += 1;
      else if (b.status === 'completed') completed += 1;
      else if (b.status === 'want') want += 1;
    }
    return { total: books.length, reading, completed, want };
  }, [books]);

  // Sezione "In lettura" vuota: proposta delle prossime 3 letture per priorità
  const emptyReadingCard = (
    <div className="rounded-2xl border border-amber-500/20 light:border-amber-200 bg-gradient-to-b from-amber-500/[0.07] to-stone-850/40 light:from-amber-50/80 light:to-white px-4 sm:px-6 pb-5 shadow-xs">
      <EmptyReadingShelf
        nextBooks={nextWantBooks}
        searchQuery={search}
        onStartReading={handleStartReading}
        onAddBook={() => setShowAddModal(true)}
        onOpenBook={setInspectingBook}
      />
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-900 light:bg-[#fcfbfa] text-stone-100 light:text-stone-900 transition-colors duration-200">
      {/* Header principale solido, nitido e sticky: estende il colore solido sotto la Safe Area / Status Bar senza sfocature */}
      <header className="sticky top-0 z-40 bg-stone-900 light:bg-[#fcfbfa] border-b border-stone-800 light:border-stone-200/80 transition-colors duration-200 pt-[env(safe-area-inset-top,0px)]">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg accent-badge border shrink-0 shadow-xs">
              <BookOpen size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="font-serif text-lg font-bold text-stone-100 light:text-stone-900 leading-none tracking-tight select-none antialiased truncate max-w-[180px] xs:max-w-[240px] sm:max-w-sm">
                {preferences.libraryName.trim() || 'Bookshelf'}
              </h1>
              <p className="text-xs text-stone-400 light:text-stone-500 mt-1 truncate max-w-[170px] xs:max-w-[240px] sm:max-w-xs font-sans">
                {user?.email}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowStatsModal(true)}
              className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-stone-200 light:text-stone-750 hover:text-white light:hover:text-stone-950 bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 border border-stone-700 light:border-stone-300 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer shadow-xs active:scale-95"
              title="Statistiche e Riepilogo dell'Anno"
              aria-label="Apri Statistiche e Riepilogo dell'Anno"
            >
              <BarChart3 size={14} className="accent-ink" />
              <span className="hidden sm:inline">Statistiche</span>
            </button>

            <button
              onClick={() => loadBooks(false, { force: true, manual: true })}
              disabled={isSyncing}
              className="flex items-center gap-1.5 text-xs sm:text-sm font-medium text-stone-200 light:text-stone-750 hover:text-white light:hover:text-stone-950 bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 border border-stone-700 light:border-stone-300 px-2.5 py-1.5 rounded-lg transition-all cursor-pointer disabled:opacity-60 shadow-xs active:scale-95"
              title={
                lastSyncedAt
                  ? `Ultimo aggiornamento: ${lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}. Clicca per sincronizzare subito.`
                  : 'Sincronizza subito con tutti i dispositivi'
              }
            >
              <RefreshCw
                size={14}
                className={`accent-ink ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">
                {isSyncing ? 'Sincronizzo...' : 'Sincronizza'}
              </span>
            </button>

            {/* Pulsante Profilo e Impostazioni (unifica Tema, Account, Vista, Backup e Sicurezza) */}
            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="w-8 h-8 sm:w-8.5 sm:h-8.5 rounded-lg bg-gradient-to-br from-amber-400/20 via-amber-500/15 to-orange-500/20 light:from-amber-100 light:to-amber-200/80 hover:from-amber-400/30 hover:to-orange-500/30 light:hover:from-amber-200 light:hover:to-amber-300/80 border border-amber-500/35 light:border-amber-400/70 flex items-center justify-center text-amber-300 light:text-amber-800 font-serif font-bold text-xs sm:text-sm transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              title="Profilo e Impostazioni"
              aria-label="Apri Profilo e Impostazioni"
            >
              {(() => {
                const found = READER_AVATARS.find((a) => a.id === profileAvatar);
                return found && found.emoji
                  ? found.emoji
                  : (user?.email?.trim().charAt(0) || 'L').toUpperCase();
              })()}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-36 sm:pb-14">
        {syncError && (
          <div className="mb-4 p-3 sm:px-4 rounded-2xl bg-amber-500/10 light:bg-amber-50 border border-amber-500/35 light:border-amber-300 flex items-center justify-between gap-3 text-xs text-amber-200 light:text-amber-900">
            <span className="leading-snug">{syncError}</span>
            <button
              type="button"
              onClick={() => loadBooks(rawBooks.length === 0, { force: true })}
              disabled={isSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 text-stone-950 font-semibold shrink-0 cursor-pointer active:scale-95 disabled:opacity-60"
            >
              <RefreshCw size={12} className={isSyncing ? 'animate-spin' : ''} />
              <span>Riprova</span>
            </button>
          </div>
        )}

        {/* Obiettivo di lettura annuale */}
        <ReadingChallenge books={books} goals={goals} onSetGoal={setGoal} />

        {/* Selettore Primario delle Sezioni (4 Card Statistiche Interattive e Unificate) */}
        <div className="hidden sm:grid grid-cols-4 gap-1.5 sm:gap-2.5 md:gap-3 mb-4 sm:mb-6">
          <button
            onClick={() => handleSelectTab('all')}
            className={`border rounded-xl sm:rounded-2xl px-1 py-2 sm:p-3 md:p-4 text-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:scale-98 ${
              activeTab === 'all'
                ? 'accent-active-card'
                : 'bg-stone-850/80 light:bg-white border-stone-800/80 light:border-stone-200/90 hover:bg-stone-800/90 light:hover:bg-stone-50 shadow-xs'
            }`}
          >
            <div className="text-lg sm:text-2xl md:text-3xl font-bold font-serif tabular-nums text-stone-100 light:text-stone-900 flex items-center justify-center gap-1.5">
              <span>{stats.total}</span>
              <BookOpen size={17} className="accent-ink hidden sm:inline opacity-85" />
            </div>
            <div className="text-[11px] sm:text-xs md:text-sm text-stone-300 light:text-stone-600 mt-0.5 sm:mt-1 font-semibold tracking-normal truncate">Tutti i libri</div>
          </button>

          <button
            onClick={() => handleSelectTab('reading')}
            className={`border rounded-xl sm:rounded-2xl px-1 py-2 sm:p-3 md:p-4 text-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:scale-98 ${
              activeTab === 'reading'
                ? 'border-amber-500/70 light:border-amber-500 ring-2 ring-amber-500/25 bg-amber-500/10 light:bg-amber-50/90 shadow-md shadow-amber-500/10'
                : 'bg-stone-850/80 light:bg-white border-stone-800/80 light:border-stone-200/90 hover:bg-stone-800/90 light:hover:bg-stone-50 shadow-xs'
            }`}
          >
            <div className="text-lg sm:text-2xl md:text-3xl font-bold font-serif tabular-nums text-amber-400 light:text-amber-700 flex items-center justify-center gap-1.5">
              <span>{stats.reading}</span>
              <Flame size={18} className="text-amber-400 light:text-amber-600 hidden sm:inline" />
            </div>
            <div className="text-[11px] sm:text-xs md:text-sm text-stone-300 light:text-stone-600 mt-0.5 sm:mt-1 font-semibold tracking-normal truncate">In lettura</div>
          </button>

          <button
            onClick={() => handleSelectTab('completed')}
            className={`border rounded-xl sm:rounded-2xl px-1 py-2 sm:p-3 md:p-4 text-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:scale-98 ${
              activeTab === 'completed'
                ? 'border-emerald-500/70 light:border-emerald-500 ring-2 ring-emerald-500/25 bg-emerald-950/30 light:bg-emerald-50/90 shadow-md shadow-emerald-500/10'
                : 'bg-stone-850/80 light:bg-white border-stone-800/80 light:border-stone-200/90 hover:bg-stone-800/90 light:hover:bg-stone-50 shadow-xs'
            }`}
          >
            <div className="text-lg sm:text-2xl md:text-3xl font-bold font-serif tabular-nums text-emerald-400 light:text-emerald-700 flex items-center justify-center gap-1.5">
              <span>{stats.completed}</span>
              <Trophy size={18} className="text-emerald-400 light:text-emerald-600 hidden sm:inline" />
            </div>
            <div className="text-[11px] sm:text-xs md:text-sm text-stone-300 light:text-stone-600 mt-0.5 sm:mt-1 font-semibold tracking-normal truncate">Letti</div>
          </button>

          <button
            onClick={() => handleSelectTab('want')}
            className={`border rounded-xl sm:rounded-2xl px-1 py-2 sm:p-3 md:p-4 text-center transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:scale-98 ${
              activeTab === 'want'
                ? 'border-sky-500/70 light:border-sky-500 ring-2 ring-sky-500/25 bg-sky-950/30 light:bg-sky-50/90 shadow-md shadow-sky-500/10'
                : 'bg-stone-850/80 light:bg-white border-stone-800/80 light:border-stone-200/90 hover:bg-stone-800/90 light:hover:bg-stone-50 shadow-xs'
            }`}
          >
            <div className="text-lg sm:text-2xl md:text-3xl font-bold font-serif tabular-nums text-sky-400 light:text-sky-700 flex items-center justify-center gap-1.5">
              <span>{stats.want}</span>
              <Bookmark size={17} className="text-sky-400 light:text-sky-600 hidden sm:inline opacity-85" />
            </div>
            <div className="text-[11px] sm:text-xs md:text-sm text-stone-300 light:text-stone-600 mt-0.5 sm:mt-1 font-semibold tracking-normal truncate">Da leggere</div>
          </button>
        </div>

        {/* Barra Ricerca, Ordinamento, Vista e Aggiungi Libro (responsive per mobile, tablet e desktop) */}
        <div id="search-filter-bar" className="flex flex-col lg:flex-row gap-2.5 sm:gap-3 mb-5 sm:mb-6 scroll-mt-20">
          <div className="relative flex-1 min-w-0">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500 light:text-stone-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cerca per titolo, autore o trope..."
              className="w-full pl-10 pr-16 py-2.5 sm:py-3 bg-stone-850/70 light:bg-white border border-stone-700 light:border-stone-300 rounded-xl text-stone-100 light:text-stone-900 text-base sm:text-sm placeholder-stone-400 light:placeholder-stone-500 focus:outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/50 transition-colors shadow-xs"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-stone-400 light:text-stone-500 hover:text-stone-200 light:hover:text-stone-800 cursor-pointer"
              >
                Cancella
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-nowrap items-stretch sm:items-center gap-2 sm:gap-2.5">
            {/* Barra di ordinamento disattivata temporaneamente */}
            {false && viewMode === 'grid' && (
              <div className="relative order-2 sm:order-1 w-full sm:flex-1 lg:w-52 sm:min-w-[145px]">
                <ArrowUpDown
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-amber-400 light:text-amber-600 pointer-events-none"
                />
                <select
                  id="sort-select"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value as SortKey)}
                  aria-label="Ordina libri"
                  className="w-full appearance-none pl-9 pr-8 py-2.5 sm:py-3 bg-stone-850/70 light:bg-white border border-stone-700 light:border-stone-300 rounded-xl text-xs sm:text-sm text-stone-100 light:text-stone-900 focus:outline-none focus:border-amber-500/50 focus:ring-1 focus:ring-amber-500/50 transition-colors shadow-xs cursor-pointer truncate"
                >
                  {SORT_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value} className="bg-stone-900 light:bg-white text-stone-100 light:text-stone-900">
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={14}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500 pointer-events-none"
                />
              </div>
            )}

            {/* Toggle Vista: Schede vs Scaffale */}
            <div className="order-1 sm:order-2 w-full sm:w-auto grid grid-cols-2 sm:flex items-center bg-stone-850/70 light:bg-white border border-stone-700 light:border-stone-300 rounded-xl p-1 shrink-0 justify-center">
              <button
                type="button"
                onClick={() => handleViewModeChange('grid')}
                className={`flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  viewMode === 'grid'
                    ? 'btn-amber text-stone-950 font-semibold'
                    : 'text-stone-400 light:text-stone-600 hover:text-stone-200 light:hover:text-stone-900'
                }`}
                title="Vista a schede dettagliate"
              >
                <LayoutGrid size={15} />
                <span>Schede</span>
              </button>
              <button
                type="button"
                onClick={() => handleViewModeChange('shelf')}
                className={`flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  viewMode === 'shelf'
                    ? 'btn-amber text-stone-950 font-semibold'
                    : 'text-stone-400 light:text-stone-600 hover:text-stone-200 light:hover:text-stone-900'
                }`}
                title="Vista libreria a scaffale con libri fisici"
              >
                <Library size={15} />
                <span>Scaffale</span>
              </button>
            </div>

            <button
              onClick={() => setShowAddModal(true)}
              className="hidden sm:flex items-center justify-center gap-2 py-2.5 sm:py-3 px-4 sm:px-5 btn-amber active:scale-95 text-stone-950 font-semibold rounded-xl transition-all whitespace-nowrap cursor-pointer shrink-0 text-sm"
            >
              <Plus size={19} />
              <span>Aggiungi libro</span>
            </button>
          </div>
        </div>

        {/* Contenuto dinamico in base alla modalità di visualizzazione (Schede vs Scaffale) e sezione */}
        {loading ? (
          <LibrarySkeleton />
        ) : viewMode === 'shelf' ? (
          <Suspense fallback={<LibrarySkeleton />}>
            <BookshelfView
              books={books}
              readingBooks={readingBooks}
              completedBooks={completedBooks}
              wantBooks={wantBooks}
              activeTab={activeTab}
              searchQuery={search}
              onUpdateBook={handleUpdateBook}
              onDeleteBook={handleDeleteBook}
              onEditBook={handleOpenEditBook}
              onAddBook={() => setShowAddModal(true)}
              onStartReading={handleStartReading}
              onSelectTab={handleSelectTab}
              priorityOrder={priorityOrder}
              onUpdatePriorityOrder={(newOrder) => {
                setPriority(newOrder);
                toast({ message: 'Ordine di lettura aggiornato', type: 'success' });
              }}
              bestBooksOrder={bestBooksOrder}
              onUpdateBestBooksOrder={(newOrder) => {
                setBestBooksOrder(newOrder);
                toast({ message: 'Classifica dei migliori libri aggiornata', type: 'success' });
              }}
            />
          </Suspense>
        ) : activeTab === 'completed' ? (
          /* VISTA: Libri Letti suddivisi e raggruppati per Anno */
          <div id="section-completed" className="scroll-mt-20">
            <Suspense fallback={<LibrarySkeleton />}>
              <ReadBooksByYear
                books={completedBooks}
                onUpdate={handleUpdateBook}
                onDelete={handleDeleteBook}
                onEdit={handleOpenEditBook}
                onInspect={setInspectingBook}
                searchQuery={search}
                goals={goals}
                sortBy={sortBy}
              />
            </Suspense>
          </div>
        ) : activeTab === 'reading' ? (
          /* VISTA: Solo libri In Lettura (In Evidenza) */
          <div id="section-reading" className="space-y-4 scroll-mt-20">
            <div className="flex items-center justify-between border-b border-amber-500/20 light:border-amber-300/40 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 light:bg-amber-100 border border-amber-500/30 light:border-amber-300 flex items-center justify-center text-amber-400 light:text-amber-700">
                  <Flame size={18} />
                </div>
                <div>
                  <h2 className="font-serif text-xl font-bold text-stone-100 light:text-stone-900">
                    In Lettura
                  </h2>
                  <p className="text-xs text-stone-400 light:text-stone-500">I libri che stai leggendo adesso</p>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-stone-800 light:bg-amber-50 text-amber-400 light:text-amber-700 border border-amber-500/20 light:border-amber-300/60">
                  {readingBooks.length} {readingBooks.length === 1 ? 'libro' : 'libri'}
                </span>
                {totalPagesReading > 0 && (
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 light:bg-amber-100 text-amber-400 light:text-amber-800 border border-amber-500/30 light:border-amber-300 flex items-center gap-1">
                    <Flame size={12} />
                    {totalPagesReading.toLocaleString('it-IT')} pag. lette finora
                  </span>
                )}
              </div>
            </div>

            {readingBooks.length === 0 ? (
              emptyReadingCard
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                {readingBooks.map((book) => (
                  <BookCard
                    key={book.id}
                    book={book}
                    onUpdate={handleUpdateBook}
                    onDelete={handleDeleteBook}
                    onEdit={handleOpenEditBook}
                    onInspect={setInspectingBook}
                    highlight={true}
                  />
                ))}
              </div>
            )}
          </div>
        ) : activeTab === 'want' ? (
          /* VISTA: Solo libri Da Leggere */
          <div id="section-want" className="space-y-4 scroll-mt-20">
            <div className="flex items-center justify-between border-b border-stone-800 light:border-stone-200 pb-3 flex-wrap gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-sky-500/15 light:bg-sky-100 border border-sky-500/25 light:border-sky-300 flex items-center justify-center text-sky-400 light:text-sky-700">
                  <Bookmark size={18} />
                </div>
                <div>
                  <h2 className="font-serif text-xl font-bold text-stone-100 light:text-stone-900">Da Leggere</h2>
                  <p className="text-xs text-stone-400 light:text-stone-500">
                    La tua lista dei desideri e prossime letture
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {wantBooks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setIsReorderingWantCards((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer shadow-xs active:scale-95 ${
                      isReorderingWantCards
                        ? 'bg-sky-500 text-stone-950 font-bold shadow-xs ring-1 ring-sky-300'
                        : 'bg-stone-850 light:bg-white text-sky-400 light:text-sky-700 border border-sky-500/30 hover:border-sky-400 hover:bg-sky-500/10'
                    }`}
                    title="Modifica priorità di lettura tramite Drag and Drop"
                  >
                    <Pencil size={12} />
                    <span>{isReorderingWantCards ? 'Fine' : 'Modifica ordine'}</span>
                  </button>
                )}
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-stone-800 light:bg-sky-50 text-sky-400 light:text-sky-700 border border-sky-500/20 light:border-sky-300/60">
                  {wantBooks.length} {wantBooks.length === 1 ? 'libro' : 'libri'}
                </span>
              </div>
            </div>

            {/* Messaggio guida quando la modalità riordino è attiva */}
            {isReorderingWantCards && wantBooks.length > 1 && (
              <div className="px-3.5 py-2.5 rounded-xl bg-sky-950/60 light:bg-sky-50 border border-sky-500/30 flex items-center justify-between gap-3 text-xs text-sky-200 light:text-sky-900 shadow-inner">
                <div className="flex items-center gap-2">
                  <Bookmark size={14} className="shrink-0 text-sky-400" />
                  <span>
                    <strong>Drag and Drop attivo:</strong> trascina una scheda sopra un'altra per posizionarla nell'ordine desiderato (il <strong>#1</strong> è il prossimo).
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsReorderingWantCards(false)}
                  className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-stone-950 font-bold text-[11px] shrink-0 cursor-pointer shadow-xs"
                >
                  Salva ordine
                </button>
              </div>
            )}

            {wantBooks.length === 0 ? (
              <div className="bg-stone-850/30 light:bg-white border border-stone-800/80 light:border-stone-200/90 rounded-xl p-8 text-center shadow-xs">
                <Library size={36} className="mx-auto text-stone-600 light:text-stone-400 mb-2" />
                <p className="text-sm font-medium text-stone-300 light:text-stone-800">
                  Nessun libro nella lista da leggere
                </p>
                <p className="text-xs text-stone-400 light:text-stone-600 mt-1 mb-4">
                  Aggiungi i libri che desideri leggere prossimamente.
                </p>
                <button
                  onClick={() => setShowAddModal(true)}
                  className="inline-flex items-center gap-1.5 text-xs py-2 px-3.5 bg-stone-800 light:bg-stone-100 hover:bg-stone-700 light:hover:bg-stone-200 text-stone-200 light:text-stone-800 border border-stone-700 light:border-stone-300 rounded-lg transition-colors font-medium cursor-pointer"
                >
                  <Plus size={15} />
                  Aggiungi a "Da leggere"
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                {wantBooks.map((book, idx) => (
                  <div
                    key={book.id}
                    draggable={isReorderingWantCards || wantBooks.length > 1}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', book.id);
                      e.dataTransfer.effectAllowed = 'move';
                      setDraggedCardBookId(book.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverCardBookId !== book.id) {
                        setDragOverCardBookId(book.id);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                      if (dragOverCardBookId === book.id) {
                        setDragOverCardBookId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const sourceId = e.dataTransfer.getData('text/plain') || draggedCardBookId;
                      if (sourceId && sourceId !== book.id) {
                        handleCardDropReorder(sourceId, book.id);
                      }
                      setDraggedCardBookId(null);
                      setDragOverCardBookId(null);
                    }}
                    className={`transition-all duration-200 rounded-2xl ${
                      draggedCardBookId === book.id ? 'opacity-40 scale-[0.98]' : ''
                    } ${
                      dragOverCardBookId === book.id
                        ? 'ring-2 ring-sky-400 border-sky-400 scale-[1.01] shadow-lg shadow-sky-500/20'
                        : ''
                    } ${
                      isReorderingWantCards ? 'cursor-grab active:cursor-grabbing' : ''
                    }`}
                  >
                    <BookCard
                      book={book}
                      priorityRank={idx + 1}
                      totalWantCount={wantBooks.length}
                      isDraggable={isReorderingWantCards}
                      onUpdate={handleUpdateBook}
                      onDelete={handleDeleteBook}
                      onEdit={handleOpenEditBook}
                      onInspect={setInspectingBook}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* VISTA: TUTTI I LIBRI (mostra tutti i libri: in lettura in evidenza + da leggere + completati) */
          <div id="section-all" className="space-y-10 scroll-mt-20">
            {books.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-stone-500 light:text-stone-400">
                <Library size={48} className="mb-4 text-stone-700 light:text-stone-300" />
                <h3 className="font-serif text-xl text-stone-300 light:text-stone-800 mb-1">Il tuo scaffale è vuoto</h3>
                <p className="text-sm text-stone-400 light:text-stone-600 mb-4">
                  Inizia aggiungendo il primo libro
                </p>
                <button
                  onClick={() => setShowAddModal(true)}
                  className="inline-flex items-center gap-2 py-2.5 px-5 btn-amber text-stone-950 font-semibold rounded-xl transition-all cursor-pointer active:scale-95"
                >
                  <Plus size={18} />
                  Aggiungi libro
                </button>
              </div>
            ) : (
              <>
                {/* 0. NESSUN LIBRO IN LETTURA: proponi i prossimi 3 per priorità */}
                {stats.reading === 0 && !search && (
                  <section id="section-reading-in-all" className="space-y-4 scroll-mt-20">
                    <div className="flex items-center gap-2.5 border-b border-amber-500/20 light:border-amber-300/40 pb-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-500/20 light:bg-amber-100 border border-amber-500/30 light:border-amber-300 flex items-center justify-center text-amber-400 light:text-amber-700">
                        <Flame size={18} />
                      </div>
                      <div>
                        <h2 className="font-serif text-xl font-bold text-stone-100 light:text-stone-900">In Lettura</h2>
                        <p className="text-xs text-stone-400 light:text-stone-500">Le prossime letture in ordine di priorità</p>
                      </div>
                    </div>
                    {emptyReadingCard}
                  </section>
                )}

                {/* 1. SEZIONE IN LETTURA (IN EVIDENZA) */}
                {readingBooks.length > 0 && (
                  <section id="section-reading-in-all" className="space-y-4 scroll-mt-20">
                    <div className="flex items-center justify-between border-b border-amber-500/20 light:border-amber-300/40 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-amber-500/20 light:bg-amber-100 border border-amber-500/30 light:border-amber-300 flex items-center justify-center text-amber-400 light:text-amber-700">
                          <Flame size={18} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h2 className="font-serif text-xl font-bold text-stone-100 light:text-stone-900">
                              In Lettura
                            </h2>
                            <span className="text-[11px] font-semibold tracking-wide uppercase px-2 py-0.5 rounded bg-amber-500/20 light:bg-amber-100 text-amber-300 light:text-amber-800 border border-amber-500/30 light:border-amber-300">
                              In Evidenza
                            </span>
                          </div>
                          <p className="text-xs text-stone-400 light:text-stone-500">
                            I libri che stai leggendo attualmente
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-stone-800 light:bg-amber-50 text-amber-400 light:text-amber-700 border border-amber-500/20 light:border-amber-300/60 whitespace-nowrap shrink-0">
                        {readingBooks.length} {readingBooks.length === 1 ? 'libro' : 'libri'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                      {readingBooks.map((book) => (
                        <BookCard
                          key={book.id}
                          book={book}
                          onUpdate={handleUpdateBook}
                          onDelete={handleDeleteBook}
                          onEdit={handleOpenEditBook}
                          onInspect={setInspectingBook}
                          highlight={true}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* 2. SEZIONE DA LEGGERE */}
                {wantBooks.length > 0 && (
                  <section id="section-want-in-all" className="space-y-4 scroll-mt-20">
                    <div className="flex items-center justify-between border-b border-stone-800 light:border-stone-200 pb-3 flex-wrap gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-sky-500/15 light:bg-sky-100 border border-sky-500/25 light:border-sky-300 flex items-center justify-center text-sky-400 light:text-sky-700">
                          <Bookmark size={18} />
                        </div>
                        <div>
                          <h2 className="font-serif text-xl font-bold text-stone-100 light:text-stone-900">Da Leggere</h2>
                          <p className="text-xs text-stone-400 light:text-stone-500">
                            La tua lista dei desideri e prossime letture
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {wantBooks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setIsReorderingWantCards((v) => !v)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-all cursor-pointer shadow-xs active:scale-95 ${
                              isReorderingWantCards
                                ? 'bg-sky-500 text-stone-950 font-bold shadow-xs ring-1 ring-sky-300'
                                : 'bg-stone-850 light:bg-white text-sky-400 light:text-sky-700 border border-sky-500/30 hover:border-sky-400 hover:bg-sky-500/10'
                            }`}
                            title="Modifica priorità di lettura tramite Drag and Drop"
                          >
                            <Pencil size={12} />
                            <span>{isReorderingWantCards ? 'Fine' : 'Modifica ordine'}</span>
                          </button>
                        )}
                        <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-stone-800 light:bg-sky-50 text-sky-400 light:text-sky-700 border border-sky-500/20 light:border-sky-300/60 whitespace-nowrap shrink-0">
                          {wantBooks.length} {wantBooks.length === 1 ? 'libro' : 'libri'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                      {wantBooks.map((book, idx) => (
                        <div
                          key={book.id}
                          draggable={isReorderingWantCards || wantBooks.length > 1}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('text/plain', book.id);
                            e.dataTransfer.effectAllowed = 'move';
                            setDraggedCardBookId(book.id);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverCardBookId !== book.id) {
                              setDragOverCardBookId(book.id);
                            }
                          }}
                          onDragLeave={(e) => {
                            if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                            if (dragOverCardBookId === book.id) {
                              setDragOverCardBookId(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const sourceId = e.dataTransfer.getData('text/plain') || draggedCardBookId;
                            if (sourceId && sourceId !== book.id) {
                              handleCardDropReorder(sourceId, book.id);
                            }
                            setDraggedCardBookId(null);
                            setDragOverCardBookId(null);
                          }}
                          className={`transition-all duration-200 rounded-2xl ${
                            draggedCardBookId === book.id ? 'opacity-40 scale-[0.98]' : ''
                          } ${
                            dragOverCardBookId === book.id
                              ? 'ring-2 ring-sky-400 border-sky-400 scale-[1.01] shadow-lg shadow-sky-500/20'
                              : ''
                          } ${
                            isReorderingWantCards ? 'cursor-grab active:cursor-grabbing' : ''
                          }`}
                        >
                          <BookCard
                            book={book}
                            priorityRank={idx + 1}
                            totalWantCount={wantBooks.length}
                            isDraggable={isReorderingWantCards}
                            onUpdate={handleUpdateBook}
                            onDelete={handleDeleteBook}
                            onEdit={handleOpenEditBook}
                            onInspect={setInspectingBook}
                          />
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* 3. SEZIONE GIÀ LETTI (COMPLETATI) - VISIBILE QUANDO CLICCHI 'TUTTI I LIBRI' */}
                {completedBooks.length > 0 && (
                  <section id="section-completed-in-all" className="space-y-4 scroll-mt-20">
                    {/* Intestazione Sezione Già Letti */}
                    <div className="flex items-center justify-between border-b border-emerald-500/20 light:border-emerald-300/40 pb-3 gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/15 light:bg-emerald-100 border border-emerald-500/30 light:border-emerald-300 flex items-center justify-center text-emerald-400 light:text-emerald-700 shrink-0">
                          <CheckCircle2 size={18} />
                        </div>
                        <div className="min-w-0">
                          <h2 className="font-serif text-xl font-bold text-stone-100 light:text-stone-900">
                            Letti
                          </h2>
                          <p className="text-xs text-stone-400 light:text-stone-500 leading-snug">
                            I libri che hai terminato di leggere
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-stone-800 light:bg-emerald-50 text-emerald-400 light:text-emerald-700 border border-emerald-500/20 light:border-emerald-300/60 whitespace-nowrap shrink-0">
                        {completedBooks.length} {completedBooks.length === 1 ? 'libro' : 'libri'}
                      </span>
                    </div>

                    {/* Banner Compatto per accedere all'Archivio per Anno */}
                    <button
                      onClick={() => handleSelectTab('completed', true)}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 sm:px-3.5 sm:py-2.5 rounded-xl bg-gradient-to-r from-emerald-950/40 via-stone-850/80 to-stone-850/60 light:from-emerald-50/90 light:via-stone-50 light:to-white border border-emerald-500/25 light:border-emerald-200/90 hover:border-emerald-500/45 light:hover:border-emerald-400 transition-all text-left shadow-xs active:scale-[0.99] cursor-pointer group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/15 light:bg-emerald-100 border border-emerald-500/30 light:border-emerald-300 flex items-center justify-center text-emerald-400 light:text-emerald-700 shrink-0 group-hover:scale-105 transition-transform">
                          <Calendar size={15} className="sm:w-4 sm:h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-serif font-bold text-xs sm:text-sm text-stone-100 light:text-stone-900 leading-tight">
                            Archivio per Anno
                          </div>
                          <p className="text-[11px] sm:text-xs text-stone-400 light:text-stone-500 leading-tight mt-0.5">
                            5 stelle dell'anno, archivio e statistiche
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 text-[11px] sm:text-xs font-semibold text-emerald-400 light:text-emerald-700 bg-emerald-500/10 light:bg-emerald-100/90 px-2.5 py-1 rounded-lg border border-emerald-500/20 light:border-emerald-300/60 shrink-0 group-hover:bg-emerald-500/20 transition-all">
                        <span className="whitespace-nowrap sm:hidden">Apri</span>
                        <span className="whitespace-nowrap hidden sm:inline">Apri archivio</span>
                        <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                      {completedBooks.map((book) => (
                        <BookCard
                          key={book.id}
                          book={book}
                          onUpdate={handleUpdateBook}
                          onDelete={handleDeleteBook}
                          onEdit={handleOpenEditBook}
                          onInspect={setInspectingBook}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Sezione Abbandonati (DNF) — visibile solo se ce n'è almeno uno */}
                {dnfBooks.length > 0 && (
                  <section id="section-dnf-in-all" className="space-y-4">
                    <div className="flex items-center justify-between border-b border-stone-800 light:border-stone-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <Ban size={17} className="text-rose-400 light:text-rose-600" />
                        <h2 className="font-serif text-lg sm:text-xl font-bold text-stone-200 light:text-stone-900">
                          Abbandonati (DNF)
                        </h2>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-stone-800 light:bg-stone-100 text-stone-300 light:text-stone-700 border border-stone-700 light:border-stone-200 font-semibold tabular-nums">
                          {dnfBooks.length}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                      {dnfBooks.map((book) => (
                        <BookCard
                          key={book.id}
                          book={book}
                          onUpdate={handleUpdateBook}
                          onDelete={handleDeleteBook}
                          onEdit={handleOpenEditBook}
                          onInspect={setInspectingBook}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {/* Nessun risultato se la ricerca non trova nulla */}
                {search &&
                  readingBooks.length === 0 &&
                  wantBooks.length === 0 &&
                  completedBooks.length === 0 &&
                  dnfBooks.length === 0 && (
                    <div className="text-center py-16 text-stone-400">
                      <BookMarked size={40} className="mx-auto mb-3 text-stone-600" />
                      <p className="font-medium text-stone-300">Nessun libro trovato</p>
                      <p className="text-xs text-stone-400 light:text-stone-600 mt-1">
                        Nessun libro corrisponde a "{search}"
                      </p>
                    </div>
                  )}
              </>
            )}
          </div>
        )}

        {/* Footer elegante con link per la gestione dati e backup */}
        <div className="mt-14 pt-6 border-t border-stone-800/80 light:border-stone-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-stone-400 light:text-stone-500">
          <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start text-stone-400 light:text-stone-500">
            <span className="font-serif italic font-medium text-stone-300 light:text-stone-700">Bookshelf</span>
            <span className="text-stone-600 light:text-stone-300">·</span>
            <span>{stats.total} {stats.total === 1 ? 'libro registrato' : 'libri registrati'}</span>
            <span className="text-stone-600 light:text-stone-300">·</span>
            <span className="font-mono text-[11px] text-stone-400 light:text-stone-500 select-none">
              {APP_VERSION_LABEL}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowBackupModal(true)}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-stone-850 light:bg-stone-100 hover:bg-stone-800 light:hover:bg-stone-200 text-stone-200 light:text-stone-800 border border-stone-750 light:border-stone-300 transition-all cursor-pointer shadow-xs active:scale-95 group font-medium"
            title="Esporta o ripristina la libreria in formato JSON"
          >
            <Database size={13} className="text-amber-400 light:text-amber-600 group-hover:scale-110 transition-transform" />
            <span>Gestione Backup e Dati JSON</span>
          </button>
        </div>
      </main>

      {/* Barra di Navigazione Mobile: capsula flottante con indicatore della sezione attiva e contatori */}
      <nav
        aria-label="Navigazione rapida mobile"
        className="sm:hidden fixed inset-x-0 bottom-0 z-40 px-2 pb-[max(0.2rem,calc(env(safe-area-inset-bottom,0px)*0.45))] pointer-events-none"
      >
        <div className="pointer-events-auto max-w-lg mx-auto grid grid-cols-[1fr_1fr_64px_1fr_1fr] items-center h-[70px] px-1 rounded-[28px] border border-white/[0.07] light:border-stone-200/90 bg-stone-900/[0.94] light:bg-white/[0.95] backdrop-blur-md shadow-[0_10px_30px_-8px_rgba(0,0,0,0.65)] light:shadow-[0_10px_30px_-10px_rgba(120,90,60,0.35)]">
          {([
            { key: 'all', label: 'Tutti', Icon: BookOpen, count: 0 },
            { key: 'reading', label: 'In lettura', Icon: Flame, count: stats.reading },
            null,
            { key: 'completed', label: 'Letti', Icon: Trophy, count: 0 },
            { key: 'want', label: 'Da leggere', Icon: Bookmark, count: stats.want },
          ] as const).map((tab) => {
            if (!tab) {
              return (
                <div key="add" className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setShowAddModal(true);
                    }}
                    className="w-[52px] h-[52px] rounded-[19px] bg-gradient-to-b from-[#fbb034] to-[#e8890b] text-stone-950 flex items-center justify-center shadow-[0_6px_16px_-4px_rgba(245,158,11,0.6),inset_0_1px_0_rgba(255,255,255,0.45)] active:scale-90 transition-transform duration-150 cursor-pointer"
                    title="Aggiungi nuovo libro"
                    aria-label="Aggiungi libro"
                  >
                    <Plus size={24} strokeWidth={2.6} />
                  </button>
                </div>
              );
            }
            const isActive = activeTab === tab.key;
            const { Icon } = tab;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleSelectTab(tab.key, true)}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex flex-col items-center justify-center gap-1 h-full min-w-0 cursor-pointer select-none transition-colors duration-200 ${
                  isActive
                    ? 'text-amber-400 light:text-amber-700'
                    : 'text-stone-400 light:text-stone-500 active:text-stone-200 light:active:text-stone-800'
                }`}
              >
                <span
                  className={`relative flex items-center justify-center w-14 h-8 rounded-full transition-[background-color,transform] duration-200 group-active:scale-90 ${
                    isActive ? 'bg-amber-500/15 light:bg-amber-100' : 'bg-transparent'
                  }`}
                >
                  <Icon size={21} strokeWidth={isActive ? 2.3 : 1.9} />
                  {tab.count > 0 && (
                    <span className="absolute -top-1 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-stone-950 text-[11px] font-bold leading-4 text-center tabular-nums ring-2 ring-stone-900 light:ring-white">
                      {tab.count > 99 ? '99+' : tab.count}
                    </span>
                  )}
                </span>
                <span className={`text-[11.5px] leading-none whitespace-nowrap tracking-[-0.01em] ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Scheda Libro Completa (aperta dalla vista a schede) */}
      {inspectingBook && (
        <Suspense fallback={null}>
          <BookDetailModal
            book={inspectingBook}
            onClose={() => setInspectingBook(null)}
            onUpdateBook={(updated) => {
              handleUpdateBook(updated);
              setInspectingBook(updated);
            }}
            onEditBook={(book) => {
              setInspectingBook(null);
              handleOpenEditBook(book);
            }}
            onDeleteBook={handleDeleteBook}
            priorityRank={inspectingWantRank}
            totalWantCount={wantBooks.length}
            onShiftPriority={
              inspectingBook.status === 'want'
                ? (direction) => {
                    shiftBook(wantBooks, inspectingBook.id, direction);
                    if (sortBy !== 'priority') {
                      setSortBy('priority');
                      storeSort('priority');
                    }
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* Modale Aggiungi / Modifica Libro */}
      {showAddModal && (
        <Suspense fallback={null}>
          <AddBookModal
            book={editingBook}
            onClose={() => {
              setShowAddModal(false);
              setEditingBook(null);
            }}
            onAdd={handleAddBook}
            onUpdate={handleUpdateBook}
          />
        </Suspense>
      )}

      {/* Conferma uscita dall'account */}
      {showSignOutConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Conferma uscita"
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-up"
          onClick={() => setShowSignOutConfirm(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setShowSignOutConfirm(false);
          }}
        >
          <div
            className="bg-stone-900 light:bg-white rounded-t-3xl sm:rounded-3xl border-t sm:border border-stone-800 light:border-stone-200 w-full sm:max-w-sm px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom,1.25rem))] sm:p-6 shadow-2xl text-center modal-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-stone-700 light:bg-stone-300 mx-auto mb-3 sm:hidden" />
            <div className="w-11 h-11 rounded-2xl bg-amber-500/15 light:bg-amber-100 border border-amber-500/30 light:border-amber-300 flex items-center justify-center mx-auto text-amber-400 light:text-amber-700">
              <LogOut size={20} />
            </div>
            <h2 className="mt-3 font-serif text-lg font-bold text-stone-100 light:text-stone-900">
              Vuoi uscire?
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-stone-400 light:text-stone-600 leading-relaxed">
              I tuoi libri restano al sicuro nel cloud. Al prossimo accesso dovrai inserire di nuovo la password.
            </p>
            <div className="mt-5 flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setShowSignOutConfirm(false)}
                className="flex-1 py-3 sm:py-2.5 rounded-xl bg-stone-800 light:bg-stone-100 hover:bg-stone-750 light:hover:bg-stone-200 text-stone-200 light:text-stone-800 font-semibold text-sm cursor-pointer transition-colors"
              >
                Resta
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSignOutConfirm(false);
                  signOut();
                }}
                className="flex-1 py-3 sm:py-2.5 rounded-xl btn-amber text-stone-950 font-bold text-sm cursor-pointer active:scale-95 transition-all"
              >
                Esci
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pannello Profilo e Impostazioni */}
      {showProfileModal && (
        <Suspense fallback={null}>
          <ProfileSettingsModal
            books={books}
            viewMode={viewMode}
            onViewModeChange={handleViewModeChange}
            preferences={preferences}
            onUpdatePreferences={updatePreferences}
            isSyncing={isSyncing}
            lastSyncedAt={lastSyncedAt}
            onSyncNow={() => loadBooks(false, { force: true, manual: true })}
            onOpenBackup={() => setShowBackupModal(true)}
            onProfileUpdated={(avatar) => {
              setProfileAvatar(avatar);
            }}
            onClose={() => setShowProfileModal(false)}
          />
        </Suspense>
      )}

      {/* Modale Statistiche & Riepilogo dell'Anno */}
      {showStatsModal && (
        <Suspense fallback={null}>
          <ReadingStatsModal
            books={books}
            onInspectBook={(b) => setInspectingBook(b)}
            onClose={() => setShowStatsModal(false)}
          />
        </Suspense>
      )}

      {/* Modale Backup e Dati */}
      {showBackupModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Gestione Backup e Dati"
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-up"
          onClick={() => setShowBackupModal(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setShowBackupModal(false);
          }}
        >
          <div
            className="bg-stone-900 light:bg-white rounded-t-3xl sm:rounded-3xl border-t sm:border border-stone-800/90 light:border-stone-200 max-w-2xl w-full shadow-2xl h-[94dvh] sm:h-auto sm:max-h-[85dvh] flex flex-col overflow-hidden overscroll-contain modal-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-stone-700 light:bg-stone-300 mx-auto mt-2.5 sm:hidden shrink-0" />
            <div className="flex items-center justify-between px-4 py-3.5 sm:p-6 border-b border-stone-800 light:border-stone-200 shrink-0 bg-stone-900 light:bg-white">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 light:bg-amber-100 border border-amber-500/30 light:border-amber-300 flex items-center justify-center text-amber-400 light:text-amber-600 shrink-0">
                  <Database size={20} />
                </div>
                <div>
                  <h2 className="font-serif text-lg sm:text-xl font-bold text-stone-100 light:text-stone-900 leading-tight">
                    Gestione Backup e Dati
                  </h2>
                  <p className="text-xs text-stone-400 light:text-stone-500">
                    Esporta o ripristina la tua libreria in formato JSON
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowBackupModal(false)}
                className="w-9 h-9 rounded-full bg-stone-800/90 light:bg-stone-100 border border-stone-700 light:border-stone-300 flex items-center justify-center text-stone-200 light:text-stone-700 hover:text-stone-100 light:hover:text-stone-900 hover:bg-stone-750 light:hover:bg-stone-200 transition-colors cursor-pointer shrink-0 active:scale-95"
                aria-label="Chiudi finestra"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,1.25rem))] sm:pb-6 overflow-y-auto flex-1">
              <Suspense fallback={null}>
                <BackupManager
                  books={books}
                  goals={goals}
                  onRestoreCompleted={() => {
                    loadBooks(true, { force: true, manual: true });
                    refreshGoals();
                    setShowBackupModal(false);
                    toast({ message: 'Backup ripristinato con successo! Libreria aggiornata. 📚', type: 'success' });
                  }}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Popup di conferma eliminazione libro */}
      {bookToConfirmDelete && (
        <ConfirmDeleteDialog
          book={bookToConfirmDelete}
          title="Eliminare questo libro?"
          description={`Vuoi davvero rimuovere "${bookToConfirmDelete.title}" dalla tua libreria?`}
          confirmLabel="Elimina libro"
          cancelLabel="Annulla"
          onCancel={() => setBookToConfirmDelete(null)}
          onConfirm={() => {
            const target = bookToConfirmDelete;
            setBookToConfirmDelete(null);
            executeDeleteBook(target);
          }}
        />
      )}
    </div>
  );
}
