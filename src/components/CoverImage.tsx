import { useLayoutEffect, useRef, useState } from 'react';
import { optimizeCoverUrl } from '@/lib/coverUrl';

// Cache in memoria degli URL già caricati in questa sessione:
// evita il flash del segnaposto e il ritardo di dissolvenza quando si cambia scheda o vista.
const loadedCoverUrls = new Set<string>();
const MAX_LOADED_CACHE = 500;

function rememberLoadedUrl(url: string) {
  if (loadedCoverUrls.size >= MAX_LOADED_CACHE) {
    const first = loadedCoverUrls.values().next().value;
    if (first) loadedCoverUrls.delete(first);
  }
  loadedCoverUrls.add(url);
}

type CoverImageProps = React.ImgHTMLAttributes<HTMLImageElement> & {
  src: string;
  /** Larghezza canonica della miniatura (default 300px, condivisa tra Schede, Scaffale e Modali per massimizzare la cache) */
  thumbWidth?: number;
  /** Imposta caricamento immediato ad alta priorità per le copertine visibili subito in cima allo schermo */
  priority?: boolean;
};

/**
 * Copertina leggera e reattiva:
 * - normalizza l'URL verso una miniatura canonica condivisa tra tutte le viste (1 solo download + cache PWA);
 * - se già caricata in sessione o in cache browser appare istantaneamente a 0ms senza dissolvenza;
 * - se la miniatura ottimizzata fallisce ripiega sull'URL originale.
 */
export function CoverImage({
  src,
  thumbWidth = 300,
  priority = false,
  className = '',
  loading,
  fetchPriority,
  onLoad,
  onError,
  ...props
}: CoverImageProps) {
  const optimized = optimizeCoverUrl(src, thumbWidth);
  const [useOriginalFor, setUseOriginalFor] = useState<string | null>(null);
  const currentSrc = useOriginalFor === src ? src : optimized;

  const alreadyCached = loadedCoverUrls.has(currentSrc);
  const [settledSrc, setSettledSrc] = useState<string | null>(() => (alreadyCached ? currentSrc : null));
  const [loaded, setLoaded] = useState<boolean>(() => alreadyCached);
  const [instant, setInstant] = useState<boolean>(() => alreadyCached);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const settled = alreadyCached || settledSrc === currentSrc;
  const visible = alreadyCached || (settled && loaded);

  useLayoutEffect(() => {
    const el = imgRef.current;
    if (!el || settled) return;
    if (el.complete && el.naturalWidth > 0) {
      rememberLoadedUrl(currentSrc);
      setInstant(true);
      setSettledSrc(currentSrc);
      setLoaded(true);
    }
  }, [currentSrc, settled]);

  const resolvedLoading = loading ?? (priority || alreadyCached ? 'eager' : 'lazy');
  const resolvedDecoding = alreadyCached ? 'sync' : 'async';
  const resolvedFetchPriority = fetchPriority ?? (priority ? 'high' : undefined);

  return (
    <>
      {!settled && (
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-stone-800 via-stone-700/70 to-stone-800 light:from-stone-200 light:via-stone-100 light:to-stone-200"
        />
      )}
      <img
        ref={imgRef}
        decoding={resolvedDecoding}
        loading={resolvedLoading}
        // React 18 non riconosce la prop camelCase: usiamo l'attributo HTML minuscolo
        {...(resolvedFetchPriority ? { fetchpriority: resolvedFetchPriority } : {})}
        {...props}
        src={currentSrc}
        onLoad={(e) => {
          rememberLoadedUrl(currentSrc);
          setSettledSrc(currentSrc);
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={(e) => {
          // La miniatura ottimizzata non è disponibile: riprova con l'URL originale prima di arrendersi
          if (currentSrc !== src) {
            setInstant(false);
            setUseOriginalFor(src);
            return;
          }
          setSettledSrc(currentSrc);
          setLoaded(false);
          onError?.(e);
        }}
        className={`${className} ${instant || alreadyCached ? '' : 'transition-opacity duration-150'} ${visible ? 'opacity-100' : 'opacity-0'}`}
      />
    </>
  );
}
