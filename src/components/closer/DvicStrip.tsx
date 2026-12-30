"use client";

import { useCallback, useEffect, useState } from "react";
import { DvicPhotos } from "@/components/closer/DvicPhotos";
import { stationTimeLabel } from "@/lib/constants";
import { CHECK_AGAIN_MS, type DvicReason, type DvicView } from "@/lib/dvic";

/** Why nobody knows, short enough to stay on his one line. */
const REASON: Record<DvicReason, string> = {
  noLaptop: "No laptop connected.",
  offline: "Laptop offline.",
  signedOut: "Laptop signed out.",
  blocked: "Cortex is blocked.",
  pageChanged: "Could not read Cortex.",
  vanNotFound: "Van not in Cortex.",
  network: "Cortex did not load.",
  noVan: "Van not in database.",
  notSent: "Request not sent.",
  "": "",
};

const time = (at: number) => stationTimeLabel(new Date(at));

/**
 * Whether the van in the box had its Post DVIC, sitting on top of Van issues.
 *
 * A plain row on the sheet, not a card: the only colour on it is the answer,
 * and that arrives when the answer does. It tells him and stops there, nothing
 * on the form waits for it, and it is the same height in every state so an
 * answer landing never moves the button his thumb is on its way to. Amber at
 * most: red is for what he has to fix.
 */
export function DvicStrip({
  view,
  nightKey,
  van,
  firstName,
  onAsk,
}: {
  view: DvicView;
  nightKey: string;
  /** As written on the form, for the title of the photos. */
  van: string;
  firstName: string;
  /** Ask for this van. True for the button, false for the first time by itself. */
  onAsk: (again: boolean) => void;
}) {
  const [cooling, setCooling] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const closePhotos = useCallback(() => setPhotosOpen(false), []);

  // Once the van is his. Asking twice is harmless: it is remembered.
  useEffect(() => {
    onAsk(false);
  }, [onAsk]);

  useEffect(() => {
    if (!cooling) return;
    const timer = setTimeout(() => setCooling(false), CHECK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [cooling]);

  const canAsk =
    view.state === "notDone" || (view.state === "notChecked" && view.reason !== "noVan");

  const hasPhotos =
    view.state === "done" &&
    [view.post, view.pre].some((one) => one && Object.keys(one.photos).length > 0);

  return (
    <section
      aria-label="Post DVIC"
      data-dvic={view.state}
      className="flex min-h-12 items-center gap-2 pb-2 pl-1"
    >
      <div aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold leading-tight tracking-tight text-ink">Post DVIC</p>
          <p className={`mt-0.5 text-[13px] leading-tight text-ink-muted ${hasPhotos ? "truncate" : ""}`}>
            {detailOf(view, firstName)}
          </p>
        </div>
        <Status key={view.state} view={view} />
      </div>
      {canAsk ? (
        <button
          type="button"
          disabled={cooling}
          aria-label="Recheck the Post DVIC"
          onClick={() => {
            setCooling(true);
            onAsk(true);
          }}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink transition hover:brightness-95 active:scale-95 disabled:text-ink-faint disabled:hover:brightness-100"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-[18px]"
            aria-hidden="true"
          >
            <path d="M20 12a8 8 0 1 1-2.4-5.7M20 3.5v4.2h-4.2" />
          </svg>
        </button>
      ) : null}
      {hasPhotos ? (
        <button
          type="button"
          aria-label="See the DVIC photos"
          onClick={() => setPhotosOpen(true)}
          className="animate-fade grid size-10 shrink-0 place-items-center rounded-full bg-sunken text-ink transition hover:brightness-95 active:scale-95"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-[19px]"
            aria-hidden="true"
          >
            <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" />
            <circle cx="9" cy="9.8" r="1.5" />
            <path d="M4 16.5l4.4-3.7a1.6 1.6 0 0 1 2.1.1l2 1.9 2.6-2.4a1.6 1.6 0 0 1 2.2 0l3.2 3" />
          </svg>
        </button>
      ) : null}
      {photosOpen && view.state === "done" ? (
        <DvicPhotos
          nightKey={nightKey}
          vanId={view.vanId}
          van={van}
          pre={view.pre}
          post={view.post}
          onClose={closePhotos}
        />
      ) : null}
    </section>
  );
}

/** The one line under the name: what to do, or who did it. */
function detailOf(view: DvicView, firstName: string): string {
  switch (view.state) {
    case "checking":
      return "You can carry on.";
    case "done":
      return view.post.photoCount === 0
        ? "No photos found."
        : view.post.driverName
          ? `By ${view.post.driverName}`
          : "Seen in Cortex.";
    case "notDone":
      return `Ask ${firstName} to do it before leaving.`;
    case "notChecked":
      return `Ask ${firstName}. ${
        view.lastNotDone !== null ? `Not done at ${time(view.lastNotDone)}.` : REASON[view.reason]
      }`.trim();
  }
}

/** The answer. Colour only once there is one. */
function Status({ view }: { view: DvicView }) {
  if (view.state === "checking") return <DvicSpinner />;
  if (view.state === "notChecked") {
    return <span className="shrink-0 text-[13px] font-semibold text-ink-muted">Not checked</span>;
  }
  return view.state === "done" ? (
    <DvicPill tone="done">Done · {time(view.post.at)}</DvicPill>
  ) : (
    <DvicPill tone="warn">Not done</DvicPill>
  );
}

export function DvicSpinner() {
  return (
    <span className="flex shrink-0 items-center gap-2 pr-1 text-[13px] font-semibold text-ink-muted">
      <span
        aria-hidden="true"
        className="size-4 animate-spin rounded-full border-2 border-line-strong border-t-ink-muted motion-reduce:animate-none"
      />
      Checking
    </span>
  );
}

export function DvicPill({ tone, children }: { tone: "done" | "warn"; children: React.ReactNode }) {
  return (
    <span
      className={`animate-fade flex min-h-8 shrink-0 items-center gap-1.5 rounded-full pl-2 pr-3 text-[13px] font-bold ${
        tone === "done" ? "bg-arrived-soft text-arrived" : "bg-warn-soft text-warn"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4"
        aria-hidden="true"
      >
        {tone === "done" ? <path d="M5.5 12.5l4.3 4.3L18.5 8" /> : <path d="M12 5.5v8M12 18.4v.1" />}
      </svg>
      <span className="tnum">{children}</span>
    </span>
  );
}

/** On the finished driver's card and in the summary: it was still owed. */
export function DvicMissed({ at, short = false }: { at: number; short?: boolean }) {
  return (
    <span
      title={`Not done when last checked at ${time(at)}`}
      className="shrink-0 rounded-full border border-warn-line bg-warn-soft px-2 py-0.5 text-[11px] font-bold text-warn"
    >
      {short ? "No Post DVIC" : "Post DVIC not done"}
    </span>
  );
}

/** On the finished driver's card: the photos turned something up after he left. */
export function DamageLeft() {
  return (
    <span className="shrink-0 rounded-full border border-warn-line bg-warn-soft px-2 py-0.5 text-[11px] font-bold text-warn">
      Possible new damage
    </span>
  );
}
