"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { useAuth } from "@/lib/auth/AuthProvider";
import { lockScroll } from "@/lib/scrollLock";

/**
 * The gear on the main page, and the passkey behind it.
 *
 * Its own key, not the station's, and its own box: the one on the page is saved
 * on the device for the shift, and this one must never be. Signing in is what
 * opens the settings — the main page sends a signed-in phone to its screen.
 */
export function SettingsDoor() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Settings"
        className="-mr-2.5 grid size-11 place-items-center rounded-full text-ink-muted transition-colors hover:bg-sunken hover:text-ink active:bg-sunken"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-[22px]"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 15a1.7 1.7 0 00.34 1.87l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.7 1.7 0 00-2.88 1.2V21a2 2 0 11-4 0v-.09a1.7 1.7 0 00-2.9-1.2l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.7 1.7 0 00-1.2-2.88H3a2 2 0 110-4h.09a1.7 1.7 0 001.2-2.9l-.06-.06a2 2 0 112.83-2.83l.06.06a1.7 1.7 0 002.88-1.2V3a2 2 0 114 0v.09a1.7 1.7 0 002.9 1.2l.06-.06a2 2 0 112.83 2.83l-.06.06a1.7 1.7 0 001.2 2.88H21a2 2 0 110 4h-.09a1.7 1.7 0 00-1.51 1z" />
        </svg>
      </button>
      {open ? <PasskeySheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PasskeySheet({ onClose }: { onClose: () => void }) {
  const auth = useAuth();
  const field = useRef<HTMLInputElement>(null);
  const [passkey, setPasskey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    field.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKeyDown);
    const unlock = lockScroll();
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlock();
    };
  }, []);

  async function unlock() {
    if (busy) return;
    if (!passkey.trim()) {
      setError("Enter the passkey.");
      field.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(passkey.trim(), "settings");
      // Signed in: the main page moves on to the settings by itself.
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open the settings.");
      setPasskey("");
      setBusy(false);
      field.current?.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-40 grid items-start justify-items-center overflow-y-auto px-5 pt-[max(18dvh,5rem)]">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 bg-ink/45"
      />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onSubmit={(event) => {
          event.preventDefault();
          void unlock();
        }}
        className="animate-pop relative w-full max-w-sm rounded-2xl border border-line bg-surface p-5"
      >
        <h2 id="settings-title" className="text-[20px] font-bold tracking-tight">
          Settings
        </h2>
        <label
          htmlFor="settings-passkey"
          className="mt-1 block text-[14px] text-ink-muted"
        >
          Enter the settings passkey. It is not the station key.
        </label>
        <input
          id="settings-passkey"
          ref={field}
          type="password"
          // The passkey is digits: the number pad on a phone, still hidden as typed.
          inputMode="numeric"
          value={passkey}
          onChange={(event) => {
            setPasskey(event.target.value);
            setError(null);
          }}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          disabled={busy}
          className="mt-4 h-12 w-full rounded-lg border border-line-strong bg-surface px-3.5 font-mono text-[16px] tracking-wider text-ink outline-none transition-colors focus:border-brand disabled:opacity-60"
        />
        {error ? (
          <div className="mt-3">
            <ErrorNote>{error}</ErrorNote>
          </div>
        ) : null}
        <div className="mt-4 flex gap-2">
          <Button type="submit" variant="primary" size="lg" loading={busy} className="flex-1">
            Open settings
          </Button>
          <Button type="button" variant="ghost" size="lg" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  );
}
