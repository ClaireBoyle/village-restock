// "Just looking" (admins only): this device can open and look at anything, but nothing it taps changes a restock.
// Kept on this device (localStorage), off by default. Two layers: the screen ignores taps on anything but
// navigation (components/JustLooking), and the device refuses to queue any change for the server (local-db).
const KEY = 'vr-just-looking';
const EVENT = 'vr-just-looking';
const NOTE = 'vr-just-looking-note';

export function justLooking(): boolean {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setJustLooking(on: boolean) {
  try { if (on) window.localStorage.setItem(KEY, '1'); else window.localStorage.removeItem(KEY); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

export function onJustLookingChange(fn: () => void): () => void {
  window.addEventListener(EVENT, fn);
  const storage = (e: StorageEvent) => { if (e.key === KEY) fn(); };
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', storage); };
}

/** Show a short note on the Just looking banner (e.g. "Not started yet"). */
export function noteJustLooking(msg: string) { window.dispatchEvent(new CustomEvent(NOTE, { detail: msg })); }
export function onJustLookingNote(fn: (msg: string) => void): () => void {
  const h = (e: Event) => fn(String((e as CustomEvent).detail ?? ''));
  window.addEventListener(NOTE, h);
  return () => window.removeEventListener(NOTE, h);
}

/** Thrown when a change is refused because Just looking is on. */
export class JustLookingError extends Error {
  constructor() { super('Just looking is on: nothing was changed.'); this.name = 'JustLookingError'; }
}
