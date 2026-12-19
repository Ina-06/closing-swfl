/**
 * The station key, kept on this device for one shift.
 *
 * "Main menu" signs the session out so another door can be picked, and
 * nobody should have to type the key again to cross from the opener to the
 * closer at the end of a morning. So a key that signed in is kept for twelve
 * hours and put back in the box; after that the box is empty again, as it is
 * on a phone that was never used here. A one-time code is never kept.
 */

const STORE = "closing:savedKey";
export const SAVED_KEY_HOURS = 12;

type Saved = { key: string; until: number };

export function saveKey(key: string) {
  if (!key) return;
  try {
    const saved: Saved = { key, until: Date.now() + SAVED_KEY_HOURS * 3_600_000 };
    window.localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Private mode or storage full: typing it again is the old behaviour.
  }
}

/** The kept key, or null when there is none or it has run out. */
export function readSavedKey(): string | null {
  try {
    const raw = window.localStorage.getItem(STORE);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<Saved>;
    if (typeof saved.key !== "string" || typeof saved.until !== "number" || saved.until <= Date.now()) {
      window.localStorage.removeItem(STORE);
      return null;
    }
    return saved.key;
  } catch {
    return null;
  }
}

export function forgetKey() {
  try {
    window.localStorage.removeItem(STORE);
  } catch {
    // Nothing to forget.
  }
}
