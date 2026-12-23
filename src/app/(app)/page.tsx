"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/AuthProvider";
import { homeFor, setOpenerDoor } from "@/lib/door";
import { forgetKey, readSavedKey, saveKey, SAVED_KEY_HOURS } from "@/lib/savedKey";
import { SettingsDoor } from "@/components/SettingsDoor";
import { StationDate } from "@/components/StationDate";
import { Wordmark } from "@/components/Wordmark";
import type { Role } from "@/lib/constants";

const LAST_ROLE_KEY = "closing:lastRole";

/** How each permanent role names itself on this screen. */
const ROLE_LABEL: Record<string, string> = {
  dispatcher: "Dispatcher",
  closer: "Closer",
  opener: "Opener",
  hr: "HR",
  repairs: "Fleet",
  mt: "MT",
};

/**
 * The role this device signed in with last time, read straight from
 * localStorage. useSyncExternalStore rather than an effect so the server
 * render sees `null` and hydration stays honest — there is no correct value
 * to render before we are in the browser.
 */
/**
 * Every door on this screen. The opener is not a role — it signs in as the
 * closer and lands on the opener's list; see lib/door.
 */
type Door = Role | "opener";

function useLastRole(): Door | null {
  const stored = useSyncExternalStore(
    () => () => {},
    () => window.localStorage.getItem(LAST_ROLE_KEY),
    () => null,
  );
  return stored === "dispatcher" ||
    stored === "closer" ||
    stored === "opener" ||
    stored === "hr" ||
    stored === "repairs" ||
    stored === "mt"
    ? stored
    : null;
}

/**
 * One key, four doors.
 *
 * The key is never checked here — it is posted to /api/login, which compares
 * it server-side and hands back a Firebase custom token carrying the role.
 * Nothing in this file knows what the real key is.
 *
 * The role is what decides everything afterwards, not the key: HR types the
 * same station key the dispatcher does and gets a token that firestore.rules
 * will let write one map on one document. Which door you came through is the
 * whole of your permission.
 */
export default function LoginPage() {
  const auth = useAuth();
  const router = useRouter();

  /** What was typed this visit; null until then, which shows the kept key. */
  const [typed, setKey] = useState<string | null>(null);
  const savedKey = useSyncExternalStore(
    () => () => {},
    () => readSavedKey(),
    () => null,
  );
  const key = typed ?? savedKey ?? "";
  /** The key is the one kept from earlier in the shift — see lib/savedKey. */
  const remembered = typed === null && savedKey !== null;
  /** The station key and a dispatcher's code are different things, so different fields. */
  const [mode, setMode] = useState<"station" | "onetime">("station");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<Door | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lastRole = useLastRole();
  const fieldRef = useRef<HTMLInputElement>(null);

  // Already signed in — hand them straight to their screen. A code issued for
  // both opening and closing has two, so it stays here and is asked which.
  const home = auth.status === "signedIn" ? homeFor(auth.role, auth.codeAccess) : null;
  const choosing = home === "/";
  useEffect(() => {
    if (home && home !== "/") router.replace(home);
  }, [home, router]);

  async function submit(door: Door) {
    if (pending) return;
    const role: Role = door === "opener" ? "closer" : door;

    const secret = role === "onetime" ? code.trim() : key.trim();
    if (!secret) {
      setError(role === "onetime" ? "Enter the code." : "Enter the access key.");
      if (role !== "onetime") fieldRef.current?.focus();
      return;
    }

    setPending(door);
    setError(null);
    try {
      // Before signing in, not after: the moment the token lands, the effect
      // above sends this phone to its home screen, and it has to already know
      // which of the closer's two screens that is.
      if (role === "closer") setOpenerDoor(door === "opener");
      await auth.signIn(secret, role);
      // A borrowed session is not this device's habit, so it is not
      // remembered — the next person to open this page gets the normal screen.
      if (role !== "onetime") {
        window.localStorage.setItem(LAST_ROLE_KEY, door);
        saveKey(secret);
        router.replace(homeFor(role));
      }
      // A code's screen is in its token, so the effect above takes it there.
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
      setPending(null);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-line bg-surface pt-safe">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between px-5">
          <Wordmark />
          <div className="flex items-center gap-1.5">
            <StationDate className="tnum font-mono text-[11px] text-ink-muted" />
            {/* Not while a code is being asked which screen it wants: that
                phone is signed in, and it is not the one the gear is for. */}
            {choosing || auth.status === "unconfigured" ? null : <SettingsDoor />}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 py-10 pb-safe">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight">
          {choosing
            ? "Opening or closing?"
            : mode === "onetime"
              ? "Enter your code"
              : <>Tonight&rsquo;s closing sheet</>}
        </h1>
        {choosing ? null : (
          <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
            {mode === "onetime"
              ? "The six digits from dispatch."
              : "Enter the station key, then pick the screen you need. The MT team enters its own code and picks MT."}
          </p>
        )}

        {auth.codeEnded && !choosing ? (
          <p
            role="alert"
            className="mt-4 rounded-md border border-warn-line bg-warn-soft px-3 py-2 text-[13px] font-medium text-warn"
          >
            Your code has ended. Ask dispatch for a new one.
          </p>
        ) : null}

        {choosing ? (
          <OpenOrClose
            onPick={(href) => router.push(href)}
            onSignOut={() => {
              setMode("station");
              setCode("");
              setPending(null);
              void auth.signOut();
            }}
          />
        ) : auth.status === "unconfigured" ? (
          <SetupNotice />
        ) : mode === "onetime" ? (
          <OneTimeForm
            code={code}
            onCode={(next) => {
              setCode(next);
              setError(null);
            }}
            error={error}
            pending={pending === "onetime"}
            onSubmit={() => void submit("onetime")}
            onBack={() => {
              setMode("station");
              setCode("");
              setError(null);
            }}
          />
        ) : (
          <form
            className="mt-7"
            onSubmit={(event) => {
              event.preventDefault();
              // Enter reuses the role this device signed in with last time —
              // the closer's phone only ever has the closer on it, and he types one-handed.
              if (lastRole) void submit(lastRole);
              else setError("Pick which screen you need.");
            }}
          >
            <label
              htmlFor="access-key"
              className="block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
            >
              Access key
            </label>
            <input
              id="access-key"
              ref={fieldRef}
              type="password"
              value={key}
              onChange={(event) => {
                setKey(event.target.value);
                setError(null);
              }}
              autoComplete="current-password"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              disabled={pending !== null}
              /* 16px minimum: anything smaller makes iOS Safari zoom the page on focus. */
              className="mt-2 h-12 w-full rounded-lg border border-line-strong bg-surface px-3.5 font-mono text-[16px] tracking-wider text-ink outline-none transition-colors placeholder:tracking-normal placeholder:text-ink-faint focus:border-brand disabled:opacity-60"
              placeholder="••••••••"
            />

            {error ? (
              <p
                role="alert"
                className="mt-2.5 rounded-md border border-overdue-line bg-overdue-soft px-3 py-2 text-[13px] font-medium text-overdue"
              >
                {error}
              </p>
            ) : null}

            {/* Right under the key, because it is the other way to answer the
                same question: somebody with a code has no key to type. */}
            <button
              type="button"
              onClick={() => {
                setMode("onetime");
                setError(null);
              }}
              className="group -mb-2 flex min-h-11 items-center gap-1.5 rounded-md text-[13px] text-ink-muted"
            >
              Have a code from dispatch?
              <span className="font-semibold text-brand underline-offset-4 group-hover:underline">
                Use a code
              </span>
            </button>

            {error ? null : remembered ? (
              <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-ink-faint">
                <span>Key saved on this device for {SAVED_KEY_HOURS} h.</span>
                <span>Pick a screen{lastRole ? `, or Enter for ${ROLE_LABEL[lastRole]}` : ""}.</span>
                <button
                  type="button"
                  onClick={() => {
                    forgetKey();
                    setKey("");
                    fieldRef.current?.focus();
                  }}
                  className="-my-2 min-h-10 rounded-md px-1 font-semibold text-ink-muted underline underline-offset-2 hover:text-ink"
                >
                  Forget
                </button>
              </p>
            ) : lastRole ? (
              <p className="mt-2.5 text-[12px] text-ink-faint">
                Enter signs in as {ROLE_LABEL[lastRole]}.
              </p>
            ) : null}

            <div className="mt-5 grid gap-3">
              <RoleButton
                accent="brand"
                label="Opener"
                hint="Morning launch list"
                device="Phone · Laptop"
                pending={pending === "opener"}
                disabled={pending !== null}
                onClick={() => submit("opener")}
                icon={
                  <>
                    <path d="M4 6h11M4 12h11M4 18h7" />
                    <path d="M16 16.5l2 2 3.5-4" />
                  </>
                }
              />
              <RoleButton
                accent="arrived"
                label="Closer"
                hint="Arrivals, vans, End Day"
                device="Phone"
                pending={pending === "closer"}
                disabled={pending !== null}
                onClick={() => submit("closer")}
                icon={
                  <>
                    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
                    <path d="M10.5 18.5h3" />
                  </>
                }
              />
              <RoleButton
                accent="brand"
                label="Dispatcher"
                hint="Roster, ETAs, returns"
                device="Laptop"
                pending={pending === "dispatcher"}
                disabled={pending !== null}
                onClick={() => submit("dispatcher")}
                icon={
                  <>
                    <rect x="3" y="5" width="18" height="12" rx="1.5" />
                    <path d="M2 20h20" />
                  </>
                }
              />
              <RoleButton
                accent="caution"
                label="Fleet"
                hint="Repairs, van status, spares"
                device="Either"
                pending={pending === "repairs"}
                disabled={pending !== null}
                onClick={() => submit("repairs")}
                icon={
                  <>
                    <path d="M14.5 5.5a4 4 0 015.2 5.2l-8 8a4 4 0 01-5.2-5.2z" />
                    <path d="M5.5 15.5l3 3" />
                  </>
                }
              />
              <RoleButton
                accent="bud"
                label="HR"
                hint="Time edits on tonight's roster"
                device="Laptop"
                pending={pending === "hr"}
                disabled={pending !== null}
                onClick={() => submit("hr")}
                icon={
                  <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3.5 2" />
                  </>
                }
              />
              <RoleButton
                accent="caution"
                label="MT"
                hint="Count the inventory"
                device="Phone"
                pending={pending === "mt"}
                disabled={pending !== null}
                onClick={() => submit("mt")}
                icon={
                  <>
                    <path d="M4 8l8-4 8 4v8l-8 4-8-4z" />
                    <path d="M4 8l8 4 8-4M12 12v8" />
                  </>
                }
              />
            </div>
          </form>
        )}
      </main>
    </div>
  );
}

/**
 * A code issued for both: which one is it right now?
 *
 * Asked every time this screen opens rather than remembered, because the same
 * phone opens in the morning and closes that night on the one code.
 */
function OpenOrClose({
  onPick,
  onSignOut,
}: {
  onPick: (href: "/opener" | "/closer") => void;
  onSignOut: () => void;
}) {
  return (
    <div className="mt-6">
      <div className="grid gap-3">
        <RoleButton
          accent="brand"
          label="Opening"
          hint="Morning: launch the drivers"
          pending={false}
          disabled={false}
          onClick={() => onPick("/opener")}
          icon={
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
            </>
          }
        />
        <RoleButton
          accent="arrived"
          label="Closing"
          hint="Night: check the vans back in"
          pending={false}
          disabled={false}
          onClick={() => onPick("/closer")}
          icon={<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />}
        />
      </div>

      <button
        type="button"
        onClick={onSignOut}
        className="mt-4 min-h-11 w-full text-[13px] font-semibold text-ink-muted"
      >
        Sign out
      </button>
    </div>
  );
}

/**
 * Six digits, read out over the phone.
 *
 * Its own screen rather than reusing the key field: they are different secrets
 * with different lifetimes, and a numeric keypad on a stand-in's phone matters
 * more here than saving a component.
 */
function OneTimeForm({
  code,
  onCode,
  error,
  pending,
  onSubmit,
  onBack,
}: {
  code: string;
  onCode: (next: string) => void;
  error: string | null;
  pending: boolean;
  onSubmit: () => void;
  onBack: () => void;
}) {
  return (
    <form
      className="mt-7"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label
        htmlFor="one-time-code"
        className="block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
      >
        Code
      </label>
      <input
        id="one-time-code"
        value={code}
        // Digits only, whatever gets pasted or typed in.
        onChange={(event) => onCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        enterKeyHint="go"
        autoFocus
        disabled={pending}
        placeholder="000000"
        className="tnum mt-2 h-16 w-full rounded-lg border border-line-strong bg-surface text-center font-mono text-[30px] font-bold tracking-[0.35em] text-ink outline-none transition-colors placeholder:font-normal placeholder:text-line-strong focus:border-brand disabled:opacity-60"
      />

      {error ? (
        <p
          role="alert"
          className="mt-2.5 rounded-md border border-overdue-line bg-overdue-soft px-3 py-2 text-[13px] font-medium text-overdue"
        >
          {error}
        </p>
      ) : (
        <p className="mt-2.5 text-[12px] leading-relaxed text-ink-faint">
          Works for 24 hours, unless dispatch cancels it sooner.
        </p>
      )}

      <button
        type="submit"
        disabled={pending || code.length < 6}
        className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-lg bg-arrived text-[16px] font-semibold text-ink-inverse transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55"
      >
        {pending ? (
          <span className="size-4 animate-spin rounded-full border-2 border-current/30 border-t-current" />
        ) : null}
        Continue
      </button>

      <button
        type="button"
        onClick={onBack}
        className="mt-3 min-h-10 w-full text-[13px] font-semibold text-ink-muted"
      >
        Back to the station key
      </button>
    </form>
  );
}

function RoleButton({
  label,
  hint,
  device,
  accent,
  icon,
  pending,
  disabled,
  onClick,
}: {
  label: string;
  hint: string;
  device?: string;
  accent: "brand" | "arrived" | "bud" | "caution";
  icon: React.ReactNode;
  pending: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const TONES = {
    brand: "text-brand before:bg-brand hover:border-brand-line hover:bg-brand-soft/50",
    arrived:
      "text-arrived before:bg-arrived hover:border-arrived-line hover:bg-arrived-soft/50",
    bud: "text-bud before:bg-bud hover:border-bud-line hover:bg-bud-soft/50",
    caution:
      "text-caution before:bg-caution hover:border-caution-line hover:bg-caution-soft/50",
  } as const;
  const tone = TONES[accent];

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      /* min-h-14: thumb-sized, because the closer taps this in a dark parking lot. */
      className={`group relative flex min-h-14 items-center gap-3.5 overflow-hidden rounded-xl border border-line bg-surface px-4 py-3 text-left transition-colors before:absolute before:inset-y-0 before:left-0 before:w-1 disabled:opacity-60 ${tone}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-5 shrink-0"
        aria-hidden="true"
      >
        {icon}
      </svg>

      <span className="flex-1">
        <span className="block text-[15px] font-bold tracking-tight text-ink">
          {label}
        </span>
        <span className="mt-0.5 block text-[12px] text-ink-muted">{hint}</span>
      </span>

      {pending ? (
        <span className="size-4 shrink-0 animate-spin rounded-full border-2 border-line border-t-current" />
      ) : device ? (
        <span className="rounded-full bg-sunken px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
          {device}
        </span>
      ) : null}
    </button>
  );
}

/** Only the person deploying ever sees this. */
function SetupNotice() {
  return (
    <div className="mt-7 rounded-xl border border-warn-line bg-warn-soft p-5">
      <h2 className="text-[15px] font-bold text-warn">Firebase is not connected</h2>
      <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
        This deployment is missing its Firebase configuration. Add the{" "}
        <code className="font-mono text-[12px]">NEXT_PUBLIC_FIREBASE_*</code>{" "}
        variables, plus{" "}
        <code className="font-mono text-[12px]">FIREBASE_SERVICE_ACCOUNT_KEY</code>{" "}
        and <code className="font-mono text-[12px]">APP_ACCESS_KEY</code>, then
        redeploy.
      </p>
    </div>
  );
}
