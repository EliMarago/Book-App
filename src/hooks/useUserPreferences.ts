import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, getFreshUserDeduped } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';

export type AccentPaletteId = 'amber' | 'rose' | 'sage' | 'burgundy' | 'navy';
export type ProgressBarColorId =
  | 'auto'
  | 'cover'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'burgundy'
  | 'navy'
  | 'champagne'
  | 'terracotta';
export type StartupTab = 'all' | 'reading' | 'completed' | 'want';

export interface UserPreferences {
  accent: AccentPaletteId;
  progressColor: ProgressBarColorId;
  libraryName: string;
  defaultTab: StartupTab;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  accent: 'amber',
  progressColor: 'auto',
  libraryName: '',
  defaultTab: 'all',
};

export const ACCENT_PALETTES: {
  id: AccentPaletteId;
  label: string;
  swatch: string;
}[] = [
  { id: 'amber', label: 'Ambra', swatch: '#f59e0b' },
  { id: 'rose', label: 'Rosa Cipria', swatch: '#e16582' },
  { id: 'sage', label: 'Salvia', swatch: '#4aa56b' },
  { id: 'burgundy', label: 'Borgogna', swatch: '#9f3250' },
  { id: 'navy', label: 'Blu Notte', swatch: '#4f78c4' },
];

export const PROGRESS_BAR_COLORS: {
  id: ProgressBarColorId;
  label: string;
  swatch: string;
  isAuto?: boolean;
  isCover?: boolean;
}[] = [
  {
    id: 'auto',
    label: 'Palette',
    swatch: 'conic-gradient(from 45deg, #f59e0b, #e16582, #4aa56b, #4f78c4, #f59e0b)',
    isAuto: true,
  },
  {
    id: 'cover',
    label: 'Copertina',
    swatch: 'linear-gradient(135deg, #38bdf8 0%, #c084fc 50%, #fb7185 100%)',
    isCover: true,
  },
  { id: 'emerald', label: 'Smeraldo', swatch: '#10b981' },
  { id: 'amber', label: 'Ambra', swatch: '#f59e0b' },
  { id: 'rose', label: 'Rosa', swatch: '#e16582' },
  { id: 'burgundy', label: 'Borgogna', swatch: '#b83b5e' },
  { id: 'navy', label: 'Blu', swatch: '#4f78c4' },
  { id: 'champagne', label: 'Champagne', swatch: '#d6c7b2' },
  { id: 'terracotta', label: 'Terracotta', swatch: '#cf7457' },
];

const STORAGE_KEY = 'bookshelf_user_prefs_v1';
const SYNC_COOLDOWN_MS = 5 * 60 * 1000;

function isValidAccent(v: unknown): v is AccentPaletteId {
  return v === 'amber' || v === 'rose' || v === 'sage' || v === 'burgundy' || v === 'navy';
}

function isValidProgressColor(v: unknown): v is ProgressBarColorId {
  return (
    v === 'auto' ||
    v === 'cover' ||
    v === 'emerald' ||
    v === 'amber' ||
    v === 'rose' ||
    v === 'burgundy' ||
    v === 'navy' ||
    v === 'champagne' ||
    v === 'terracotta'
  );
}

function isValidTab(v: unknown): v is StartupTab {
  return v === 'all' || v === 'reading' || v === 'completed' || v === 'want';
}

function normalizePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== 'object') return DEFAULT_USER_PREFERENCES;
  const r = raw as Record<string, unknown>;
  return {
    accent: isValidAccent(r.accent) ? r.accent : DEFAULT_USER_PREFERENCES.accent,
    progressColor: isValidProgressColor(r.progressColor)
      ? r.progressColor
      : DEFAULT_USER_PREFERENCES.progressColor,
    libraryName: typeof r.libraryName === 'string' ? r.libraryName.slice(0, 40) : '',
    defaultTab: isValidTab(r.defaultTab) ? r.defaultTab : DEFAULT_USER_PREFERENCES.defaultTab,
  };
}

export function getStoredUserPreferences(): UserPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizePreferences(JSON.parse(raw)) : DEFAULT_USER_PREFERENCES;
  } catch {
    return DEFAULT_USER_PREFERENCES;
  }
}

function saveLocalPreferences(prefs: UserPreferences) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function applyAppearanceToDom(accent: AccentPaletteId, progressColor: ProgressBarColorId) {
  try {
    document.documentElement.setAttribute('data-accent', accent);
    if (progressColor && progressColor !== 'auto') {
      document.documentElement.setAttribute('data-progress-color', progressColor);
    } else {
      document.documentElement.removeAttribute('data-progress-color');
    }
  } catch {
    // ignore
  }
}

/**
 * Preferenze personali dell'app (palette di accento, colore barra avanzamento, nome della libreria, scheda di avvio).
 * Salvate in localStorage per avvio istantaneo a 0ms e sincronizzate nei metadati utente Supabase.
 */
export function useUserPreferences() {
  const { user, authReady } = useAuth();
  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    const initial = getStoredUserPreferences();
    applyAppearanceToDom(initial.accent, initial.progressColor);
    return initial;
  });

  const prefsRef = useRef<UserPreferences>(preferences);
  const lastSyncRef = useRef<number>(0);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    prefsRef.current = preferences;
    applyAppearanceToDom(preferences.accent, preferences.progressColor);
  }, [preferences]);

  const refreshFromRemote = useCallback(async (force = false) => {
    if (!force && Date.now() - lastSyncRef.current < SYNC_COOLDOWN_MS) return;
    try {
      const { data, error } = await getFreshUserDeduped(force);
      if (error || !data.user) return;
      lastSyncRef.current = Date.now();
      const remote = data.user.user_metadata?.app_preferences;
      if (!remote) return;
      const normalized = normalizePreferences(remote);
      prefsRef.current = normalized;
      saveLocalPreferences(normalized);
      applyAppearanceToDom(normalized.accent, normalized.progressColor);
      setPreferences(normalized);
    } catch {
      // ignore network errors
    }
  }, []);

  useEffect(() => {
    const metaPrefs = user?.user_metadata?.app_preferences;
    if (metaPrefs) {
      const normalized = normalizePreferences(metaPrefs);
      prefsRef.current = normalized;
      saveLocalPreferences(normalized);
      applyAppearanceToDom(normalized.accent, normalized.progressColor);
      setPreferences(normalized);
    }
  }, [user]);

  const userId = user?.id;
  useEffect(() => {
    if (!authReady || !userId) return;
    if (navigator.onLine) {
      refreshFromRemote(false);
    }
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [authReady, userId, refreshFromRemote]);

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    const next = normalizePreferences({ ...prefsRef.current, ...patch });
    prefsRef.current = next;
    saveLocalPreferences(next);
    applyAppearanceToDom(next.accent, next.progressColor);
    setPreferences(next);

    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      try {
        await supabase.auth.updateUser({ data: { app_preferences: next } });
      } catch {
        // salvato comunque in localStorage
      }
    }, 500);
  }, []);

  return {
    preferences,
    updatePreferences,
  };
}
