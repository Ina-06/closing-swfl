"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { boxSpan } from "@/components/ui/boxSpan";
import { MAX_BOXES, type BoxWidth, type FormBox } from "@/lib/formBoxes";

/** The gap-2 between boxes, needed to turn a finger's distance into columns. */
const GAP = 8;
/** A finger that moved less than this tapped. */
const SLOP = 6;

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
  /** Passed the slop: it is a drag now, not a tap. */
  live: boolean;
  /** The box last swapped with, ignored until the finger has left it. */
  over: string | null;
};

/**
 * The grid of editable boxes, arranged by hand.
 *
 * The dragged box stays in the grid as a gap that moves, and a copy follows the
 * finger. The gestures are held by the grid and not by the box, because the
 * boxes trade places in the page while the finger is still down.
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
  boxes: readonly FormBox[];
  editing: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: (next: FormBox[]) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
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
    gesture.current = {
      kind,
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      gripX: event.clientX - rect.left,
      gripY: event.clientY - rect.top,
      width: node.offsetWidth,
      height: node.offsetHeight,
      live: false,
      over: null,
    };
  }

  function move(event: ReactPointerEvent<HTMLUListElement>) {
    const held = gesture.current;
    const list = grid.current;
    if (!held || !list || event.pointerId !== held.pointerId) return;
    const dx = event.clientX - held.startX;
    const dy = event.clientY - held.startY;
    if (!held.live) {
      if (Math.hypot(dx, dy) < SLOP) return;
      held.live = true;
      // From here the grid gets every move, wherever the finger goes, and the
      // box underneath never hears a click.
      list.setPointerCapture(event.pointerId);
      if (held.kind === "resize") setResizing(held.id);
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

    setLifted({
      id: held.id,
      left: event.clientX - held.gripX,
      top: event.clientY - held.gripY,
      width: held.width,
      height: held.height,
    });

    // Where the boxes are laid out, not where they are mid-slide.
    const frame = list.getBoundingClientRect();
    const x = event.clientX - frame.left;
    const y = event.clientY - frame.top;
    let under: string | null = null;
    for (const [id, node] of items.current) {
      if (
        x >= node.offsetLeft &&
        x <= node.offsetLeft + node.offsetWidth &&
        y >= node.offsetTop &&
        y <= node.offsetTop + node.offsetHeight
      ) {
        under = id;
        break;
      }
    }
    if (under === null || under === held.id) {
      held.over = null;
      return;
    }
    if (under === held.over) return;
    held.over = under;
    const from = boxes.findIndex((box) => box.id === held.id);
    const to = boxes.findIndex((box) => box.id === under);
    if (from < 0 || to < 0) return;
    const next = [...boxes];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  }

  function end(event: ReactPointerEvent<HTMLUListElement>) {
    const held = gesture.current;
    if (held?.pointerId !== event.pointerId) return;
    // A tap, answered here and not only by the click: the browser drops the
    // click of a tap that follows close behind a drag.
    if (event.type === "pointerup" && held.kind === "move" && !held.live) {
      onSelect(held.id);
    }
    gesture.current = null;
    setLifted(null);
    setResizing(null);
  }

  const liftedBox = lifted ? boxes.find((box) => box.id === lifted.id) : null;

  return (
    <>
      <ul
        ref={grid}
        aria-label="Your boxes"
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className="relative grid select-none auto-rows-[minmax(74px,1fr)] grid-cols-3 gap-2"
      >
        {boxes.map((box, index) => {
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
                    className={`h-full w-full cursor-grab touch-none rounded-xl border bg-surface active:cursor-grabbing ${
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

        {editing && boxes.length < MAX_BOXES ? (
          <li className="col-span-1">
            <button
              type="button"
              onClick={onAdd}
              className="flex h-full min-h-[74px] w-full flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-brand bg-brand-soft text-brand transition-colors active:brightness-[0.97]"
            >
              <span aria-hidden="true" className="text-[24px] font-semibold leading-none">+</span>
              <span className="text-[13px] font-bold">Add box</span>
            </button>
          </li>
        ) : null}
      </ul>

      {boxes.length === 0 && !editing ? (
        <p className="py-3 text-center text-[14px] text-ink-muted">
          No boxes. Tap Edit boxes to add one.
        </p>
      ) : null}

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
