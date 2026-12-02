export const PROFILE_AVATAR_KEY = 'bookshelf_profile_avatar';

export const READER_AVATARS = [
  { id: 'initial', label: 'Iniziale', emoji: '' },
  { id: 'books', label: 'Libri', emoji: '📚' },
  { id: 'coffee', label: 'Caffè', emoji: '☕' },
  { id: 'honey', label: 'Miele', emoji: '🍯' },
  { id: 'moon', label: 'Notturno', emoji: '🌙' },
  { id: 'quill', label: 'Penna', emoji: '🪶' },
  { id: 'sparkles', label: 'Magia', emoji: '✨' },
  { id: 'leaf', label: 'Natura', emoji: '🌿' },
  { id: 'crown', label: 'Reale', emoji: '👑' },
] as const;

export function getStoredProfileAvatar(metaAvatar?: string | null): string {
  try {
    const saved = localStorage.getItem(PROFILE_AVATAR_KEY);
    if (saved) return saved;
  } catch {
    // ignore
  }
  if (metaAvatar) return metaAvatar;
  return 'initial';
}
