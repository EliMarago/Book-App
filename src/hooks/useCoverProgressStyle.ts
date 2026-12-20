import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  buildCoverProgressColors,
  extractSpinePaletteFromCoverUrl,
  getCachedCoverSpinePalette,
  type CoverProgressColors,
  type ExtractedSpinePalette,
} from '@/lib/spineColorExtractor';

// Snapshot reattivo degli attributi `data-progress-color` e `data-theme` su <html>,
// condiviso con un unico MutationObserver per zero prop-drilling e zero costo quando disattivo.
const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;
let cachedSnapshot = 'auto|dark';

function readDomSnapshot(): string {
  if (typeof document === 'undefined') return 'auto|dark';
  const root = document.documentElement;
  const mode = root.getAttribute('data-progress-color') || 'auto';
  const isLight =
    root.getAttribute('data-theme') === 'light' || root.classList.contains('light');
  return `${mode}|${isLight ? 'light' : 'dark'}`;
}

function subscribeDom(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof document !== 'undefined' && !observer) {
    cachedSnapshot = readDomSnapshot();
    observer = new MutationObserver(() => {
      const next = readDomSnapshot();
      if (next !== cachedSnapshot) {
        cachedSnapshot = next;
        listeners.forEach((fn) => fn());
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-progress-color', 'data-theme', 'class'],
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && observer) {
      observer.disconnect();
      observer = null;
    }
  };
}

function getDomSnapshot(): string {
  const next = readDomSnapshot();
  if (next !== cachedSnapshot) cachedSnapshot = next;
  return cachedSnapshot;
}

/**
 * Restituisce i colori della barra di avanzamento estratti dalla copertina del libro
 * SOLO quando l'utente ha selezionato l'opzione "Copertina" nelle Impostazioni e il libro
 * è attivo (es. in lettura). Altrimenti restituisce `null` e la barra usa le classi CSS standard.
 */
export function useCoverProgressColors(
  coverUrl: string | null | undefined,
  enabled: boolean,
  forceDark = false
): CoverProgressColors | null {
  const snapshot = useSyncExternalStore(subscribeDom, getDomSnapshot, () => 'auto|dark');
  const [mode, theme] = snapshot.split('|');
  const isCoverMode = enabled && mode === 'cover' && Boolean(coverUrl);
  const isLightTheme = !forceDark && theme === 'light';

  const [extracted, setExtracted] = useState<{ url: string; palette: ExtractedSpinePalette | null } | null>(
    () => {
      if (!isCoverMode || !coverUrl) return null;
      const cached = getCachedCoverSpinePalette(coverUrl);
      return cached ? { url: coverUrl, palette: cached } : null;
    }
  );

  useEffect(() => {
    if (!isCoverMode || !coverUrl) return;
    const cached = getCachedCoverSpinePalette(coverUrl);
    if (cached) {
      setExtracted({ url: coverUrl, palette: cached });
      return;
    }
    let cancelled = false;
    extractSpinePaletteFromCoverUrl(coverUrl).then((palette) => {
      if (!cancelled) {
        setExtracted({ url: coverUrl, palette });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isCoverMode, coverUrl]);

  return useMemo(() => {
    if (!isCoverMode || !coverUrl) return null;
    const palette =
      extracted && extracted.url === coverUrl
        ? extracted.palette
        : getCachedCoverSpinePalette(coverUrl);
    if (!palette) return null;
    return buildCoverProgressColors(palette, isLightTheme);
  }, [isCoverMode, coverUrl, extracted, isLightTheme]);
}
