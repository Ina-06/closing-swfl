"use client";

import { useCallback, useEffect, useState } from "react";

const MAX_ZOOM = 6;
const TAP_ZOOM = 2.5;
type Place = { zoom: number; x: number; y: number };
const WHOLE: Place = { zoom: 1, x: 0, y: 0 };

/**
 * One zoom shared by two pictures side by side. Pinch, drag, double-tap or
 * use the wheel on either, and both follow.
 *
 * Every `data-pane` inside the bound element is the same size, so a point in
 * one is the same point in the other.
 */
export function useCompareZoom() {
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [place, setPlace] = useState<Place>(WHOLE);
  const reset = useCallback(() => setPlace(WHOLE), []);

  useEffect(() => {
    if (!box) return;
    const fingers = new Map<number, { x: number; y: number }>();
    let pane: DOMRect | null = null;
    let lastTap = { at: 0, x: 0, y: 0 };
    let moved = false;

    /** Never past the edge of the picture's own frame. */
    const hold = ({ zoom, x, y }: Place, size: DOMRect): Place => {
      const spareX = (size.width * (zoom - 1)) / 2;
      const spareY = (size.height * (zoom - 1)) / 2;
      const within = (value: number, spare: number) => Math.min(spare, Math.max(-spare, value));
      return { zoom, x: within(x, spareX), y: within(y, spareY) };
    };
    /** Zoom about a point, keeping what is under it where it is. */
    const about = (was: Place, zoom: number, point: { x: number; y: number }, size: DOMRect) => {
      const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
      const px = point.x - size.left - size.width / 2;
      const py = point.y - size.top - size.height / 2;
      const by = next / was.zoom;
      return hold({ zoom: next, x: px - (px - was.x) * by, y: py - (py - was.y) * by }, size);
    };
    const paneAt = (target: EventTarget | null) =>
      (target as Element | null)?.closest?.("[data-pane]")?.getBoundingClientRect() ?? null;
    const middle = () => {
      const all = [...fingers.values()];
      return {
        x: all.reduce((sum, one) => sum + one.x, 0) / all.length,
        y: all.reduce((sum, one) => sum + one.y, 0) / all.length,
        spread: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0,
      };
    };

    const onDown = (event: PointerEvent) => {
      if (fingers.size === 0) {
        pane = paneAt(event.target);
        moved = false;
      }
      if (!pane || fingers.size === 2) return;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (fingers.size > 1) moved = true;
      box.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      const size = pane;
      const finger = fingers.get(event.pointerId);
      if (!finger || !size) return;
      const from = middle();
      if (Math.hypot(event.clientX - finger.x, event.clientY - finger.y) > 3) moved = true;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const to = middle();
      setPlace((was) => {
        const dragged = { ...was, x: was.x + to.x - from.x, y: was.y + to.y - from.y };
        return from.spread > 0 && to.spread > 0
          ? about(dragged, (was.zoom * to.spread) / from.spread, to, size)
          : hold(dragged, size);
      });
    };
    const onUp = (event: PointerEvent) => {
      const size = pane;
      if (!fingers.delete(event.pointerId) || !size || fingers.size > 0 || moved) return;
      const tap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
      const twice = tap.at - lastTap.at < 300 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 30;
      lastTap = twice ? { at: 0, x: 0, y: 0 } : tap;
      if (twice) setPlace((was) => (was.zoom > 1.2 ? WHOLE : about(was, TAP_ZOOM, tap, size)));
    };
    const onCancel = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
    };
    const onWheel = (event: WheelEvent) => {
      const size = paneAt(event.target);
      if (!size) return;
      event.preventDefault();
      setPlace((was) => about(was, was.zoom * Math.exp(-event.deltaY / 300), { x: event.clientX, y: event.clientY }, size));
    };

    box.addEventListener("pointerdown", onDown);
    box.addEventListener("pointermove", onMove);
    box.addEventListener("pointerup", onUp);
    box.addEventListener("pointercancel", onCancel);
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      box.removeEventListener("pointerdown", onDown);
      box.removeEventListener("pointermove", onMove);
      box.removeEventListener("pointerup", onUp);
      box.removeEventListener("pointercancel", onCancel);
      box.removeEventListener("wheel", onWheel);
    };
  }, [box]);

  return {
    bind: setBox,
    reset,
    zoomed: place.zoom > 1.01,
    style: { transform: `translate(${place.x}px, ${place.y}px) scale(${place.zoom})` },
  };
}
