"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button, buttonClass } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { TickBox } from "@/components/ui/TickBox";

export type ShareItem = { id: string; text: string };

/**
 * A list of jobs sent to somebody as plain text, with the ones not meant for
 * them unticked first.
 *
 * WhatsApp and Text message are links and not the phone's share menu, which
 * the closer's Home Screen app has never opened. Copy is for anywhere else.
 */
export function ShareSheet({
  title,
  heading,
  items,
  onClose,
}: {
  title: string;
  /** The first line of the message. */
  heading: string;
  items: readonly ShareItem[];
  onClose: () => void;
}) {
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const picked = items.filter((item) => !left.has(item.id));
  const text = [heading, "", ...picked.map((item) => `• ${item.text}`)].join("\n");
  const encoded = encodeURIComponent(text);
  const none = picked.length === 0;

  function toggle(id: string) {
    setCopied(false);
    setLeft((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function copy() {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <BottomSheet title={title} hint="Untick anything you don’t want to send." onClose={onClose}>
      <div className="mt-4 flex min-h-10 items-center justify-between gap-3">
        <p className="tnum text-[13px] font-semibold text-ink-muted" aria-live="polite">
          {picked.length} of {items.length} picked
        </p>
        <Button
          variant="ghost"
          onClick={() => {
            setCopied(false);
            setLeft(none ? new Set() : new Set(items.map((item) => item.id)));
          }}
        >
          {none ? "Tick all" : "Untick all"}
        </Button>
      </div>

      <ul className="mt-1 max-h-[42dvh] divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line">
        {items.map((item) => {
          const on = !left.has(item.id);
          return (
            <li key={item.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(item.id)}
                className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-sunken"
              >
                <TickBox on={on} />
                <span
                  className={`min-w-0 flex-1 whitespace-pre-wrap break-words text-[15px] leading-snug ${on ? "text-ink" : "text-ink-faint"}`}
                >
                  {item.text}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {failed ? (
        <div className="mt-3">
          <ErrorNote>This browser would not copy that. Use WhatsApp or Text message.</ErrorNote>
        </div>
      ) : null}

      <div className={`mt-4 grid grid-cols-2 gap-2 ${none ? "pointer-events-none opacity-55" : ""}`}>
        <a
          href={none ? undefined : `https://wa.me/?text=${encoded}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={none}
          className={buttonClass("primary", "lg", "col-span-2 min-h-14 text-[16px]")}
        >
          Send on WhatsApp
        </a>
        <a
          href={none ? undefined : `sms:?&body=${encoded}`}
          aria-disabled={none}
          className={buttonClass("secondary", "lg")}
        >
          Text message
        </a>
        <Button size="lg" disabled={none} onClick={() => void copy()}>
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </BottomSheet>
  );
}
