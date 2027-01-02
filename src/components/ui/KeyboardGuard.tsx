"use client";

import { useEffect } from "react";
import { readViewport, shrunkBy, takesTyping, watchViewport } from "@/lib/viewport";

/**
 * Keeps whatever is being typed in clear of the phone's keyboard, on every
 * screen. Mounted once in each root layout; a new field needs nothing of its own.
 *
 * - A search bar goes to the top of the screen, or of its sheet, so what it
 *   finds has all the room under it. Any `type="search"` or `role="combobox"`
 *   is one; a search that is neither says so with `data-finds`.
 * - Any other field is brought wholly into view, and a box of several lines
 *   grows until all of them show.
 * - Bottom sheets are lifted onto the keyboard by globals.css, from the sizes
 *   written on <html> here.
 *
 * local-testing/keyboard.test.cjs taps every field in the app to prove it.
 */

const FINDS = "[type=search], [role=combobox], [data-finds]";
const GAP = 10;
/** iOS floats a bar with ∧ ∨ ✓ just above its keyboard, over the page, and does not count it. */
const IOS_BAR = 60;

function onIos(): boolean {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

/** The element this one scrolls in. Null is the page itself. */
function scrollerOf(field: HTMLElement): { box: HTMLElement | null; fixed: boolean } {
  for (let el = field.parentElement; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (/auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
      return { box: el, fixed: false };
    }
    if (style.position === "fixed") return { box: null, fixed: true };
  }
  return { box: null, fixed: false };
}

/** How far down the page's own stuck header comes. */
function stuckHeader(field: HTMLElement): number {
  let bottom = 0;
  for (const el of document.querySelectorAll<HTMLElement>("header, .top-below-header")) {
    const style = getComputedStyle(el);
    if (style.position !== "sticky" || el.contains(field)) continue;
    if (!(el.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    bottom = Math.max(bottom, (parseFloat(style.top) || 0) + el.offsetHeight);
  }
  return bottom;
}

/**
 * As tall as what is in it, up to the room there is. Past that the text scrolls
 * inside the box, without taking the sheet along once it reaches an end.
 */
function showEveryLine(field: HTMLElement, room: number) {
  if (!(field instanceof HTMLTextAreaElement)) return;
  const edges = field.offsetHeight - field.clientHeight;
  const all = field.scrollHeight + edges;
  // One the browser sizes by itself (.fits-keyboard) needs no height from here.
  const sizesItself = getComputedStyle(field).getPropertyValue("field-sizing") === "content";
  if (!sizesItself && field.scrollHeight > field.clientHeight + 1 && field.offsetHeight < room) {
    field.style.height = `${Math.min(all, room)}px`;
  } else if (!sizesItself && field.style.height && field.offsetHeight > room) {
    field.style.height = `${room}px`;
  }
  field.style.overscrollBehavior = field.scrollHeight > field.clientHeight + 1 ? "contain" : "";
}

export function KeyboardGuard() {
  useEffect(() => {
    const root = document.documentElement;
    const ios = onIos();
    const barNow = () => (ios ? Math.round(IOS_BAR * shrunkBy()) : 0);
    let frame = 0;
    let settle = 0;
    let was = 0;

    const reveal = () => {
      const field = document.activeElement;
      const { up, height } = readViewport();
      if (!takesTyping(field) || height === null || !up) return;

      const visibleTop = window.visualViewport?.offsetTop ?? 0;
      const finds = field.matches(FINDS);
      const { box, fixed } = scrollerOf(field);
      const frameBox = box?.getBoundingClientRect();
      const top = Math.max(visibleTop, frameBox ? frameBox.top : fixed ? 0 : stuckHeader(field));
      const bottom = Math.min(visibleTop + height, frameBox?.bottom ?? Infinity) - barNow();
      showEveryLine(field, bottom - top - 2 * GAP);

      const at = (field.closest("[data-name-box]") ?? field).getBoundingClientRect();
      let by = 0;
      if (finds || at.height > bottom - top - 2 * GAP) by = at.top - top - GAP;
      else if (at.bottom > bottom - GAP) by = at.bottom - bottom + GAP;
      else if (at.top < top + GAP) by = at.top - top - GAP;
      if (Math.abs(by) < 2) return;
      if (box) box.scrollTop += by;
      else if (!fixed) window.scrollBy(0, by);
    };

    /** After the screen has drawn what was just typed, and again once sheets have stopped moving. */
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
      window.clearTimeout(settle);
      settle = window.setTimeout(reveal, 320);
    };

    const measure = () => {
      const { up, inset, height } = readViewport();
      const field = document.activeElement;
      if (height === null || !up || !takesTyping(field)) {
        root.removeAttribute("data-keyboard");
        was = 0;
        return;
      }
      root.style.setProperty("--keyboard", `${inset}px`);
      root.style.setProperty("--keyboard-room", `${height}px`);
      root.style.setProperty("--keyboard-bar", `${barNow()}px`);
      root.setAttribute("data-keyboard", field.matches(FINDS) ? "finds" : "writes");
      // Room under a short page, so its last field can still come up. Not under
      // a sheet, whose page is being held still.
      if (!field.closest("[role=dialog]")) root.setAttribute("data-keyboard-page", "");
      // Scrolling about with the keyboard up is his business: only its coming,
      // or changing size, brings the field back.
      if (height !== was) soon();
      was = height;
    };

    /** The extra room goes once the keyboard has, sliding the page back rather than dropping it. */
    let leave = 0;
    const onFocusOut = (event: FocusEvent) => {
      if (!takesTyping(event.target) || takesTyping(event.relatedTarget)) return;
      window.clearTimeout(leave);
      leave = window.setTimeout(() => {
        if (!root.hasAttribute("data-keyboard-page")) return;
        const spare = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
        const end = Math.max(0, root.scrollHeight - spare - window.innerHeight);
        const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const over = window.scrollY > end;
        if (over) window.scrollTo({ top: end, behavior: calm ? "auto" : "smooth" });
        leave = window.setTimeout(
          () => root.removeAttribute("data-keyboard-page"),
          over && !calm ? 450 : 0,
        );
      }, 400);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!takesTyping(event.target)) return;
      window.clearTimeout(leave);
      measure();
      soon();
    };
    const onInput = (event: Event) => {
      if (takesTyping(event.target)) soon();
    };

    const unwatch = watchViewport(measure);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("input", onInput);
    return () => {
      unwatch();
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
      window.clearTimeout(leave);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("input", onInput);
      root.removeAttribute("data-keyboard");
      root.removeAttribute("data-keyboard-page");
    };
  }, []);

  return null;
}
