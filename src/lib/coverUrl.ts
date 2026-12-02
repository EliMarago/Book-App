/**
 * Normalizza e restituisce una versione ridimensionata della copertina quando il CDN lo supporta,
 * così da evitare download lenti (600–1800px), redirect http->https e cache-miss tra viste diverse.
 * Per URL non riconosciuti restituisce l'URL HTTPS originale invariato.
 */
export function optimizeCoverUrl(url: string, width = 300): string {
  if (!url) return url;

  // Evita un redirect extra http -> https sui vecchi URL salvati (Google Books / OpenLibrary)
  const normalized = url.startsWith('http://') ? `https://${url.slice(7)}` : url;

  // Apple Books / iTunes: usa bounding-box quadrato standard pre-cachato dal CDN (es. 300x300bb.jpg)
  // preservando le proporzioni reali della copertina senza scatenare 404/resize lenti
  if (normalized.includes('mzstatic.com')) {
    return normalized.replace(/\/\d+x\d+bb(\.\w+)$/, `/${width}x${width}bb$1`);
  }

  // OpenLibrary: per le miniature usa -M.jpg (5–10x più leggero e veloce di -L.jpg)
  if (normalized.includes('covers.openlibrary.org') && width <= 320) {
    return normalized.replace(/-L(\.(?:jpe?g|png|webp))$/i, '-M$1');
  }

  // Amazon / Goodreads: .../12345.jpg oppure .../12345._SY475_.jpg -> .../12345._SX300_.jpg
  if (normalized.includes('media-amazon.com') || normalized.includes('ssl-images-amazon.com')) {
    return normalized.replace(/(\/[^/.]+)(\._[A-Z0-9_,]+_)?\.(jpe?g|png|webp)$/i, `$1._SX${width}_.$3`);
  }

  return normalized;
}
