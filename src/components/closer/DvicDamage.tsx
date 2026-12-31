"use client";

import { useCallback, useState } from "react";
import { DvicPhoto, DvicPhotos, usePhotoLinks } from "@/components/closer/DvicPhotos";
import { DvicPill, DvicSpinner } from "@/components/closer/DvicStrip";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { Fold } from "@/components/ui/Fold";
import type { PhotoLinks } from "@/app/api/dvic/photos/route";
import { postAuthed } from "@/lib/api";
import type { DvicView, DvicPhotoView } from "@/lib/dvic";
import {
  VIEW_LABEL,
  sideResults,
  sidesMissed,
  undecided,
  type DamageBox,
  type DamageView,
  type Decision,
  type Finding,
  type SideResult,
} from "@/lib/dvicDamage";

type Done = Extract<DvicView, { state: "done" }>;
type Checked = Extract<DamageView, { state: "checked" }>;

/**
 * Whether the photos show anything new, under the Post DVIC and built like it.
 *
 * There from the moment the van is his, the same height throughout, so an
 * answer landing moves nothing. It never says "no new damage" when a side of
 * the van could not be judged, and amber is as loud as it gets: he decides.
 */
export function DvicDamage({
  damage,
  dvic,
  nightKey,
  van,
  open,
  onAnswer,
}: {
  damage: DamageView;
  dvic: DvicView;
  nightKey: string;
  van: string;
  /** Tonight, and not ended: an answer can still reach Van issues. */
  open: boolean;
  /** Puts the words in Van issues, or takes them back out. */
  onAnswer: (text: string, decision: Decision) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const close = useCallback(() => setSheetOpen(false), []);
  // Always something to open once it is checked: what was seen on each side.
  const more = damage.state === "checked";

  const row = (
    <>
      <span aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold leading-tight tracking-tight text-ink">Damage check</span>
          <span className="mt-0.5 block truncate text-[13px] leading-tight text-ink-muted">{detailOf(damage)}</span>
        </span>
        <Status damage={damage} />
      </span>
      {more ? (
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="size-[18px]">
            <path d="M9.5 6l6 6-6 6" />
          </svg>
        </span>
      ) : null}
    </>
  );

  return (
    <section aria-label="Damage check" data-damage={damage.state} className="pb-2 pl-1">
      {more ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="flex min-h-10 w-full items-center gap-2 text-left transition active:scale-[0.99]"
        >
          {row}
        </button>
      ) : (
        <div className="flex min-h-10 items-center gap-2">{row}</div>
      )}
      {sheetOpen && damage.state === "checked" && dvic.state === "done" ? (
        <DamageSheet
          damage={damage}
          dvic={dvic}
          nightKey={nightKey}
          van={van}
          open={open}
          onAnswer={onAnswer}
          onClose={close}
        />
      ) : null}
    </section>
  );
}

const list = (findings: readonly Finding[]) => [...new Set(findings.map(({ area }) => area))].join(", ");

function detailOf(damage: DamageView): string {
  if (damage.state === "waiting") return "Starts after the Post DVIC.";
  if (damage.state === "running") return "Looking at the photos.";
  if (damage.state === "notChecked") {
    return damage.why === "noPhotos" ? "No photos to check." : "Photos not checked for damage.";
  }
  const left = undecided(damage);
  if (left.length > 0) return list(left);
  if (damage.sure.length > 0) {
    const real = damage.sure.filter((one) => one.decision === "real").length;
    return real > 0 ? `${real} added to Van issues.` : "Nothing added to Van issues.";
  }
  const missed = sidesMissed(damage);
  if (missed.length > 0) {
    return `Not checked: ${missed.map(({ view }) => VIEW_LABEL[view].toLowerCase()).join(", ")}`;
  }
  if (damage.unsure.length > 0) return `${damage.unsure.length} less certain`;
  // Said, so "no new damage" is not taken for a comparison there never was.
  if (damage.already.length > 0) return `${damage.already.length} there before.`;
  if (damage.alone.length > 0) return "No pre-trip photos.";
  return "Still do your walk round.";
}

function Status({ damage }: { damage: DamageView }) {
  const quiet = (words: string) => (
    <span className="shrink-0 text-[13px] font-semibold text-ink-muted">{words}</span>
  );
  if (damage.state === "waiting") return quiet("Waiting");
  if (damage.state === "running") return <DvicSpinner />;
  if (damage.state === "notChecked") return quiet("Not checked");
  if (undecided(damage).length > 0) return <DvicPill tone="warn">Possible damage</DvicPill>;
  if (damage.sure.length > 0) return quiet("Answered");
  if (sidesMissed(damage).length > 0) return quiet("Partly checked");
  if (damage.unsure.length > 0) return quiet("Nothing clear");
  return <DvicPill tone="done">No new damage seen</DvicPill>;
}

function DamageSheet({
  damage,
  dvic,
  nightKey,
  van,
  open,
  onAnswer,
  onClose,
}: {
  damage: Checked;
  dvic: Done;
  nightKey: string;
  van: string;
  open: boolean;
  onAnswer: (text: string, decision: Decision) => void;
  onClose: () => void;
}) {
  const { post, pre, vanId } = dvic;
  const { links } = usePhotoLinks(nightKey, vanId, 0);
  /** The view looked at full screen, over the sheet. */
  const [full, setFull] = useState<DvicPhotoView | null>(null);
  const shut = useCallback(() => setFull(null), []);
  // While it is up, Escape is the photo's and not this sheet's.
  const stay = useCallback(() => {}, []);

  const card = (finding: Finding) => (
    <FindingCard
      key={finding.id}
      finding={finding}
      links={links}
      dvic={dvic}
      why={!finding.old ? "" : finding.same ? "Looks the same before the route" : damage.alone.includes(finding.view) ? "No pre-trip photo" : "Not clear before the route"}
      open={open}
      onLook={() => setFull(finding.view)}
      onDecide={async (decision) => {
        // Van issues first: that is what the morning reads, signal or no signal.
        onAnswer(finding.text, decision);
        await postAuthed("/api/dvic/finding", {
          night: nightKey,
          vanId,
          inspectionId: damage.inspectionId,
          findingId: finding.id,
          decision,
        });
      }}
    />
  );

  const all = [...damage.sure, ...damage.unsure];
  const found = all.length > 0;
  const anyNew = all.some((one) => !one.old);
  const clear = !found && sidesMissed(damage).length === 0;
  return (
    <BottomSheet
      title={clear ? "No new damage seen" : !found ? "Damage check" : anyNew ? "Possible new damage" : "Possible damage"}
      hint={found ? "Look at the van, then say if it is real." : undefined}
      onClose={full ? stay : onClose}
    >
      <div className="mt-4 space-y-6">
        {damage.sure.map(card)}
        {damage.unsure.length > 0 ? (
          <Fold card={false} startsOpen={damage.sure.length === 0} label={`${damage.unsure.length} less certain`}>
            <div className="space-y-6">{damage.unsure.map(card)}</div>
          </Fold>
        ) : null}
        {damage.already.length > 0 ? (
          <Fold card={false} startsOpen={!found} label={`There before the route · ${damage.already.length}`}>
            <ul className="space-y-2 text-[15px] leading-snug text-ink">
              {damage.already.map(({ view, text }) => (
                <li key={view + text}>{text}</li>
              ))}
            </ul>
          </Fold>
        ) : null}
        <Sides sides={sideResults(damage)} />
      </div>
      {full ? (
        <DvicPhotos nightKey={nightKey} vanId={vanId} van={van} pre={pre} post={post} start={full} onClose={shut} />
      ) : null}
    </BottomSheet>
  );
}

const SIDE_TONE: Record<SideResult["tone"], string> = {
  fine: "text-arrived",
  found: "text-warn",
  missed: "text-ink-muted",
};

/** Each side and how it looked, so a side that is fine is said and not left out. */
function Sides({ sides }: { sides: SideResult[] }) {
  return (
    <ul aria-label="Each side" className="divide-y divide-line rounded-2xl border border-line bg-surface px-4">
      {sides.map(({ label, words, tone }) => (
        <li key={label} className="flex min-h-11 items-center justify-between gap-4 py-2 text-[15px] leading-snug">
          <span className="shrink-0 font-semibold text-ink">{label}</span>
          <span className={`text-right font-semibold ${SIDE_TONE[tone]}`}>{words}</span>
        </li>
      ))}
    </ul>
  );
}

function FindingCard({
  finding,
  links,
  dvic: { pre, post },
  why,
  open,
  onLook,
  onDecide,
}: {
  finding: Finding;
  links: PhotoLinks | null;
  dvic: Done;
  /** Why it may have been there already, or "". */
  why: string;
  open: boolean;
  onLook: () => void;
  onDecide: (decision: Decision) => Promise<void>;
}) {
  /** His answer from the tap, until the server has it. */
  const [mine, setMine] = useState<Decision | null>(null);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState(false);
  const decision = mine ?? finding.decision;

  // The post photo's own shape, so the box lands where it was drawn.
  const taken = post.photos[finding.view];
  const shape = taken?.width && taken.height ? `${taken.width} / ${taken.height}` : "3 / 4";

  function answer(next: Decision) {
    setMine(next);
    setChanging(false);
    setError(false);
    onDecide(next).catch(() => setError(true));
  }

  return (
    <article aria-label={finding.text} data-finding={finding.id}>
      <h3 className="text-[16px] font-bold leading-snug tracking-tight text-ink">{finding.text}</h3>
      {why ? (
        <p className="mt-0.5 text-[14px] leading-snug text-ink-muted">{why}, so it may be old.</p>
      ) : null}
      <button
        type="button"
        onClick={onLook}
        aria-label={`Open the ${VIEW_LABEL[finding.view].toLowerCase()} photos`}
        className="mt-2.5 grid w-full grid-cols-2 gap-1.5"
      >
        {[
          { label: "Pre", inspection: pre, box: null },
          { label: "Post", inspection: post, box: finding.box },
        ].map(({ label, inspection, box }) => {
          const has = inspection?.photos[finding.view] !== undefined;
          return (
            <span key={label} className="block">
              <span className="mb-1 block text-center text-[13px] font-semibold text-ink-muted">{label}</span>
              <span
                className={`relative block overflow-hidden rounded-xl ${has ? "bg-ink text-ink-inverse" : "bg-sunken"}`}
                style={{ aspectRatio: shape }}
              >
                {has ? (
                  <span className="absolute inset-0 block origin-top-left" style={closeUp(finding.box)}>
                    <DvicPhoto
                      key={inspection?.id}
                      has
                      url={inspection ? links?.[inspection.id]?.[finding.view] : undefined}
                      alt={`${VIEW_LABEL[finding.view]}, ${label.toLowerCase()} DVIC`}
                    />
                    {box ? <Mark box={box} zoom={zoomFor(box)} /> : null}
                  </span>
                ) : (
                  <span className="absolute inset-0 grid place-items-center text-[14px] text-ink-muted">{open ? "No photo" : "See it in Cortex"}</span>
                )}
              </span>
            </span>
          );
        })}
      </button>

      {!open ? null : decision && !changing ? (
        <div className="mt-3 flex min-h-12 items-center justify-between gap-3">
          <p aria-live="polite" className="text-[15px] font-semibold text-ink">
            {decision === "real" ? "Real damage. Added to Van issues." : why ? "Nothing new." : "Not damage."}
          </p>
          <Button size="lg" onClick={() => setChanging(true)}>
            Change
          </Button>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button size="lg" onClick={() => answer("no")}>
            {why ? "Nothing new" : "Not damage"}
          </Button>
          <Button size="lg" variant="primary" onClick={() => answer("real")}>
            Real damage
          </Button>
        </div>
      )}
      {error ? (
        <div className="mt-3">
          <ErrorNote>
            Your answer was not recorded, but Van issues is right. Tap Change to send it again.
          </ErrorNote>
        </div>
      ) : null}
    </article>
  );
}

/** Close enough to see it, wide enough to see where on the van it is. */
const zoomFor = ([top, left, bottom, right]: DamageBox) =>
  Math.min(2.4, Math.max(1, 450 / Math.max(bottom - top, right - left)));

/** Both photos moved in on the same spot. */
function closeUp(box: DamageBox | null): React.CSSProperties | undefined {
  if (!box) return undefined;
  const zoom = zoomFor(box);
  const shift = (from: number, to: number) =>
    Math.min(0, Math.max(1 - zoom, 0.5 - ((from + to) / 2000) * zoom)) * 100;
  return { transform: `translate(${shift(box[1], box[3])}%, ${shift(box[0], box[2])}%) scale(${zoom})` };
}

function Mark({ box: [top, left, bottom, right], zoom }: { box: DamageBox; zoom: number }) {
  return (
    <span
      data-mark
      aria-hidden="true"
      className="absolute rounded-[4px] border-solid border-warn-line shadow-[0_0_0_1px_rgb(14_20_25/0.6)]"
      style={{
        top: `${top / 10}%`,
        left: `${left / 10}%`,
        height: `${(bottom - top) / 10}%`,
        width: `${(right - left) / 10}%`,
        borderWidth: `${2.5 / zoom}px`,
      }}
    />
  );
}
