"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PhotoLinks } from "@/app/api/dvic/photos/route";
import { useCompareZoom } from "@/components/closer/useCompareZoom";
import { postAuthed } from "@/lib/api";
import { stationTimeLabel } from "@/lib/constants";
import { PHOTO_VIEWS, type DvicInspection, type DvicPhotoView } from "@/lib/dvic";
import { VIEW_LABEL } from "@/lib/dvicDamage";
import { lockScroll } from "@/lib/scrollLock";

/** Links to a van's photos. Asked for again when `count` moves: another has come in. */
export function usePhotoLinks(nightKey: string, vanId: string, count: number) {
  const [links, setLinks] = useState<PhotoLinks | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    postAuthed("/api/dvic/photos", { night: nightKey, vanId })
      .then((response) => response.json())
      .then((said: { links: PhotoLinks }) => {
        if (!live) return;
        setLinks(said.links);
        setError(null);
      })
      .catch((problem: unknown) => {
        if (live) setError(problem instanceof Error ? problem.message : "The photos could not be opened.");
      });
    return () => {
      live = false;
    };
  }, [nightKey, vanId, count, attempt]);
  const retry = useCallback(() => setAttempt((was) => was + 1), []);
  return { links, error, retry };
}

/**
 * A van's pre and post DVIC photos, the same view of each beside the other,
 * full screen on black like the registration viewer.
 *
 * Both move and zoom as one, so the same corner of the bumper is on both
 * sides: that is the whole point of having them together.
 */
export function DvicPhotos({
  nightKey,
  vanId,
  van,
  pre,
  post,
  start,
  onClose,
}: {
  nightKey: string;
  vanId: string;
  van: string;
  pre: DvicInspection | null;
  post: DvicInspection;
  /** The view it opens on. The first there is, without it. */
  start?: DvicPhotoView;
  onClose: () => void;
}) {
  const views = PHOTO_VIEWS.filter((one) => post.photos[one] || pre?.photos[one]);
  const [view, setView] = useState<DvicPhotoView>(start ?? views[0] ?? "front");
  const closeButton = useRef<HTMLButtonElement>(null);
  const { bind, style, zoomed, reset } = useCompareZoom();

  const count = Object.keys(post.photos).length + Object.keys(pre?.photos ?? {}).length;
  const { links, error, retry } = usePhotoLinks(nightKey, vanId, count);

  const show = useCallback(
    (next: DvicPhotoView) => {
      setView(next);
      reset();
    },
    [reset],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (step) {
        event.preventDefault();
        const next = views[views.indexOf(view) + step];
        if (next) show(next);
      } else if (event.key === "Escape") {
        // Taken here, so the form underneath does not close with it.
        event.preventDefault();
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [views, view, show, onClose]);

  useEffect(() => {
    const unlock = lockScroll();
    closeButton.current?.focus();
    return unlock;
  }, []);

  const sides = [
    { label: "Pre", inspection: pre },
    { label: "Post", inspection: post },
  ];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`DVIC photos of ${van}`}
      className="fixed inset-0 z-50 flex select-none flex-col bg-black text-white [-webkit-touch-callout:none]"
    >
      <header className="flex shrink-0 items-center gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[18px] font-bold leading-tight tracking-tight">{van}</h2>
          <p className="text-[13px] text-white/70">{VIEW_LABEL[view]}</p>
        </div>
        {zoomed ? (
          <button
            type="button"
            onClick={reset}
            className="min-h-11 rounded-full bg-white/15 px-4 text-[14px] font-semibold active:scale-95"
          >
            Whole photo
          </button>
        ) : null}
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-black focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-white active:scale-95"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" className="size-5" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      {error && !links ? (
        <div role="alert" className="grid flex-1 place-items-center px-8 text-center">
          <div>
            <p className="text-[16px] font-semibold leading-snug">{error}</p>
            <button
              type="button"
              onClick={retry}
              className="mt-5 min-h-12 rounded-full bg-white px-6 text-[15px] font-bold text-black active:scale-95"
            >
              Try again
            </button>
          </div>
        </div>
      ) : (
        <div ref={bind} className="flex min-h-0 flex-1 touch-none gap-1 px-1">
          {sides.map(({ label, inspection }) => (
            <figure key={label} className="flex min-w-0 flex-1 flex-col">
              <figcaption className="shrink-0 pb-2 text-center text-[13px] font-semibold text-white/80">
                {label}
                {inspection ? (
                  <span className="tnum font-normal"> · {stationTimeLabel(new Date(inspection.at))}</span>
                ) : null}
              </figcaption>
              <div data-pane className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-white/5">
                <DvicPhoto
                  key={`${inspection?.id}:${view}`}
                  has={inspection?.photos[view] !== undefined}
                  url={inspection ? links?.[inspection.id]?.[view] : undefined}
                  alt={`${VIEW_LABEL[view]}, ${label.toLowerCase()} DVIC`}
                  style={style}
                />
              </div>
            </figure>
          ))}
        </div>
      )}

      <nav
        aria-label="Which side of the van"
        className="flex shrink-0 gap-2 overflow-x-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 [scrollbar-width:none] sm:justify-center"
      >
        {views.map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={one === view}
            onClick={(event) => {
              show(one);
              event.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
            }}
            className={`min-h-11 shrink-0 rounded-full px-4 text-[14px] font-semibold transition-colors active:scale-95 ${
              one === view ? "bg-white text-black" : "bg-white/15 text-white"
            }`}
          >
            {VIEW_LABEL[one]}
          </button>
        ))}
      </nav>
    </div>,
    document.body,
  );
}

export function DvicPhoto({
  has,
  url,
  alt,
  style,
}: {
  has: boolean;
  url: string | undefined;
  alt: string;
  style?: React.CSSProperties;
}) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const note = !has ? "No photo" : state === "failed" ? "This photo is not there any more" : null;
  if (note) {
    return (
      <p className="absolute inset-0 grid place-items-center px-4 text-center text-[14px] text-white/70">
        {note}
      </p>
    );
  }
  return (
    <>
      {state === "loading" ? (
        <span role="status" aria-label="Loading" className="absolute inset-0 grid place-items-center">
          <span className="size-7 animate-spin rounded-full border-[3px] border-white/25 border-t-white motion-reduce:animate-none" />
        </span>
      ) : null}
      {url ? (
        // A signed link that lasts ten minutes: nothing for next/image to keep.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={alt}
          draggable={false}
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
          style={style}
          className="absolute inset-0 size-full object-contain"
        />
      ) : null}
    </>
  );
}
