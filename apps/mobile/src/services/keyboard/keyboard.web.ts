import { chordOf } from '@/utils/keyChords';

export const keyboardAvailable = true;

/** Combinaisons laissées au champ de saisie (édition du texte). */
const TEXT_EDITING = new Set(['mod+a', 'mod+z', 'mod+shift+z', 'mod+y']);

/**
 * Navigateur : écoute du clavier de la page ; une lettre seule n'agit pas
 * pendant une saisie. Le navigateur ne garde l'action par défaut de la
 * touche que si aucun raccourci ne l'a traitée (Entrée sur un bouton…).
 */
export function listenShortcuts(chords: readonly string[], onChord: (chord: string) => boolean): () => void {
  const wanted = new Set(chords);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    const chord = chordOf({ key: e.key, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey });
    if (!chord || !wanted.has(chord)) return;
    const target = e.target as HTMLElement | null;
    const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (typing && (!chord.startsWith('mod+') || TEXT_EDITING.has(chord))) return;
    if (onChord(chord)) e.preventDefault();
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
