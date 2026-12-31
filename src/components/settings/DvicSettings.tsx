"use client";

import { useEffect, useState } from "react";
import { DvicHistory } from "@/components/settings/DvicHistory";
import { Button } from "@/components/ui/Button";
import { ErrorNote, Label, SoftWarning, TextInput } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/Segmented";
import { useAuth } from "@/lib/auth/AuthProvider";
import { saveAlertPeople, saveDvic, useAiTrouble, useAlertPeople, useDvicOn } from "@/lib/db/dvic";
import { DVIC_MODELS, centsPerVan } from "@/lib/dvicModels";
import { MAX_ALERT_PEOPLE, isEmail, type AlertPerson } from "@/lib/dvic";

/** Monday first, the way a shift list is written. 0 is Sunday. */
const DAYS = [
  { day: 1, short: "Mon", name: "Monday" },
  { day: 2, short: "Tue", name: "Tuesday" },
  { day: 3, short: "Wed", name: "Wednesday" },
  { day: 4, short: "Thu", name: "Thursday" },
  { day: 5, short: "Fri", name: "Friday" },
  { day: 6, short: "Sat", name: "Saturday" },
  { day: 0, short: "Sun", name: "Sunday" },
] as const;

const FAILED =
  "That did not save. If it keeps happening, the newest Firestore rules may not be published yet.";

/** Why photos are not being compared, for whoever can do something about it. */
const TROUBLE: Record<string, string> = {
  noKey: "The Gemini key is missing. Add GEMINI_API_KEY in Vercel, then deploy again.",
  noCredits: "Gemini has run out of credits. Add some in Google AI Studio, under Billing.",
  refused: "Gemini refused the last photos. Check the key and the billing in Google AI Studio.",
  noModel: "Google no longer offers this model. Pick another one.",
  limit: "Tonight's limit on photo checks was reached. It starts again tomorrow night.",
};

const daysOf = (days: readonly number[]) =>
  days.length === 7
    ? "Every day"
    : DAYS.filter(({ day }) => days.includes(day)).map(({ short }) => short).join(", ") || "No days";

/** The Post DVIC check: on or off, and who hears about it when the laptop stops. */
export function DvicSettings() {
  const auth = useAuth();
  const { on, aiOn, model, loading: onLoading, error: onError } = useDvicOn();
  const { people, loading, error: readError } = useAlertPeople();
  const trouble = useAiTrouble();
  const [draft, setDraft] = useState<AlertPerson[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(people);

  // Closing the tab with changes not saved asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(index: number, patch: Partial<AlertPerson>) {
    setError(null);
    setDraft((was) => was && was.map((one, at) => (at === index ? { ...one, ...patch } : one)));
  }

  async function write(action: (uid: string) => Promise<void>) {
    if (auth.status !== "signedIn") return false;
    if (!navigator.onLine) {
      setError("No connection. Try again when it is back.");
      return false;
    }
    setError(null);
    try {
      await action(auth.uid);
      return true;
    } catch {
      setError(FAILED);
      return false;
    }
  }

  async function save() {
    if (!draft) return;
    const cleaned = draft.map((one) => ({ ...one, email: one.email.trim() }));
    const wrong = cleaned.find((one) => !isEmail(one.email));
    if (wrong) {
      setError(wrong.email ? `“${wrong.email}” is not an email address.` : "One person has no email. Type one, or remove them.");
      return;
    }
    const idle = cleaned.find((one) => one.days.length === 0);
    if (idle) {
      setError(`Pick at least one day for ${idle.email}.`);
      return;
    }
    setSaving(true);
    if (await write((uid) => saveAlertPeople(cleaned, uid))) {
      setDraft(null);
      setDone(true);
    }
    setSaving(false);
  }

  const showing = draft ?? people;
  const uncovered = DAYS.filter(({ day }) => !showing.some((one) => one.days.includes(day)));

  return (
    <div className="space-y-6">
      <DvicHistory />
      <section aria-labelledby="dvic-title" className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 id="dvic-title" className="text-[19px] font-bold tracking-tight">
            Post DVIC check
          </h2>
          {onLoading ? (
            <div className="h-11 w-28 animate-pulse rounded-xl bg-sunken" aria-busy="true" />
          ) : (
            <Segmented
              ariaLabel="Post DVIC check"
              tone="brand"
              value={on ? "on" : "off"}
              onChange={(next) => void write((uid) => saveDvic({ enabled: next === "on" }, uid))}
              options={[
                { key: "off", label: "Off" },
                { key: "on", label: "On" },
              ]}
            />
          )}
        </div>
        <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
          When the closer saves a van, the closing form says whether its Post DVIC is done. It
          needs a dispatch laptop connected, which is done in Dispatch under Codes.
        </p>
      </section>

      {on ? (
        <section aria-labelledby="damage-title" className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="damage-title" className="text-[19px] font-bold tracking-tight">
              Damage check
            </h2>
            <Segmented
              ariaLabel="Damage check"
              tone="brand"
              value={aiOn ? "on" : "off"}
              onChange={(next) => void write((uid) => saveDvic({ aiEnabled: next === "on" }, uid))}
              options={[
                { key: "off", label: "Off" },
                { key: "on", label: "On" },
              ]}
            />
          </div>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-muted">
            Google Gemini compares the pre and post photos and points out possible new damage. With no pre-trip photos, it points out any damage it sees. The
            closer decides what is real. The photos are sent to Google, and each van costs money. They are deleted here after
            the night is over; Cortex keeps them.
          </p>
          {aiOn && TROUBLE[trouble] ? (
            <div className="mt-3">
              <SoftWarning>{TROUBLE[trouble]}</SoftWarning>
            </div>
          ) : null}
          {aiOn ? (
            <div role="radiogroup" aria-label="Which model" className="mt-4 divide-y divide-line border-t border-line">
              {DVIC_MODELS.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  role="radio"
                  aria-checked={one.id === model}
                  onClick={() => void write((uid) => saveDvic({ model: one.id }, uid))}
                  className="flex min-h-14 w-full items-center gap-3 py-3 text-left"
                >
                  <span
                    aria-hidden="true"
                    className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${
                      one.id === model ? "border-brand" : "border-line-strong"
                    }`}
                  >
                    {one.id === model ? <span className="size-3 rounded-full bg-brand" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-ink">{one.label}</span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{one.note}</span>
                  </span>
                  <span className="tnum shrink-0 text-[13px] font-semibold text-ink-muted">
                    About {centsPerVan(one)} a van
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="dvic-alerts">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 id="dvic-alerts" className="text-[19px] font-bold tracking-tight">
            Who to email
          </h2>
          {draft ? (
            <div className="flex gap-1.5">
              <Button
                variant="ghost"
                className="min-h-11"
                disabled={saving}
                onClick={() => {
                  setDraft(null);
                  setError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                className="min-h-11"
                loading={saving}
                disabled={!dirty}
                onClick={() => void save()}
              >
                Save
              </Button>
            </div>
          ) : (
            <Button
              className="min-h-11"
              disabled={loading || readError !== null}
              onClick={() => {
                setDone(false);
                setDraft(people.length > 0 ? people : [{ email: "", days: [] }]);
              }}
            >
              Edit
            </Button>
          )}
        </div>
        <p className="mt-1 text-[14px] leading-relaxed text-ink-muted" aria-live="polite">
          {done && !draft
            ? "Saved."
            : "The dispatcher on shift gets one email if the laptop is signed out of Cortex or stops answering."}
        </p>

        {onError || readError ? (
          <div className="mt-3">
            <ErrorNote>
              Could not read the DVIC settings: {onError ?? readError}. If this says permission
              denied, the newest Firestore rules may not be published yet.
            </ErrorNote>
          </div>
        ) : null}
        {error ? (
          <div className="mt-3">
            <ErrorNote>{error}</ErrorNote>
          </div>
        ) : null}

        {draft ? (
          <>
            <ul className="mt-4 space-y-3">
              {draft.map((person, index) => (
                <li key={index} className="rounded-2xl border border-line bg-surface p-4">
                  <Label htmlFor={`alert-${index}`}>Email</Label>
                  <TextInput
                    id={`alert-${index}`}
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    autoCapitalize="none"
                    maxLength={120}
                    value={person.email}
                    placeholder="name@company.com"
                    onChange={(event) => change(index, { email: event.target.value })}
                    className="mt-1.5 min-h-11 text-[16px]"
                  />
                  <div
                    role="group"
                    aria-label={`Days for ${person.email || "this person"}`}
                    className="mt-3 grid grid-cols-7 gap-1"
                  >
                    {DAYS.map(({ day, short, name }) => {
                      const picked = person.days.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={picked}
                          aria-label={name}
                          onClick={() =>
                            change(index, {
                              days: picked
                                ? person.days.filter((one) => one !== day)
                                : [...person.days, day].sort((a, b) => a - b),
                            })
                          }
                          className={`min-h-11 rounded-lg border text-[12px] font-semibold transition-colors ${
                            picked
                              ? "border-brand bg-brand text-ink-inverse"
                              : "border-line-strong bg-surface text-ink-muted hover:bg-sunken"
                          }`}
                        >
                          {short}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex justify-end">
                    <Button
                      variant="ghost"
                      className="text-overdue hover:text-overdue"
                      aria-label={`Remove ${person.email || "this person"}`}
                      onClick={() => setDraft(draft.filter((_, at) => at !== index))}
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <Button
              size="lg"
              className="mt-3 w-full"
              disabled={draft.length >= MAX_ALERT_PEOPLE}
              onClick={() => setDraft([...draft, { email: "", days: [] }])}
            >
              Add a dispatcher
            </Button>
          </>
        ) : loading ? (
          <div className="mt-4 h-24 animate-pulse rounded-2xl bg-sunken" aria-busy="true" />
        ) : people.length > 0 ? (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-surface">
            {people.map((person) => (
              <li key={person.email} className="px-4 py-3">
                <p className="break-words text-[15px] font-semibold text-ink">{person.email}</p>
                <p className="mt-0.5 text-[14px] text-ink-muted">{daysOf(person.days)}</p>
              </li>
            ))}
          </ul>
        ) : readError ? null : (
          <p className="mt-4 rounded-2xl border border-dashed border-line-strong px-5 py-6 text-center text-[14px] text-ink-muted">
            Nobody is emailed yet.
          </p>
        )}

        {showing.length > 0 && uncovered.length > 0 ? (
          <div className="mt-3">
            <SoftWarning>
              Nobody is emailed on {uncovered.map(({ name }) => name).join(", ")}.
            </SoftWarning>
          </div>
        ) : null}
      </section>
    </div>
  );
}
