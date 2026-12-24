"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Dropdown } from "@/components/ui/Dropdown";
import { ErrorNote } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/Segmented";
import { PO_MAX, WORKSHOP_MAX, whenFields, whenInstant, type WhenFields } from "@/lib/dealership";
import type { VisitDraft } from "@/lib/db/dealership";
import type { DealershipVisit, VanRecord } from "@/lib/types";

/** Picked in the dropdown for a workshop that is not in it. */
const OTHER = "\u0000other";

/** Sending a van to the dealership. */
export function SendSheet({
  van,
  workshops,
  onSend,
  onClose,
}: {
  van: VanRecord;
  workshops: readonly string[];
  onSend: (draft: VisitDraft) => void;
  onClose: () => void;
}) {
  const [workshop, setWorkshop] = useState("");
  const [out, setOut] = useState<WhenFields>(() => whenFields(new Date()));
  const [po, setPo] = useState("");
  const outAt = whenInstant(out);

  return (
    <BottomSheet
      title={`Send ${van.van} to the dealership`}
      hint="It keeps its status, and it can’t go out on the opening until it’s back."
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (outAt && workshop.trim()) onSend({ workshop, po, outAt });
        }}
      >
        <WorkshopField value={workshop} workshops={workshops} onChange={setWorkshop} />
        <WhenField id="visit-out" label="Out" value={out} onChange={setOut} />
        <PoField value={po} onChange={setPo} />
        <Actions label={`Send ${van.van}`} ready={outAt !== null && workshop.trim() !== ""} onClose={onClose} />
      </form>
    </BottomSheet>
  );
}

/** The van is back: when, and whether what was wrong with it is fixed. */
export function BackSheet({
  visit,
  issue,
  onBack,
  onClose,
}: {
  visit: DealershipVisit;
  /** What is wrong with the van now, or "" for nothing to ask about. */
  issue: string;
  onBack: (draft: { inAt: Date; po: string; resolved: boolean | null }) => void;
  onClose: () => void;
}) {
  const [back, setBack] = useState<WhenFields>(() => whenFields(new Date()));
  const [po, setPo] = useState(visit.po);
  const [resolved, setResolved] = useState<boolean | null>(null);
  const inAt = whenInstant(back);
  // To the minute: the inputs have no seconds, and out and in can share one.
  const early = inAt !== null && visit.outAt !== null && inAt.getTime() < Math.floor(visit.outAt.toMillis() / 60_000) * 60_000;

  return (
    <BottomSheet title={`${visit.van} is back`} hint={`From ${visit.workshop}.`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!inAt || early || (issue && resolved === null)) return;
          const out = visit.outAt?.toDate() ?? inAt;
          onBack({ inAt: inAt < out ? out : inAt, po, resolved: issue ? resolved : null });
        }}
      >
        <WhenField id="visit-in" label="In" value={back} onChange={setBack} />
        {early ? <Early /> : null}
        <PoField value={po} onChange={setPo} />
        {issue ? (
          <div className="mt-5 rounded-xl border border-caution-line bg-caution-soft p-3.5">
            <p id="visit-resolved" className="text-[15px] font-semibold text-ink">
              Is this issue resolved?
            </p>
            <p className="mt-1 break-words text-[15px] leading-snug text-ink">{issue}</p>
            <Segmented
              ariaLabelledBy="visit-resolved"
              fill
              className="mt-3 font-bold"
              value={resolved === null ? null : resolved ? "yes" : "no"}
              onChange={(answer) => setResolved(answer === "yes")}
              options={[
                { key: "yes", label: "Resolved", tone: "arrived" },
                { key: "no", label: "Not resolved", tone: "caution" },
              ]}
            />
            <p className="mt-2 min-h-[2.5em] text-[13px] leading-snug text-ink-muted" role="status">
              {resolved === null
                ? "Pick one to finish."
                : resolved
                  ? `${visit.van} goes back to Yes. The issue stays in the history here.`
                  : `${visit.van} stays Yes, issue, so it still can’t go out on the opening.`}
            </p>
          </div>
        ) : null}
        <Actions
          label="Tick it off"
          variant="arrived"
          ready={inAt !== null && !early && (!issue || resolved !== null)}
          onClose={onClose}
        />
      </form>
    </BottomSheet>
  );
}

/** A correction to a visit, or its PO number once there is one. */
export function EditVisitSheet({
  visit,
  workshops,
  onSave,
  onRemove,
  onClose,
}: {
  visit: DealershipVisit;
  workshops: readonly string[];
  onSave: (draft: VisitDraft & { inAt: Date | null }) => void;
  /** Absent once it is back: a finished visit is the record. */
  onRemove?: () => void;
  onClose: () => void;
}) {
  const [workshop, setWorkshop] = useState(visit.workshop);
  const [po, setPo] = useState(visit.po);
  const [out, setOut] = useState<WhenFields>(() => whenFields(visit.outAt?.toDate() ?? new Date()));
  const [back, setBack] = useState<WhenFields | null>(() =>
    visit.inAt ? whenFields(visit.inAt.toDate()) : null,
  );
  const [confirming, setConfirming] = useState(false);
  const outAt = whenInstant(out);
  const inAt = back ? whenInstant(back) : null;
  const early = outAt !== null && inAt !== null && inAt < outAt;
  const ready = workshop.trim() !== "" && outAt !== null && (back === null || inAt !== null) && !early;

  return (
    <BottomSheet title={`Edit ${visit.van}’s visit`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && outAt) onSave({ workshop, po, outAt, inAt });
        }}
      >
        <WorkshopField value={workshop} workshops={workshops} onChange={setWorkshop} />
        <WhenField id="visit-out" label="Out" value={out} onChange={setOut} />
        {back ? <WhenField id="visit-in" label="In" value={back} onChange={setBack} /> : null}
        {early ? <Early /> : null}
        <PoField value={po} onChange={setPo} />
        <Actions label="Save changes" ready={ready} onClose={onClose} />
      </form>
      {onRemove ? (
        <div className="mt-5 border-t border-line pt-4">
          {confirming ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] font-medium text-ink-muted">Remove this visit for good?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onRemove}
                  className="min-h-11 rounded-lg border border-overdue-line bg-overdue-soft px-3.5 text-[13px] font-bold text-overdue transition-colors active:brightness-[0.97]"
                >
                  Remove it
                </button>
                <Button variant="ghost" className="min-h-11" onClick={() => setConfirming(false)}>
                  Keep it
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="min-h-11 text-[13px] font-semibold text-ink-faint transition-colors hover:text-overdue"
            >
              Remove this visit
            </button>
          )}
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink-faint">
            Only if the wrong van was sent. If it came back, use Mark as back instead.
          </p>
        </div>
      ) : null}
    </BottomSheet>
  );
}

const LABEL = "block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint";
const BOX =
  "mt-1.5 min-h-12 w-full min-w-0 rounded-xl border border-line-strong bg-surface px-3.5 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand";

/** The saved workshops, and a box for one that is not among them. */
function WorkshopField({
  value,
  workshops,
  onChange,
}: {
  value: string;
  workshops: readonly string[];
  onChange: (value: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const typed = typing || workshops.length === 0;
  return (
    <div className="mt-4">
      <label htmlFor={typed ? "visit-workshop-typed" : "visit-workshop"} className={LABEL}>
        Workshop
      </label>
      {workshops.length > 0 ? (
        <div className="mt-1.5">
          <Dropdown
            id="visit-workshop"
            size="lg"
            value={typing ? OTHER : value}
            empty="Pick a workshop"
            options={[
              ...workshops.map((name) => ({ value: name, label: name })),
              { value: OTHER, label: "Another workshop…" },
            ]}
            onChange={(next) => {
              setTyping(next === OTHER);
              onChange(next === OTHER ? "" : next);
            }}
          />
        </div>
      ) : null}
      {typed ? (
        <input
          id="visit-workshop-typed"
          aria-label="Workshop name"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={WORKSHOP_MAX}
          autoFocus={typing}
          autoComplete="off"
          autoCapitalize="words"
          placeholder="Where is it going?"
          className={BOX}
        />
      ) : null}
    </div>
  );
}

function WhenField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: WhenFields;
  onChange: (value: WhenFields) => void;
}) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-2">
      <div className="min-w-0">
        <label htmlFor={`${id}-date`} className={LABEL}>
          {label} date
        </label>
        <input
          id={`${id}-date`}
          type="date"
          value={value.date}
          onChange={(event) => onChange({ ...value, date: event.target.value })}
          className={`${BOX} appearance-none`}
        />
      </div>
      <div className="min-w-0">
        <label htmlFor={`${id}-time`} className={LABEL}>
          {label} time
        </label>
        <input
          id={`${id}-time`}
          type="time"
          value={value.time}
          onChange={(event) => onChange({ ...value, time: event.target.value })}
          className={`${BOX} appearance-none`}
        />
      </div>
    </div>
  );
}

function PoField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="mt-4">
      <label htmlFor="visit-po" className={`${LABEL} flex items-baseline justify-between gap-3`}>
        PO number
        <span className="font-normal normal-case tracking-normal">Can be added later</span>
      </label>
      <input
        id="visit-po"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        maxLength={PO_MAX}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className={`${BOX} tnum font-mono`}
      />
    </div>
  );
}

function Early() {
  return (
    <div className="mt-2">
      <ErrorNote>The in time is before the out time.</ErrorNote>
    </div>
  );
}

function Actions({
  label,
  variant = "primary",
  ready,
  onClose,
}: {
  label: string;
  variant?: "primary" | "arrived";
  ready: boolean;
  onClose: () => void;
}) {
  return (
    <div className="mt-5 flex gap-2">
      <Button
        type="submit"
        variant={variant}
        size="lg"
        disabled={!ready}
        className="min-h-14 flex-1 text-[16px]"
      >
        {label}
      </Button>
      <Button type="button" size="lg" onClick={onClose} className="min-h-14">
        Cancel
      </Button>
    </div>
  );
}
