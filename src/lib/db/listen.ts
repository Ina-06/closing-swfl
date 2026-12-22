"use client";

import {
  onSnapshot,
  type DocumentReference,
  type DocumentSnapshot,
  type FirestoreError,
  type Query,
  type QuerySnapshot,
  type SnapshotListenOptions,
  type Unsubscribe,
} from "firebase/firestore";
import { getClientAuth } from "@/lib/firebase/client";
import { reportRefusal } from "@/lib/refusals";

/**
 * onSnapshot that waits out a sign-in still settling, instead of giving up.
 *
 * A Firestore listener that is refused once is dead for good, so a single
 * "permission denied" used to stick on screen until the page was refreshed.
 * And it is refused in perfectly ordinary moments: the screen subscribing a
 * beat before Firestore has switched over to the key just signed in with
 * (Main menu → another screen), or a phone coming back after an hour in a
 * pocket with its sign-in token run out.
 *
 * So a refusal is first treated as "not signed in yet": the sign-in token is
 * refreshed and the listener tries again, a few times over about ten seconds,
 * while the screen keeps showing its loading placeholder. Only if it is still
 * refused after that does the error reach the screen — that is a real
 * permissions problem, such as rules not published. Even then it tries again
 * by itself when the phone comes back to the app, so a refresh is never the
 * only way out.
 *
 * Every refusal is also reported (lib/refusals): on a dispatcher's code it may
 * mean the code has ended, and then the phone is signed out, not retried.
 */

/** Waits between tries: about ten seconds in all before the screen is told. */
const RETRY_DELAYS_MS = [400, 1000, 2000, 3000, 4000];

/** The refusals a sign-in that is still settling produces. Anything else is passed on at once. */
function isAuthRefusal(error: FirestoreError) {
  return error.code === "permission-denied" || error.code === "unauthenticated";
}

/** A fresh sign-in token, so the next try carries the role the rules check. */
async function refreshToken() {
  try {
    await getClientAuth().currentUser?.getIdToken(true);
  } catch {
    // Offline or mid-sign-out: the next try finds out soon enough.
  }
}

type Target<T> = DocumentReference<T> | Query<T>;
type SnapshotOf<R> = R extends DocumentReference<infer T>
  ? DocumentSnapshot<T>
  : R extends Query<infer T>
    ? QuerySnapshot<T>
    : never;

export function listen<R extends Target<unknown>>(
  target: R,
  onNext: (snapshot: SnapshotOf<R>) => void,
  onError: (error: FirestoreError) => void,
): Unsubscribe;
export function listen<R extends Target<unknown>>(
  target: R,
  options: SnapshotListenOptions,
  onNext: (snapshot: SnapshotOf<R>) => void,
  onError: (error: FirestoreError) => void,
): Unsubscribe;
export function listen<R extends Target<unknown>>(
  target: R,
  ...rest:
    | [(snapshot: SnapshotOf<R>) => void, (error: FirestoreError) => void]
    | [SnapshotListenOptions, (snapshot: SnapshotOf<R>) => void, (error: FirestoreError) => void]
): Unsubscribe {
  const [options, onNext, onError] =
    rest.length === 3 ? rest : ([{}, rest[0], rest[1]] as const);

  let current: Unsubscribe | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  /** Refused for good, as far as the tries went — the next focus tries again. */
  let failed = false;
  let stopped = false;

  const start = () => {
    if (stopped) return;
    timer = null;
    // Each overload of onSnapshot takes exactly one of the two targets; the
    // cast keeps one call site rather than two identical ones.
    current = onSnapshot(
      target as DocumentReference<unknown>,
      options,
      (snapshot) => {
        // Only the server's answer counts as getting through. Every try
        // shows the phone's saved copy first, and counting that would reset
        // the tries for ever on a refusal that is real.
        if (!snapshot.metadata.fromCache) {
          attempt = 0;
          failed = false;
        }
        onNext(snapshot as unknown as SnapshotOf<R>);
      },
      (error) => {
        current = null;
        if (stopped) return;
        if (isAuthRefusal(error)) reportRefusal();
        if (isAuthRefusal(error) && attempt < RETRY_DELAYS_MS.length) {
          const delay = RETRY_DELAYS_MS[attempt];
          attempt += 1;
          void refreshToken().then(() => {
            if (!stopped) timer = setTimeout(start, delay);
          });
          return;
        }
        failed = true;
        onError(error);
      },
    );
  };

  /** Back in the app after a refusal that stuck: one more round of tries. */
  const onReturn = () => {
    if (stopped || !failed || current || timer) return;
    if (document.visibilityState === "hidden") return;
    failed = false;
    attempt = 0;
    void refreshToken().then(start);
  };

  start();
  window.addEventListener("focus", onReturn);
  document.addEventListener("visibilitychange", onReturn);

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    current?.();
    window.removeEventListener("focus", onReturn);
    document.removeEventListener("visibilitychange", onReturn);
  };
}
