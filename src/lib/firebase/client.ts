import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  browserLocalPersistence,
  setPersistence,
  type Auth,
} from "firebase/auth";
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";

/**
 * Browser-side Firebase.
 *
 * These NEXT_PUBLIC_ values are compiled into the client bundle and are meant
 * to be public — they identify the project, they do not grant access to it.
 * Access is decided by the custom-token role claim minted in /api/login and
 * enforced by the Firestore rules in firestore.rules.
 *
 * Each `process.env.NEXT_PUBLIC_*` is written out in full on purpose: Next
 * inlines these at build time by literal match, so `process.env[name]` would
 * silently come back undefined in the browser.
 */
const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/** True when every client env var is present. Drives the setup notice on the login screen. */
export const firebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

/**
 * Local testing only: point the browser at the Firebase emulators instead of
 * the real project, so a test run never writes into the station's data.
 * Off unless NEXT_PUBLIC_FIREBASE_EMULATORS is "1" — never set on Vercel.
 */
const useEmulators = process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "1";

let app: FirebaseApp | undefined;
let authInstance: Auth | undefined;
let dbInstance: Firestore | undefined;

function getFirebaseApp(): FirebaseApp {
  if (!firebaseConfigured) {
    throw new Error(
      "Firebase is not configured. Add the NEXT_PUBLIC_FIREBASE_* environment variables.",
    );
  }
  if (!app) {
    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  }
  return app;
}

/**
 * Auth, pinned to local persistence.
 *
 * Local persistence is the whole reason the closer never re-enters a key
 * mid-wave: the refresh token survives reloads, backgrounding, and the phone
 * locking. `setPersistence` returns a promise we deliberately do not await —
 * Firebase queues auth calls behind it internally.
 */
export function getClientAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getFirebaseApp());
    if (useEmulators) {
      connectAuthEmulator(authInstance, "http://127.0.0.1:9099", {
        disableWarnings: true,
      });
    }
    void setPersistence(authInstance, browserLocalPersistence);
  }
  return authInstance;
}

/**
 * Firestore, with the night cached on the device.
 *
 * The yard is a metal building with vans in it and the signal comes and goes.
 * With persistence on, a tap on Arrived is written to IndexedDB immediately,
 * shows on screen immediately, and goes to the server whenever the phone next
 * has a connection — including after the browser has been closed and reopened.
 * Reads work the same way, so a dead spot shows last night's list rather than
 * an empty screen.
 *
 * initializeFirestore rather than getFirestore, because the cache has to be
 * configured before anything touches the instance. The multi-tab manager is
 * there because the dispatcher keeps two windows open, and without it the
 * second one refuses to start.
 */
export function getDb(): Firestore {
  if (!dbInstance) {
    const app = getFirebaseApp();
    try {
      dbInstance = initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      // Already initialised, or a browser with no IndexedDB — private windows
      // on some phones. Working without a cache beats not working.
      dbInstance = getFirestore(app);
    }
    if (useEmulators) connectFirestoreEmulator(dbInstance, "127.0.0.1", 8080);
  }
  return dbInstance;
}
