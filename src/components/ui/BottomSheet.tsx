"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { lockScroll } from "@/lib/scrollLock";
import { useViewport } from "@/lib/viewport";

/**
 * The frame every bottom sheet in the app has: handle, title, close button,
 * and a panel that keeps clear of the phone's keyboard. TaskSheet
 * drew it itself before this existed; new ones start here.
 */
export function BottomSheet({
  title,
  hint,
  onClose,
  children,
}: {
  title: string;
  hint?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Taken here, so a sheet this one is over does not close with it.
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    const unlockScroll = lockScroll();
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      unlockScroll();
    };
  }, [onClose]);

  const viewport = useViewport();
  const panelStyle =
    viewport.height === null
      ? undefined
      : {
          bottom: viewport.inset,
          maxHeight:
            viewport.inset > 0 ? viewport.height - 8 : Math.round(viewport.height * 0.9),
        };

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/45"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={panelStyle}
        className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[90dvh] flex-col overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-safe"
      >
        <div className="mx-auto w-full max-w-lg px-4 pb-6 pt-2.5">
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 rounded-full bg-line-strong"
          />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[20px] font-bold leading-tight tracking-tight">{title}</h2>
              {hint ? (
                <p className="mt-1 text-[13px] leading-snug text-ink-muted">{hint}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-sunken active:bg-sunken"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="size-5"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
