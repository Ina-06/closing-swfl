"use client";

import { useSyncExternalStore } from "react";

/**
 * What the phone can actually show, once the keyboard is up.
 *
 * A bottom sheet is `position: fixed`, and fixed means fixed to the page as it
 * was before the keyboard appeared. The keyboard is then drawn on top of it, so
 * anything in the lower half is simply gone. `height` is what is left above the
 * keyboard; `inset` is how far a bottom-anchored sheet has to be lifted.
 *
 * One reading for the whole app, taken here and nowhere else. ui/KeyboardGuard
 * uses it to keep every field on every screen in view.
 *
 * Phones do not agree on how they say it. Most shrink `visualViewport`. Some
 * shrink the window with it, so the two still look equal: the window's height
 * from before the typing is remembered and measured against. And some, such as
 * the app opened from a link inside another app, say nothing at all: then a
 * keyboard of the usual size is assumed, because a sheet lifted a little too
 * far can be read and one under a keyboard cannot.
 */
export type Viewport = {
  /** Pixels of screen the keyboard has taken from the bottom. 0 when down. */
  inset: number;
  /** Usable height above the keyboard, or null if the browser will not say. */
  height: number | null;
};

/** Longer than any phone takes to slide its keyboard away. */
const KEYBOARD_GOING_MS = 700;
/** Long enough for a phone that is going to say its keyboard is up to have said so. */
const KEYBOARD_COMING_MS = 500;
/** Anything less is a browser bar coming or going, not a keyboard. */
export const KEYBOARD_MIN = 120;
/** A field focused this soon after a touch was focused by it, which brings the keyboard up. */
const TOUCH_MS = 1500;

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

const NOTHING: Viewport = { inset: 0, height: null };
let current: Viewport = NOTHING;
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

function start(): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};

  let goingUntil = 0;
  let recheck = 0;
  let touchedAt = -Infinity;
  let assumed = false;
  /** This phone has never once said its keyboard was up. */
  let silent = false;
  /** The window with no keyboard on it, and the width it was that tall at. */
  let rest = { width: window.innerWidth, height: window.innerHeight };

  const set = (inset: number, height: number) => {
    const next = { inset: Math.max(0, Math.round(inset)), height: Math.round(height) };
    // These events come in bursts. Only wake the screens when something moved.
    if (current.inset === next.inset && current.height === next.height) return;
    current = next;
    listeners.forEach((tell) => tell());
  };

  const read = () => {
    const typing = takesTyping(document.activeElement);
    if (!typing || rest.width !== window.innerWidth) {
      if (performance.now() >= goingUntil) {
        rest = { width: window.innerWidth, height: window.innerHeight };
      }
    }
    const whole = typing ? Math.max(rest.height, window.innerHeight) : window.innerHeight;
    // `offsetTop` is the part scrolled off the top. Zoomed in with two fingers,
    // both are smaller without any keyboard, so they are scaled back up.
    const seen = view.height * Math.max(1, view.scale);
    const inset = view.scale > 1.05 ? whole - seen : whole - (seen + view.offsetTop);
    // Still the old measurement, from before the keyboard started down.
    if (performance.now() < goingUntil && inset > 0) return;
    if (inset >= KEYBOARD_MIN) {
      silent = false;
      assumed = false;
    } else if (assumed && typing) {
      const usual = Math.max(window.screen.height * 0.36 * shrunkBy(), whole * 0.4);
      const guess = Math.min(usual, whole * 0.55);
      set(guess, whole - guess);
      return;
    }
    set(inset, seen);
  };

  const onTouch = () => {
    touchedAt = performance.now();
  };
  const onFocusOut = (event: FocusEvent) => {
    // On to the next field: the keyboard is staying.
    if (!takesTyping(event.target) || takesTyping(event.relatedTarget)) return;
    // iOS reports the keyboard gone only when it has finished sliding away.
    // Leaving the field is the first sign of it, so everything starts down on
    // that, alongside the keyboard, and what iOS says is checked afterwards.
    goingUntil = performance.now() + KEYBOARD_GOING_MS;
    assumed = false;
    if (current.inset !== 0) set(0, Math.max(rest.height, window.innerHeight));
    window.clearTimeout(recheck);
    recheck = window.setTimeout(read, KEYBOARD_GOING_MS + 20);
  };
  /** A field was focused, or the one already focused was tapped: the keyboard is on its way. */
  const coming = () => {
    goingUntil = 0;
    window.clearTimeout(recheck);
    const phone = Math.min(window.screen.width, window.screen.height) < 600;
    if (phone && performance.now() - touchedAt < TOUCH_MS) {
      if (silent) assumed = true;
      recheck = window.setTimeout(() => {
        if (current.inset >= KEYBOARD_MIN || !takesTyping(document.activeElement)) return;
        silent = true;
        assumed = true;
        read();
      }, KEYBOARD_COMING_MS);
    }
    read();
  };
  const onFocusIn = (event: FocusEvent) => {
    if (takesTyping(event.target)) coming();
  };
  // Put away with ✓ and the caret put back by the screen, a tap on the field
  // brings the keyboard up again without focusing anything.
  const onClick = (event: MouseEvent) => {
    if (current.inset >= KEYBOARD_MIN || !takesTyping(event.target)) return;
    if (event.target === document.activeElement) coming();
  };

  read();
  document.addEventListener("click", onClick);
  document.addEventListener("touchstart", onTouch, { capture: true, passive: true });
  document.addEventListener("touchend", onTouch, { capture: true, passive: true });
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("focusin", onFocusIn);
  window.addEventListener("resize", read);
  view.addEventListener("resize", read);
  // The keyboard coming up scrolls the visible part as well as resizing it, and
  // on iOS the two do not arrive together.
  view.addEventListener("scroll", read);

  return () => {
    window.clearTimeout(recheck);
    document.removeEventListener("click", onClick);
    document.removeEventListener("touchstart", onTouch, { capture: true });
    document.removeEventListener("touchend", onTouch, { capture: true });
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("focusin", onFocusIn);
    window.removeEventListener("resize", read);
    view.removeEventListener("resize", read);
    view.removeEventListener("scroll", read);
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
