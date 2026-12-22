/**
 * "The database just refused this phone", said once and heard by AuthProvider.
 *
 * For a phone on a dispatcher's code, a refusal usually means the code was
 * revoked or ran out a moment ago. AuthProvider asks the server, and if so
 * signs the phone out with the reason, before lib/db/listen has finished its
 * retries and put a permissions error on the screen.
 */
const listeners = new Set<() => void>();

export function reportRefusal() {
  for (const listener of listeners) listener();
}

export function onRefusal(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
