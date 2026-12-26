"use client";

import { useEffect, useRef } from "react";

const HOLD_MS = 500;
/** Further than this and the finger is scrolling, not holding. */
const SLACK_PX = 10;

/**
 * Press and hold, with a finger or a mouse, spread onto the element held.
 *
 * The click that follows letting go is swallowed, so holding a row never also
 * does what tapping it does. Nothing happens while `onHold` is undefined.
 */
export function useLongPress(onHold: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const held = useRef(false);

  const stop = () => clearTimeout(timer.current);
  useEffect(() => () => clearTimeout(timer.current), []);

  return {
    onPointerDown(event: React.PointerEvent) {
      held.current = false;
      stop();
      if (!onHold || event.button !== 0 || !event.isPrimary) return;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => {
        held.current = true;
        onHold();
      }, HOLD_MS);
    },
    onPointerMove(event: React.PointerEvent) {
      const { x, y } = start.current;
      if (Math.hypot(event.clientX - x, event.clientY - y) > SLACK_PX) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onClickCapture(event: React.MouseEvent) {
      if (!held.current) return;
      held.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
