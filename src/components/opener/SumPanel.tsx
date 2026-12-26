"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useSum } from "@/lib/db/sum";
import { isProse, isSubhead } from "@/lib/sum";

const POINTS_MAX = 2000;

/**
 * SUM — the Stand Up Meeting. This morning's own talking points on top, then
 * the sections as Settings has them.
 *
 * Long, so it scrolls inside its own box rather than pushing the launch list
 * off the screen, and every line wraps — nothing on a phone is cut off.
 */
export function SumPanel({
  id,
  points,
  onSavePoints,
}: {
  id: string;
  /** Null until the opening has been read. */
  points: string | null;
  onSavePoints: (text: string) => void;
}) {
  const { sections } = useSum();
  return (
    <section
      id={id}
      aria-label="SUM — Stand Up Meeting"
      className="overflow-hidden rounded-xl border border-brand-line bg-surface"
    >
      <header className="border-b border-brand-line bg-brand-soft px-4 py-2.5">
        <h2 className="text-[15px] font-bold text-ink">
          SUM <span className="font-semibold text-brand">Stand Up Meeting</span>
        </h2>
      </header>
      <div
        tabIndex={0}
        className="max-h-[60dvh] overflow-y-auto overscroll-contain px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
      >
        <div className="space-y-4">
          <TalkingPoints saved={points} onSave={onSavePoints} />
          {sections.map((section) => (
            <article key={section.id}>
              <h3 className="text-[12px] font-bold uppercase tracking-[0.1em] text-brand">
                {section.title}
                {section.topic ? (
                  <span className="ml-1.5 normal-case tracking-normal text-ink-muted">
                    ({section.topic})
                  </span>
                ) : null}
              </h3>
              {isProse(section) ? (
                <p className="mt-1.5 break-words text-[16px] leading-relaxed text-ink">
                  {section.lines[0]}
                </p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {section.lines.map((line, index) =>
                    isSubhead(line) ? (
                      <li key={index} className="pt-1 text-[14px] font-semibold text-ink-muted">
                        {line}
                      </li>
                    ) : (
                      <li
                        key={index}
                        className="break-words rounded-lg bg-sunken/60 px-3 py-2 text-[16px] leading-snug text-ink"
                      >
                        {line}
                      </li>
                    ),
                  )}
                </ul>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/** What the opener wants to bring up this morning. Gone with the day. */
function TalkingPoints({
  saved,
  onSave,
}: {
  saved: string | null;
  onSave: (text: string) => void;
}) {
  const [draft, setDraft] = useState(saved ?? "");
  const [seen, setSeen] = useState(saved);
  const [clearing, setClearing] = useState(false);
  // Another phone's change comes in, unless something is being typed here.
  if (seen !== saved) {
    if (draft === (seen ?? "")) setDraft(saved ?? "");
    setSeen(saved);
    setClearing(false);
  }
  const dirty = draft.trim() !== (saved ?? "");

  return (
    <div>
      <label
        htmlFor="talking-points"
        className="text-[12px] font-bold uppercase tracking-[0.1em] text-brand"
      >
        Today&rsquo;s talking points
      </label>
      <textarea
        id="talking-points"
        value={draft}
        disabled={saved === null}
        onChange={(event) => setDraft(event.target.value)}
        rows={Math.min(8, Math.max(2, draft.split("\n").length))}
        maxLength={POINTS_MAX}
        placeholder="Anything to talk about this morning"
        className="mt-1.5 block w-full resize-y rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />
      {dirty ? (
        <div className="mt-2 flex gap-2">
          <Button variant="primary" className="min-h-11" onClick={() => onSave(draft)}>
            Save
          </Button>
          <Button className="min-h-11" onClick={() => setDraft(saved ?? "")}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="mt-2 flex min-h-11 items-center justify-between gap-3">
          <p className="text-[13px] leading-snug text-ink-muted">
            {clearing ? "Clear these for everyone?" : "Clears itself for tomorrow."}
          </p>
          {!saved ? null : clearing ? (
            <div className="flex shrink-0 gap-2">
              <Button variant="primary" className="min-h-11" onClick={() => onSave("")}>
                Clear
              </Button>
              <Button className="min-h-11" onClick={() => setClearing(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <Button className="min-h-11 shrink-0" onClick={() => setClearing(true)}>
              Clear
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
