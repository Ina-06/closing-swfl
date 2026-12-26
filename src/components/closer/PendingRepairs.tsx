"use client";

import { CodeChip } from "@/components/ui/CodeChip";
import { useOpenRepairs } from "@/lib/db/repairs";
import { byNewest, splitCode } from "@/lib/repairs";
import type { VanRecord } from "@/lib/types";
import { vanKey, vansOfTitle } from "@/lib/vans";

/** "RT.112 (XL) - No fuel" without the van: it is the one in the box above. */
const fault = (job: string) =>
  job.replace(/^\S*\d\S*(?:\s*\([^)]*\))?\s+-\s+(?=\S)/, "");

/**
 * What Fleet still has to fix on this van, right above where the closer writes
 * what is wrong with it, so he does not write up a fault they already have.
 *
 * Nothing at all when there is nothing pending.
 */
export function PendingRepairs({
  van,
  lookupVan,
}: {
  van: string;
  lookupVan: (written: string) => VanRecord | null;
}) {
  const tasks = useOpenRepairs();
  const record = lookupVan(van);
  const key = vanKey(van);
  const pending = tasks
    .filter((task) =>
      record
        ? lookupVan(task.title)?.id === record.id
        : vansOfTitle(task.title).some((written) => vanKey(written) === key),
    )
    .sort(byNewest);
  if (pending.length === 0) return null;

  return (
    <section
      aria-label={`Repairs still pending on ${van}`}
      className="animate-fade mt-3 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-3"
    >
      <h4 className="text-[13px] font-bold leading-snug text-warn">
        {pending.length === 1 ? "1 repair" : `${pending.length} repairs`} still pending on this van
      </h4>
      <ul className="mt-1.5 space-y-1.5">
        {pending.map((task) => {
          const { code, rest } = splitCode(task.title);
          return (
            <li key={task.id} className="flex items-start gap-2 text-[15px] leading-snug text-ink">
              {code ? <CodeChip code={code} /> : null}
              <span className="min-w-0 whitespace-pre-wrap break-words">{fault(rest)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
