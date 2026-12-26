"use client";

import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { boxSpan } from "@/components/ui/boxSpan";
import { MAX_BOXES, type BoxWidth, type FormBox, type FormLayout } from "@/lib/formBoxes";

/** The gap-2 between boxes, needed to turn a finger's distance into columns. */
const GAP = 8;
/** A finger that moved less than this tapped. */
const SLOP = 6;
/** A finger has to rest this long to lift a box. Any sooner is a scroll. */
const HOLD_MS = 180;
/** Carried this close to the top or bottom of the screen, the page follows. */
const EDGE = 96;

/**
 * Van issues, standing in the grid with the boxes so they can be carried over
 * it. It is never lifted, sized, renamed or taken off, and never saved.
 */
const ANCHOR: FormBox = { id: "vanIssues", label: "Van issues", width: 3, tall: false, track: false };

/** Both sides end to end, which is how they are arranged. */
export function flatten(form: FormLayout): FormBox[] {
  return [...form.above, ANCHOR, ...form.below];
}

export function unflatten(flat: readonly FormBox[]): FormLayout {
  const at = flat.findIndex((box) => box.id === ANCHOR.id);
  return { above: flat.slice(0, at), below: flat.slice(at + 1) };
}

export function isAnchor(box: FormBox): boolean {
  return box.id === ANCHOR.id;
}

type Gesture = {
  kind: "move" | "resize";
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  /** Where in the box the finger landed, so the lifted copy does not jump. */
  gripX: number;
  gripY: number;
  width: number;
  height: number;
  /** The finger's last place, for when the page moves and it does not. */
  x: number;
  y: number;
  /** A finger still resting on the box, not yet allowed to lift it. */
  waiting: number | null;
  /** Passed the slop: it is a drag now, not a tap. */
  live: boolean;
  /** The box last swapped with, ignored until the finger has left it. */
  over: string | null;
};

/**
 * The whole form, arranged by hand, with Van issues where it always is.
 *
 * The dragged box stays in the grid as a gap that moves, and a copy follows the
 * finger. The gestures are held by the grid and not by the box, because the
 * boxes trade places in the page while the finger is still down.
 *
 * The boxes fill the screen on a phone, so a swipe over them has to scroll. A
 * finger lifts one by resting on it first; a mouse just drags.
 */
export function BoxCanvas({
  boxes,
  editing,
  selectedId,
  onSelect,
  onChange,
  onRemove,
  onAdd,
}: {
  /** From `flatten`: both sides, with Van issues between them. */
  boxes: readonly FormBox[];
  editing: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: (next: FormBox[]) => void;
  onRemove: (id: string) => void;
  onAdd: (side: "above" | "below") => void;
}) {
  const grid = useRef<HTMLUListElement>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  const gesture = useRef<Gesture | null>(null);
  const [lifted, setLifted] = useState<{
    id: string;
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [resizing, setResizing] = useState<string | null>(null);

  /** The latest of each, for the listeners and the scrolling below. */
  const now = useRef({ boxes, onChange });
  useLayoutEffect(() => {
    now.current = { boxes, onChange };
  });

  // Trading places can slide another box under a finger that never moved.
  // That one keeps its place until the finger leaves it and comes back.
  useLayoutEffect(() => {
    const held = gesture.current;
    if (held?.live && held.kind === "move") held.over = beneath(held);
  }, [boxes]);

  // Once a box is lifted the finger moves it and not the page. Only a listener
  // allowed to say no can stop the scroll, and React's are not.
  useEffect(() => {
    const list = grid.current;
    if (!list) return;
    const hold = (event: TouchEvent) => {
      if (gesture.current?.live && event.cancelable) event.preventDefault();
    };
    list.addEventListener("touchmove", hold, { passive: false });
    return () => {
      list.removeEventListener("touchmove", hold);
      if (gesture.current?.waiting) window.clearTimeout(gesture.current.waiting);
      gesture.current = null;
    };
  }, []);

  /** Boxes slide to where they now belong instead of appearing there. */
  const places = useRef(new Map<string, { left: number; top: number }>());
  useLayoutEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, { left: number; top: number }>();
    for (const [id, node] of items.current) {
      const place = { left: node.offsetLeft, top: node.offsetTop };
      const was = places.current.get(id);
      next.set(id, place);
      if (still || !was || (was.left === place.left && was.top === place.top)) continue;
      node.animate(
        [
          { transform: `translate(${was.left - place.left}px, ${was.top - place.top}px)` },
          { transform: "none" },
        ],
        { duration: 220, easing: "cubic-bezier(0.22, 0.9, 0.24, 1)" },
      );
    }
    places.current = next;
  }, [boxes]);

  function begin(
    event: ReactPointerEvent<HTMLElement>,
    id: string,
    kind: Gesture["kind"],
  ) {
    if (!editing || event.button !== 0 || gesture.current) return;
    const node = items.current.get(id);
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const held: Gesture = {
      kind,
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      gripX: event.clientX - rect.left,
      gripY: event.clientY - rect.top,
      width: node.offsetWidth,
      height: node.offsetHeight,
      x: event.clientX,
      y: event.clientY,
      waiting: null,
      live: false,
      over: null,
    };
    gesture.current = held;
    if (kind === "move" && event.pointerType === "touch") {
      held.waiting = window.setTimeout(() => {
        held.waiting = null;
        if (gesture.current === held) lift(held);
      }, HOLD_MS);
    }
  }

  /** From here the grid gets every move, wherever the finger goes. */
  function lift(held: Gesture) {
    held.live = true;
    try {
      grid.current?.setPointerCapture(held.pointerId);
    } catch {
      // The finger left in the same instant: the end of it is on its way.
    }
    if (held.kind === "resize") {
      setResizing(held.id);
      return;
    }
    carry(held);
    requestAnimationFrame(() => follow(held));
  }

  /** Scrolls the page under a box held at the top or bottom of the screen. */
  function follow(held: Gesture) {
    if (gesture.current !== held) return;
    // Only once it is carried that way: a box picked up near the edge stays put.
    const low = window.innerHeight - EDGE;
    const past =
      held.y < EDGE && held.y < held.startY - SLOP
        ? held.y - EDGE
        : held.y > low && held.y > held.startY + SLOP
          ? held.y - low
          : 0;
    if (past !== 0) {
      const before = window.scrollY;
      window.scrollBy(0, Math.max(-12, Math.min(12, past / 5)));
      if (window.scrollY !== before) settle(held);
    }
    requestAnimationFrame(() => follow(held));
  }

  function move(event: ReactPointerEvent<HTMLUListElement>) {
    const held = gesture.current;
    const list = grid.current;
    if (!held || !list || event.pointerId !== held.pointerId) return;
    held.x = event.clientX;
    held.y = event.clientY;
    const dx = held.x - held.startX;
    const dy = held.y - held.startY;
    if (!held.live) {
      if (Math.hypot(dx, dy) < SLOP) return;
      if (held.waiting !== null) {
        // Moved before it was lifted: he is scrolling past.
        window.clearTimeout(held.waiting);
        gesture.current = null;
        return;
      }
      lift(held);
    }

    if (held.kind === "resize") {
      const column = (list.clientWidth - GAP * 2) / 3;
      const across = Math.round((held.width + dx + GAP) / (column + GAP));
      const width = Math.min(3, Math.max(1, across)) as BoxWidth;
      const box = boxes.find((candidate) => candidate.id === held.id);
      if (!box) return;
      // Past halfway into a second row. A row is never under 74.
      const tall = held.height + dy > 74 * 1.5;
      if (box.width !== width || box.tall !== tall) {
        onChange(
          boxes.map((other) => (other.id === held.id ? { ...other, width, tall } : other)),
        );
      }
      return;
    }

    carry(held);
    settle(held);
  }

  /** The lifted copy, under the finger. */
  function carry(held: Gesture) {
    setLifted({
      id: held.id,
      left: held.x - held.gripX,
      top: held.y - held.gripY,
      width: held.width,
      height: held.height,
    });
  }

  /** The box under the finger, or null for none and for the one it holds. */
  function beneath(held: Gesture): string | null {
    const list = grid.current;
    if (!list) return null;
    // Where the boxes are laid out, not where they are mid-slide.
    const frame = list.getBoundingClientRect();
    const x = held.x - frame.left;
    const y = held.y - frame.top;
    for (const [id, node] of items.current) {
      if (
        x >= node.offsetLeft &&
        x <= node.offsetLeft + node.offsetWidth &&
        y >= node.offsetTop &&
        y <= node.offsetTop + node.offsetHeight
      ) {
        return id === held.id ? null : id;
      }
    }
    return null;
  }

  /** Gives the box the place of whatever the finger is over. */
  function settle(held: Gesture) {
    const under = beneath(held);
    if (under === held.over) return;
    held.over = under;
    if (under === null) return;
    const current = now.current.boxes;
    const from = current.findIndex((box) => box.id === held.id);
    const to = current.findIndex((box) => box.id === under);
    if (from < 0 || to < 0) return;
    const next = [...current];
    next.splice(to, 0, ...next.splice(from, 1));
    now.current.onChange(next);
  }

  function end(event: ReactPointerEvent<HTMLUListElement>) {
    const held = gesture.current;
    if (held?.pointerId !== event.pointerId) return;
    if (held.waiting !== null) window.clearTimeout(held.waiting);
    // A tap, answered here and not only by the click: the browser drops the
    // click of a tap that follows close behind a drag.
    if (event.type === "pointerup" && held.kind === "move" && !held.live) {
      onSelect(held.id);
    }
    gesture.current = null;
    setLifted(null);
    setResizing(null);
  }

  // The bar is in the list but is not one of the boxes.
  const adding = editing && boxes.length - 1 < MAX_BOXES;
  const liftedBox = lifted ? boxes.find((box) => box.id === lifted.id) : null;

  return (
    <>
      <ul
        ref={grid}
        aria-label="Boxes on the closing form"
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className="relative grid select-none [-webkit-touch-callout:none] auto-rows-[minmax(74px,1fr)] grid-cols-3 gap-2"
      >
        {boxes.map((box, index) => {
          if (isAnchor(box)) {
            return (
              <Fragment key={box.id}>
                {adding ? <AddTile label="Add a box above" onAdd={() => onAdd("above")} /> : null}
                <li
                  ref={(node) => {
                    if (node) items.current.set(box.id, node);
                    else items.current.delete(box.id);
                  }}
                  data-anchor
                  className="col-span-3 flex items-center border-y border-dashed border-line-strong py-2.5"
                >
                  <span className="flex min-h-13 w-full items-center gap-2 rounded-xl border border-line bg-sunken px-4 text-[15px] font-bold uppercase tracking-[0.06em] text-ink-muted">
                    Van issues
                    {editing ? (
                      <span className="ml-auto flex items-center gap-1.5 text-[12px] font-semibold normal-case tracking-normal">
                        <Lock />
                        Stays here
                      </span>
                    ) : null}
                  </span>
                </li>
              </Fragment>
            );
          }
          const name = box.label.trim() || "New box";
          const picked = selectedId === box.id;
          return (
            <li
              key={box.id}
              ref={(node) => {
                if (node) items.current.set(box.id, node);
                else items.current.delete(box.id);
              }}
              data-box={box.id}
              className={`relative ${boxSpan(box)}`}
            >
              {editing ? (
                <div
                  className={`h-full ${
                    lifted || resizing || picked ? "" : "animate-jiggle"
                  } ${lifted?.id === box.id ? "opacity-25" : ""}`}
                  style={{ animationDelay: `${(index % 4) * -70}ms` }}
                >
                  <button
                    type="button"
                    aria-label={`Change ${name}`}
                    aria-pressed={picked}
                    onPointerDown={(event) => begin(event, box.id, "move")}
                    onClick={() => onSelect(box.id)}
                    className={`h-full w-full cursor-grab touch-pan-y rounded-xl border bg-surface active:cursor-grabbing ${
                      picked
                        ? "border-brand outline-2 outline-brand"
                        : "border-line-strong"
                    }`}
                  >
                    <Face box={box} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    onClick={() => onRemove(box.id)}
                    className="absolute -left-2.5 -top-2.5 grid size-9 place-items-center"
                  >
                    <span className="grid size-6 place-items-center rounded-full bg-ink-muted text-ink-inverse">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" className="size-3.5" aria-hidden="true">
                        <path d="M6 12h12" />
                      </svg>
                    </span>
                  </button>
                  {/* Pointer only: Width and Height below do this by keyboard. */}
                  <span
                    aria-hidden="true"
                    data-resize={box.id}
                    onPointerDown={(event) => begin(event, box.id, "resize")}
                    className="absolute -bottom-1 -right-1 grid size-9 cursor-nwse-resize touch-none place-items-end p-2 text-ink-muted"
                  >
                    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="size-4">
                      <path d="M14 4v3a7 7 0 01-7 7H4" />
                    </svg>
                  </span>
                </div>
              ) : (
                <div className="h-full rounded-xl border border-line bg-surface">
                  <Face box={box} />
                </div>
              )}
            </li>
          );
        })}

        {adding ? <AddTile label="Add a box below" onAdd={() => onAdd("below")} /> : null}
      </ul>

      {lifted && liftedBox ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50 scale-105 rounded-xl border border-brand bg-surface shadow-[0_8px_20px_rgb(14_20_25/0.18)]"
          style={{
            left: lifted.left,
            top: lifted.top,
            width: lifted.width,
            height: lifted.height,
          }}
        >
          <Face box={liftedBox} />
        </div>
      ) : null}
    </>
  );
}

function AddTile({ label, onAdd }: { label: string; onAdd: () => void }) {
  return (
    <li className="col-span-1">
      <button
        type="button"
        onClick={onAdd}
        aria-label={label}
        className="flex h-full min-h-[74px] w-full flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-brand bg-brand-soft text-brand transition-colors active:brightness-[0.97]"
      >
        <span aria-hidden="true" className="text-[24px] font-semibold leading-none">+</span>
        <span className="text-[13px] font-bold">Add box</span>
      </button>
    </li>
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

/** The box as the form draws it before anybody has tapped it. */
function Face({ box }: { box: FormBox }) {
  return (
    <span className="flex h-full min-h-[72px] flex-col items-center justify-center gap-1 text-ink-muted">
      <span aria-hidden="true" className="text-[24px] font-bold leading-none">
        –
      </span>
      <span className="max-w-full break-words px-1 text-center text-[13px] font-bold uppercase leading-[1.15]">
        {box.label.trim() || "New box"}
      </span>
    </span>
  );
}
