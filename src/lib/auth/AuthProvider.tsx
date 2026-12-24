"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  browserLocalPersistence,
  inMemoryPersistence,
  onIdTokenChanged,
  setPersistence,
  signInWithCustomToken,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { firebaseConfigured, getClientAuth } from "@/lib/firebase/client";
import { onRefusal } from "@/lib/refusals";
import { codeAccessOf, ROLES, type CodeAccess, type Role } from "@/lib/constants";

export type AuthState =
  /** Still resolving the stored session — show nothing rather than a flash of the login screen. */
  | { status: "loading" }
  /** The NEXT_PUBLIC_FIREBASE_* vars are missing. Only reachable by whoever is deploying. */
  | { status: "unconfigured" }
  | { status: "signedOut" }
  | {
      status: "signedIn";
      role: Role;
      uid: string;
      /** When a code's session dies. Null for the permanent roles. */
      keyExpiresAt: number | null;
      /** Which screens a code opens. Null for the permanent roles. */
      codeAccess: CodeAccess | null;
    };

type AuthContextValue = AuthState & {
  /** This phone was just signed out because its code expired or was revoked. */
  codeEnded: boolean;
  signIn: (key: string, role: Role) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function isRole(value: unknown): value is Role {
  return typeof value === "string" && ROLES.includes(value as Role);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>(
    firebaseConfigured ? { status: "loading" } : { status: "unconfigured" },
  );

  const [codeEnded, setCodeEnded] = useState(false);

  useEffect(() => {
    if (!firebaseConfigured) return;

    /**
     * onIdTokenChanged rather than onAuthStateChanged: it also fires on the
     * hourly token refresh, so the role claim we hold never goes stale on a
     * phone that has been open all night.
     */
    return onIdTokenChanged(getClientAuth(), async (user) => {
      if (!user) {
        setState({ status: "signedOut" });
        return;
      }

      const { claims } = await user.getIdTokenResult();
      if (!isRole(claims.role)) {
        // A session without a role can do nothing anyway — the rules would
        // reject every read. Clear it so the login screen is reachable.
        await firebaseSignOut(getClientAuth());
        setState({ status: "signedOut" });
        return;
      }

      const keyExpiresAt =
        typeof claims.keyExp === "number" ? claims.keyExp : null;

      /**
       * An expired code.
       *
       * firestore.rules already refuses this session, so the only thing left to
       * do is say so plainly rather than leave a stand-in staring at a screen
       * of permission errors.
       */
      if (claims.role === "onetime" && (keyExpiresAt ?? 0) <= Date.now()) {
        setCodeEnded(true);
        await firebaseSignOut(getClientAuth());
        setState({ status: "signedOut" });
        return;
      }

      setState({
        status: "signedIn",
        role: claims.role,
        uid: user.uid,
        keyExpiresAt,
        codeAccess: claims.role === "onetime" ? codeAccessOf(claims.keyFor) : null,
      });
    });
  }, []);

  /**
   * A phone on a code is signed out when the code ends. The rules cut it off
   * the moment dispatch revokes; this is what makes the screen say so. Asked
   * as soon as the database refuses anything, and on a timer besides.
   */
  const codeUid = state.status === "signedIn" && state.codeAccess ? state.uid : null;
  useEffect(() => {
    if (!codeUid) return;
    let live = true;
    let asking = false;
    const check = async () => {
      // Every list on the screen is refused at once; one question covers them.
      if (asking || document.visibilityState === "hidden") return;
      asking = true;
      const good = await codeStillLive();
      asking = false;
      if (good || !live) return;
      setCodeEnded(true);
      await firebaseSignOut(getClientAuth());
    };
    void check();
    const timer = window.setInterval(check, CODE_CHECK_MS);
    document.addEventListener("visibilitychange", check);
    const stopRefusals = onRefusal(() => void check());
    return () => {
      live = false;
      window.clearInterval(timer);
      stopRefusals();
      document.removeEventListener("visibilitychange", check);
    };
  }, [codeUid]);

  const signIn = useCallback(async (key: string, role: Role) => {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, role }),
    });

    const payload: { token?: string; error?: string } = await response
      .json()
      .catch(() => ({}));

    if (!response.ok || !payload.token) {
      throw new Error(payload.error ?? "Could not sign in.");
    }

    setCodeEnded(false);
    // The settings screen is never remembered: closing or reloading the page
    // locks it. Every other sign-in stays on the device as it always has.
    await setPersistence(
      getClientAuth(),
      role === "settings" ? inMemoryPersistence : browserLocalPersistence,
    );
    // The listener above sets the state once Firebase accepts the token.
    await signInWithCustomToken(getClientAuth(), payload.token);
  }, []);

  const signOut = useCallback(async () => {
    if (!firebaseConfigured) return;
    await firebaseSignOut(getClientAuth());
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, codeEnded, signIn, signOut }),
    [state, codeEnded, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return context;
}

/**
 * Whether this session runs the morning list: the closer's key, or a code
 * issued for opening. The same line firestore.rules draws with isOpener().
 */
export function runsOpening(auth: AuthState): boolean {
  if (auth.status !== "signedIn") return false;
  return auth.role === "closer" || auth.codeAccess === "opener" || auth.codeAccess === "both";
}

/** How often a phone on a code asks whether the code is still good. */
const CODE_CHECK_MS = 20_000;

/** False only when the server says so. No signal is not an answer. */
async function codeStillLive(): Promise<boolean> {
  try {
    const user = getClientAuth().currentUser;
    if (!user) return true;
    const response = await fetch("/api/keys/status", {
      headers: { Authorization: `Bearer ${await user.getIdToken()}` },
    });
    if (!response.ok) return true;
    const payload: { live?: boolean } = await response.json();
    return payload.live !== false;
  } catch {
    return true;
  }
}

/** Where each role lands after signing in. A code goes by lib/door instead. */
export const HOME_FOR_ROLE: Record<Role, string> = {
  dispatcher: "/dispatch",
  closer: "/closer",
  hr: "/hr",
  repairs: "/repairs",
  mt: "/mt",
  settings: "/settings",
  onetime: "/closer",
};
