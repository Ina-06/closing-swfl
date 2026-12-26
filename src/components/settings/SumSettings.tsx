"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote, Label, TextInput } from "@/components/ui/Field";
import { useAuth } from "@/lib/auth/AuthProvider";
import { saveSum, useSum } from "@/lib/db/sum";
import { MAX_SECTIONS, newSectionId, readSum, type SumSection } from "@/lib/sum";

/** A section while it is being typed: its points as one box, one to a line. */
type Draft = Omit<SumSection, "lines"> & { points: string };

const toDraft = ({ lines, ...section }: SumSection): Draft => ({
  ...section,
  points: lines.join("\n"),
});

/** Tall enough on a phone for every point, long ones wrapped, and the next. */
const rowsFor = (points: string) =>
  points.split("\n").reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / 32)), 1);

/**
 * What the opener reads out at the stand up meeting, section by section.
 *
 * Changes sit in a draft until Save, like the closing form: the opener's phone
 * follows the saved one live.
 */
export function SumSettings() {
  const auth = useAuth();
  const { sections, loading, error: readError } = useSum();
  const [draft, setDraft] = useState<Draft[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const dirty =
    draft !== null && JSON.stringify(draft) !== JSON.stringify(sections.map(toDraft));

  // Closing the tab with changes not saved asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(id: string, patch: Partial<Draft>) {
    setDraft((was) => was && was.map((each) => (each.id === id ? { ...each, ...patch } : each)));
  }

  function shift(index: number, by: -1 | 1) {
    setDraft((was) => {
      if (!was) return was;
      const next = [...was];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
  }

  async function save() {
    if (!draft || auth.status !== "signedIn") return;
    if (draft.some((each) => !each.title.trim())) {
      setError("One section has no name. Type one, or remove the section.");
      return;
    }
    if (!navigator.onLine) {
      setError("No connection. Your changes are still here — save again when it is back.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const next = readSum(
        draft.map(({ points, ...section }) => ({ ...section, lines: points.split("\n") })),
      );
      await saveSum(next ?? [], auth.uid);
      setDraft(null);
      setDone(true);
    } catch {
      setError(
        "That did not save. If it keeps happening, the newest Firestore rules may not be published yet.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="sum-title">
      <div
        className={`flex min-h-11 items-center justify-between gap-3 ${
          draft ? "sticky top-below-header z-10 -mx-4 bg-canvas/95 px-4 py-2 backdrop-blur-md" : ""
        }`}
      >
        <h2 id="sum-title" className="text-[19px] font-bold tracking-tight">
          Stand Up Meeting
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
              setDraft(sections.map(toDraft));
            }}
          >
            Edit SUM
          </Button>
        )}
      </div>

      <p className="mt-1 text-[14px] leading-relaxed text-ink-muted" aria-live="polite">
        {draft
          ? "One point to a line. A line ending in : is a small heading."
          : done
            ? "Saved. It is on the opener’s phone now."
            : "What the opener reads out before launch, in this order."}
      </p>

      {readError ? (
        <div className="mt-3">
          <ErrorNote>
            Could not read the saved SUM: {readError}. If this says permission denied, the newest
            Firestore rules may not be published yet.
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
            {draft.map((section, index) => (
              <li key={section.id} className="rounded-2xl border border-line bg-surface p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor={`${section.id}-title`}>Name</Label>
                    <TextInput
                      id={`${section.id}-title`}
                      value={section.title}
                      maxLength={40}
                      placeholder="SUM7"
                      onChange={(event) => change(section.id, { title: event.target.value })}
                      className="mt-1.5 min-h-11"
                    />
                  </div>
                  <div>
                    <Label htmlFor={`${section.id}-topic`}>Topic</Label>
                    <TextInput
                      id={`${section.id}-topic`}
                      value={section.topic}
                      maxLength={40}
                      placeholder="Safety"
                      onChange={(event) => change(section.id, { topic: event.target.value })}
                      className="mt-1.5 min-h-11"
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <Label htmlFor={`${section.id}-points`}>Points</Label>
                  <textarea
                    id={`${section.id}-points`}
                    value={section.points}
                    rows={rowsFor(section.points)}
                    onChange={(event) => change(section.id, { points: event.target.value })}
                    className="mt-1.5 block w-full resize-y rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button disabled={index === 0} onClick={() => shift(index, -1)}>
                    Move up
                  </Button>
                  <Button disabled={index === draft.length - 1} onClick={() => shift(index, 1)}>
                    Move down
                  </Button>
                  <Button
                    variant="ghost"
                    className="ml-auto text-overdue hover:text-overdue"
                    onClick={() => setDraft(draft.filter((each) => each.id !== section.id))}
                    aria-label={`Remove ${section.title || "this section"}`}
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
            disabled={draft.length >= MAX_SECTIONS}
            onClick={() =>
              setDraft([...draft, { id: newSectionId(), title: "", topic: "", points: "" }])
            }
          >
            Add a section
          </Button>
        </>
      ) : loading ? (
        <div className="mt-4 h-[320px] animate-pulse rounded-2xl bg-sunken" aria-busy="true" />
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-surface">
          {sections.map((section) => (
            <li key={section.id} className="px-4 py-3">
              <h3 className="text-[15px] font-bold text-ink">
                {section.title}
                {section.topic ? (
                  <span className="ml-1.5 font-normal text-ink-muted">({section.topic})</span>
                ) : null}
              </h3>
              <p className="mt-1 line-clamp-2 text-[14px] leading-snug text-ink-muted">
                {section.lines.join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
