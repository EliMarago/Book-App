import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, getFreshUserDeduped } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';

export type AccentPaletteId = 'amber' | 'rose' | 'sage' | 'burgundy' | 'navy';
export type StartupTab = 'all' | 'reading' | 'completed' | 'want';

export interface UserPreferences {
  accent: AccentPaletteId;
  libraryName: string;
  defaultTab: StartupTab;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  accent: 'amber',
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

const STORAGE_KEY = 'bookshelf_user_prefs_v1';
const SYNC_COOLDOWN_MS = 5 * 60 * 1000;

function isValidAccent(v: unknown): v is AccentPaletteId {
  return v === 'amber' || v === 'rose' || v === 'sage' || v === 'burgundy' || v === 'navy';
}

function isValidTab(v: unknown): v is StartupTab {
  return v === 'all' || v === 'reading' || v === 'completed' || v === 'want';
}

function normalizePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== 'object') return DEFAULT_USER_PREFERENCES;
  const r = raw as Record<string, unknown>;
  return {
    accent: isValidAccent(r.accent) ? r.accent : DEFAULT_USER_PREFERENCES.accent,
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

function applyAccentToDom(accent: AccentPaletteId) {
  try {
    document.documentElement.setAttribute('data-accent', accent);
  } catch {
    // ignore
  }
}

/**
 * Preferenze personali dell'app (palette di accento, nome della libreria, scheda di avvio).
 * Salvate in localStorage per avvio istantaneo a 0ms e sincronizzate nei metadati utente Supabase.
 */
export function useUserPreferences() {
  const { user, authReady } = useAuth();
  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    const initial = getStoredUserPreferences();
    applyAccentToDom(initial.accent);
    return initial;
  });

  const prefsRef = useRef<UserPreferences>(preferences);
  const lastSyncRef = useRef<number>(0);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    prefsRef.current = preferences;
    applyAccentToDom(preferences.accent);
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
      applyAccentToDom(normalized.accent);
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
      applyAccentToDom(normalized.accent);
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
    applyAccentToDom(next.accent);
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
