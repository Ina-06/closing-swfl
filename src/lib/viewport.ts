"use client";

import { useSyncExternalStore } from "react";

/**
 * What the phone can actually show, once the keyboard is up.
 *
 * The layouts ask the phone to shrink the page to above its keyboard
 * (`interactiveWidget`), and then there is nothing to do here. iPhones before
 * iOS 27.3 do not know that one: the keyboard is drawn over the page, over the
 * lower half of any bottom sheet, and sometimes the page is slid up as well.
 *
 * So nothing is assumed. The bottom of the screen as `position: fixed` sees it
 * is measured, against the bottom of what can be seen; the gap between the two
 * is how far a sheet must be lifted, and it is 0 wherever the phone has already
 * done the work. Lifting on top of that once threw the sheet off the screen.
 *
 * One reading for the whole app. ui/KeyboardGuard keeps every field in view with it.
 */
export type Viewport = {
  /** The keyboard is up. */
  up: boolean;
  /** How far something fixed to the bottom has to be lifted to clear it. */
  inset: number;
  /** Usable height above the keyboard, or null if the browser will not say. */
  height: number | null;
};

/** Longer than any phone takes to slide its keyboard away. */
const KEYBOARD_GOING_MS = 700;
/**
 * iOS goes on sliding the page after it has said the keyboard is up, and does
 * not always say where it stopped. So it is measured every frame for this long,
 * and believed once it has held still: one move of the sheet, to the right place.
 */
const SLIDING_MS = 1200;
const STILL_MS = 80;
/** Anything less is a browser bar coming or going, not a keyboard. */
const KEYBOARD_MIN = 120;

const NO_KEYBOARD =
  "[type=checkbox], [type=radio], [type=file], [type=range], [type=color], [type=date], [type=time], [type=button], [type=submit]";

/** Something the keyboard comes up for. */
export function takesTyping(target: EventTarget | null): target is HTMLElement {
  return (
    target instanceof HTMLElement &&
    target.matches("input, textarea, [contenteditable]") &&
    !target.matches(NO_KEYBOARD)
  );
}

/**
 * How much smaller than life the page is drawn: 1, unless it was laid out for a
 * laptop and shrunk to fit a phone. A keyboard takes that much more of it.
 */
export function shrunkBy(): number {
  const { width, height } = window.screen;
  const sideways = window.innerWidth > window.innerHeight;
  const across = sideways ? Math.max(width, height) : Math.min(width, height);
  return Math.max(1, window.innerWidth / Math.max(1, across));
}

const NOTHING: Viewport = { up: false, inset: 0, height: null };
let current: Viewport = NOTHING;
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

function start(): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};

  let goingUntil = 0;
  let recheck = 0;
  /** The window with no keyboard on it, and the width it was that tall at. */
  let rest = { width: window.innerWidth, height: window.innerHeight };

  /** Nothing to see: only where the bottom is for anything `fixed` to it. */
  const floor = document.createElement("div");
  floor.style.cssText = "position:fixed;bottom:0;left:0;width:0;height:0;visibility:hidden";
  document.body.append(floor);

  const set = (next: Viewport) => {
    // These events come in bursts. Only wake the screens when something moved.
    if (
      current.up === next.up &&
      current.inset === next.inset &&
      current.height === next.height
    ) {
      return;
    }
    current = next;
    listeners.forEach((tell) => tell());
  };

  const measured = (): Viewport | null => {
    const typing = takesTyping(document.activeElement);
    const going = performance.now() < goingUntil;
    if ((!typing && !going) || rest.width !== window.innerWidth) {
      rest = { width: window.innerWidth, height: window.innerHeight };
    }
    // Zoomed in with two fingers it is smaller without any keyboard.
    const seen = view.height * Math.max(1, view.scale);
    const up = typing && rest.height - seen >= KEYBOARD_MIN;
    // Still the old measurement, from before the keyboard started down.
    if (going && rest.height - seen >= KEYBOARD_MIN) return null;
    const gap = floor.getBoundingClientRect().bottom - (view.offsetTop + seen);
    return { up, inset: up ? Math.max(0, Math.round(gap)) : 0, height: Math.round(seen) };
  };

  let frame = 0;
  let followUntil = 0;
  let stillSince = 0;
  let last = "";
  const follow = () => {
    frame = 0;
    const now = performance.now();
    const next = measured();
    const key = JSON.stringify(next);
    if (key !== last) {
      last = key;
      stillSince = now;
    }
    // The phone made the room itself (the flag), so nothing slides: no waiting.
    const madeRoom = rest.height - window.innerHeight >= KEYBOARD_MIN;
    if (next && (madeRoom || now - stillSince >= STILL_MS)) set(next);
    if (now < followUntil && takesTyping(document.activeElement)) {
      frame = requestAnimationFrame(follow);
    }
  };
  const read = () => {
    if (takesTyping(document.activeElement)) {
      followUntil = performance.now() + SLIDING_MS;
      frame ||= requestAnimationFrame(follow);
      return;
    }
    const next = measured();
    if (next) set(next);
  };

  const onFocusOut = (event: FocusEvent) => {
    // On to the next field: the keyboard is staying.
    if (!takesTyping(event.target) || takesTyping(event.relatedTarget)) return;
    // iOS reports the keyboard gone only when it has finished sliding away.
    // Leaving the field is the first sign of it, so everything starts down on
    // that, alongside the keyboard, and what iOS says is checked afterwards.
    goingUntil = performance.now() + KEYBOARD_GOING_MS;
    if (current.up) set({ up: false, inset: 0, height: rest.height });
    window.clearTimeout(recheck);
    recheck = window.setTimeout(read, KEYBOARD_GOING_MS + 20);
  };
  const onFocusIn = (event: FocusEvent) => {
    if (!takesTyping(event.target)) return;
    goingUntil = 0;
    window.clearTimeout(recheck);
    read();
  };

  read();
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("focusin", onFocusIn);
  window.addEventListener("resize", read);
  window.addEventListener("scroll", read, { passive: true });
  view.addEventListener("resize", read);
  // The keyboard coming up scrolls the visible part as well as resizing it, and
  // on iOS the two do not arrive together.
  view.addEventListener("scroll", read);

  return () => {
    window.clearTimeout(recheck);
    cancelAnimationFrame(frame);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("resize", read);
    window.removeEventListener("scroll", read);
    view.removeEventListener("resize", read);
    view.removeEventListener("scroll", read);
    floor.remove();
    current = NOTHING;
  };
}

/** Told each time the keyboard comes, goes or changes size. */
export function watchViewport(tell: () => void): () => void {
  listeners.add(tell);
  stop ??= start();
  return () => {
    listeners.delete(tell);
    if (listeners.size === 0) {
      stop?.();
      stop = null;
    }
  };
}

export const readViewport = () => current;

export function useViewport(): Viewport {
  return useSyncExternalStore(watchViewport, readViewport, () => NOTHING);
}
