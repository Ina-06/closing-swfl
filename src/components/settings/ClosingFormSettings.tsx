"use client";

import { useEffect, useState } from "react";
import { BoxCanvas } from "@/components/settings/BoxCanvas";
import { BoxInspector } from "@/components/settings/BoxInspector";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { useAuth } from "@/lib/auth/AuthProvider";
import { VAN_CHECKS } from "@/lib/constants";
import { saveFormBoxes, useFormBoxes } from "@/lib/db/closingForm";
import {
  boxesProblem,
  MAX_BOXES,
  newBoxId,
  type FormBox,
} from "@/lib/formBoxes";

/**
 * The closing form, as the closer sees it, with the part that can be changed.
 *
 * The same grid at the same size as the form, so what is arranged here is what
 * he gets. Changes sit in a draft until Save: the closer's phone follows the
 * saved list live, and must never show a layout somebody is halfway through.
 */
export function ClosingFormSettings() {
  const auth = useAuth();
  const { boxes: saved, loading, error: readError } = useFormBoxes();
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

  function add() {
    if (!draft || draft.length >= MAX_BOXES) return;
    const box: FormBox = { id: newBoxId(), label: "", width: 1, tall: false };
    change([...draft, box]);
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

  async function save() {
    if (!draft || auth.status !== "signedIn") return;
    const problem = boxesProblem(draft);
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
      await saveFormBoxes(draft, auth.uid);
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
      <div className="flex min-h-11 items-center justify-between gap-3">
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
          ? "Drag a box to move it, pull its corner to resize it, or tap it to rename it."
          : done
            ? "Saved. It is on the closer’s phone now."
            : "This is how the closer sees it. The boxes under Van issues are yours to change."}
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
        <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink-muted">
          <Lock />
          Permanent
        </p>
        <ul className="grid auto-rows-fr grid-cols-3 gap-2">
          {VAN_CHECKS.map((check) => (
            <li
              key={check.field}
              className="flex min-h-[58px] items-center justify-center rounded-xl border border-line bg-sunken px-1 text-center text-[13px] font-bold uppercase leading-[1.15] text-ink-muted"
            >
              {check.label}
            </li>
          ))}
        </ul>
        <div aria-hidden="true" className="mt-4 border-t border-dashed border-line-strong" />
        <p className="mt-3 flex min-h-14 items-center rounded-xl border border-line bg-sunken px-4 text-[15px] font-bold uppercase tracking-[0.06em] text-ink-muted">
          Van issues
        </p>
        <div aria-hidden="true" className="mt-4 border-t border-dashed border-line-strong" />

        <p className="mb-2 mt-3 flex items-baseline justify-between text-[13px] font-semibold text-ink-muted">
          <span>Your boxes</span>
          <span className="tnum font-mono text-[12px]">
            {boxes.length} of {MAX_BOXES}
          </span>
        </p>
        {loading ? (
          <div className="h-[74px] animate-pulse rounded-xl bg-sunken" aria-busy="true" />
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
          onShift={(by) => shift(selected.id, by)}
          onRemove={() => remove(selected.id)}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </section>
  );
}

function Lock() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-3.5"
      aria-hidden="true"
    >
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </svg>
  );
}
