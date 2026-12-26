"use client";

import { useEffect, useState } from "react";
import { BoxCanvas, flatten, isAnchor, unflatten } from "@/components/settings/BoxCanvas";
import { BoxInspector } from "@/components/settings/BoxInspector";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { useAuth } from "@/lib/auth/AuthProvider";
import { saveClosingForm, useClosingForm } from "@/lib/db/closingForm";
import {
  formProblem,
  MAX_BOXES,
  newBoxId,
  withKnownBoxes,
  type FormBox,
} from "@/lib/formBoxes";

/**
 * The closing form, as the closer sees it. Everything on it can be changed but
 * Van issues, which stays put with boxes above and below it.
 *
 * The same grid at the same size as the form, so what is arranged here is what
 * he gets. Changes sit in a draft until Save: the closer's phone follows the
 * saved list live, and must never show a layout somebody is halfway through.
 */
export function ClosingFormSettings() {
  const auth = useAuth();
  const { form, loading, error: readError } = useClosingForm();
  const saved = flatten(form);
  /** The layout being worked on. Null when nobody is editing. */
  const [draft, setDraft] = useState<FormBox[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const editing = draft !== null;
  const boxes = draft ?? saved;
  const selected = draft?.find((box) => box.id === selectedId) ?? null;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);

  // Closing the tab with changes not saved asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function stop() {
    setDraft(null);
    setSelectedId(null);
    setError(null);
  }

  function change(next: FormBox[]) {
    setDraft(next);
    setError(null);
  }

  function changeBox(id: string, patch: Partial<FormBox>) {
    if (draft) change(draft.map((box) => (box.id === id ? { ...box, ...patch } : box)));
  }

  function add(side: "above" | "below") {
    if (!draft || draft.length - 1 >= MAX_BOXES) return;
    const box: FormBox = { id: newBoxId(), label: "", width: 1, tall: false, track: false };
    const at = side === "above" ? draft.findIndex(isAnchor) : draft.length;
    change([...draft.slice(0, at), box, ...draft.slice(at)]);
    setSelectedId(box.id);
  }

  function remove(id: string) {
    if (!draft) return;
    change(draft.filter((box) => box.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  function shift(id: string, by: -1 | 1) {
    if (!draft) return;
    const from = draft.findIndex((box) => box.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= draft.length) return;
    const next = [...draft];
    [next[from], next[to]] = [next[to], next[from]];
    change(next);
  }

  /** To the other side of Van issues, next to it. */
  function cross(id: string) {
    if (!draft) return;
    const box = draft.find((candidate) => candidate.id === id);
    if (!box) return;
    const wasAbove = draft.indexOf(box) < draft.findIndex(isAnchor);
    const rest = draft.filter((candidate) => candidate.id !== id);
    const bar = rest.findIndex(isAnchor);
    rest.splice(wasAbove ? bar + 1 : bar, 0, box);
    change(rest);
  }

  async function save() {
    if (!draft || auth.status !== "signedIn") return;
    const next = unflatten(draft);
    const problem = formProblem(next);
    if (problem) {
      setError(problem);
      setSelectedId(draft.find((box) => !box.label.trim())?.id ?? selectedId);
      return;
    }
    if (!navigator.onLine) {
      setError("No connection. Your changes are still here — save again when it is back.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveClosingForm(withKnownBoxes(next, form), auth.uid);
      stop();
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
    <section aria-labelledby="closing-form-title">
      {/* Save stays in reach however far down the form he is. */}
      <div
        className={`flex min-h-11 items-center justify-between gap-3 ${
          editing ? "sticky top-below-header z-10 -mx-4 bg-canvas/95 px-4 py-2 backdrop-blur-md" : ""
        }`}
      >
        <h2 id="closing-form-title" className="text-[19px] font-bold tracking-tight">
          Closing form
        </h2>
        {editing ? (
          <div className="flex gap-1.5">
            <Button variant="ghost" className="min-h-11" onClick={stop} disabled={saving}>
              Cancel
            </Button>
            <Button
              variant="primary"
              className="min-h-11"
              onClick={() => void save()}
              loading={saving}
              disabled={!dirty}
            >
              Save
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={loading || readError !== null}
            onClick={() => {
              setDone(false);
              setDraft(saved);
            }}
          >
            Edit boxes
          </Button>
        )}
      </div>

      <p className="mt-1 text-[14px] leading-relaxed text-ink-muted" aria-live="polite">
        {editing
          ? "Hold a box and drag it to move, pull its corner to resize, or tap to rename it."
          : done
            ? "Saved. It is on the closer’s phone now."
            : "This is how the closer sees it. Every box is yours to change. Van issues stays where it is."}
      </p>

      {readError ? (
        <div className="mt-3">
          <ErrorNote>
            Could not read the saved boxes: {readError}. If this says permission
            denied, the newest Firestore rules may not be published yet.
          </ErrorNote>
        </div>
      ) : null}
      {error ? (
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      ) : null}

      <div className="mt-4 rounded-2xl border border-line bg-surface p-3">
        <div className="mb-4 rounded-xl border border-brand-line bg-brand-soft px-4 py-3">
          <p className="text-[14px] font-semibold leading-snug text-ink">
            Keep important boxes above Van issues. Only those show on the closing PDF.
          </p>
        </div>
        <p className="tnum mb-2 text-right font-mono text-[12px] text-ink-muted">
          {boxes.length - 1} of {MAX_BOXES} boxes
        </p>
        {loading ? (
          <div className="h-[400px] animate-pulse rounded-xl bg-sunken" aria-busy="true" />
        ) : (
          <BoxCanvas
            boxes={boxes}
            editing={editing}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onChange={change}
            onRemove={remove}
            onAdd={add}
          />
        )}
      </div>

      {selected && draft ? (
        <BoxInspector
          key={selected.id}
          box={selected}
          first={draft[0].id === selected.id}
          last={draft[draft.length - 1].id === selected.id}
          onChange={(patch) => changeBox(selected.id, patch)}
          above={draft.indexOf(selected) < draft.findIndex(isAnchor)}
          onCross={() => cross(selected.id)}
          onShift={(by) => shift(selected.id, by)}
          onRemove={() => remove(selected.id)}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </section>
  );
}
