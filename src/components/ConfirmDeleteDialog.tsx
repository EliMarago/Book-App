import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookMarked, Loader2, Trash2, X } from 'lucide-react';
import type { Book } from '@/lib/supabase';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock';
import { CoverImage } from './CoverImage';

interface ConfirmDeleteDialogProps {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Se fornito, mostra l'anteprima della copertina del libro da eliminare */
  book?: Book | null;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
}

export function ConfirmDeleteDialog({
  title,
  description,
  confirmLabel = 'Elimina',
  cancelLabel = 'Annulla',
  book,
  onConfirm,
  onCancel,
}: ConfirmDeleteDialogProps) {
  const [busy, setBusy] = useState(false);

  useBodyScrollLock();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      if (!busy) onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel, busy]);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-delete-title"
      aria-describedby="confirm-delete-desc"
      className="fixed inset-0 z-[80] bg-stone-950/80 light:bg-stone-900/55 flex items-center justify-center p-5"
      onClick={() => !busy && onCancel()}
    >
      <div
        style={{ animation: 'sheet-scale-in 180ms cubic-bezier(0.16, 1, 0.3, 1) both' }}
        className="relative w-full max-w-[336px] sm:max-w-sm -mt-6 sm:mt-0 bg-stone-900 light:bg-white border border-stone-800 light:border-stone-200 rounded-3xl shadow-[0_24px_48px_-12px_rgba(0,0,0,0.65)] px-5 py-5 sm:p-6 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label="Chiudi finestra di conferma"
          className="absolute top-3.5 right-3.5 p-1.5 rounded-full text-stone-400 hover:text-stone-100 light:text-stone-600 light:hover:text-stone-950 hover:bg-stone-800 light:hover:bg-stone-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <X size={18} />
        </button>

        {book ? (
          <>
            <div className="relative mx-auto w-16 aspect-[2/3] rounded-lg overflow-hidden shadow-[0_8px_18px_-4px_rgba(0,0,0,0.5)] bg-stone-800 light:bg-stone-100 border border-stone-700/80 light:border-stone-200 flex items-center justify-center">
              {book.cover_url ? (
                <CoverImage src={book.cover_url} alt="" thumbWidth={120} className="w-full h-full object-cover" />
              ) : (
                <BookMarked size={20} className="text-stone-400" />
              )}
            </div>
            <div className="mx-auto -mt-3 relative w-8 h-8 rounded-full bg-rose-600 text-white flex items-center justify-center ring-4 ring-stone-900 light:ring-white shadow-[0_4px_10px_rgba(0,0,0,0.35)]">
              <Trash2 size={14} strokeWidth={2.3} />
            </div>
          </>
        ) : (
          <div className="mx-auto w-11 h-11 rounded-2xl bg-rose-500/15 light:bg-rose-100 border border-rose-500/35 light:border-rose-300 text-rose-300 light:text-rose-800 flex items-center justify-center">
            <Trash2 size={20} />
          </div>
        )}

        <h2
          id="confirm-delete-title"
          className="mt-3 font-serif text-lg sm:text-xl font-bold text-stone-100 light:text-stone-950"
        >
          {title}
        </h2>

        <p
          id="confirm-delete-desc"
          className="mt-1.5 text-xs sm:text-sm text-stone-300 light:text-stone-700 leading-relaxed"
        >
          {description}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="w-full py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold text-stone-200 light:text-stone-800 bg-stone-800 hover:bg-stone-750 light:bg-stone-100 light:hover:bg-stone-200 border border-stone-700 light:border-stone-300 transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold bg-rose-600 hover:bg-rose-500 text-white shadow-[0_6px_16px_-4px_rgba(225,29,72,0.45)] transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
