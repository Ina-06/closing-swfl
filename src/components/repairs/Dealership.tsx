"use client";

import { useState } from "react";
import { BackSheet, EditVisitSheet } from "@/components/repairs/DealershipSheet";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { Fold } from "@/components/ui/Fold";
import { SearchClear } from "@/components/ui/SearchClear";
import { stationDateLabel, stationTimeLabel } from "@/lib/constants";
import { WORKSHOP_MAX, daysAway, matchesVisit, splitVisits } from "@/lib/dealership";
import {
  addPerson,
  addWorkshop,
  bringBack,
  editVisit,
  removeVisit,
  removeWorkshop,
  setWorkshopCode,
  useDealershipVisits,
  useWorkshops,
  type Workshop,
} from "@/lib/db/dealership";
import { MT_CODE, tidyCode, VAN_PREFIXES } from "@/lib/repairs";
import type { DealershipVisit, VanRecord } from "@/lib/types";

/**
 * Vans away at a dealership or workshop, and everywhere each has been.
 *
 * One card a van, there until somebody fills in when it came back. That ticks
 * it off, frees the van for the opening again and drops the visit into the
 * history underneath. Vans are sent from the Status tab, with + Workshops.
 */
export function Dealership({
  vans,
  canMove,
  canManage,
  uid,
  onError,
}: {
  vans: readonly VanRecord[];
  /** May bring a van back and correct a visit: the Fleet login and the closer. */
  canMove: boolean;
  /** May change the workshops in the dropdown: the Fleet login only. */
  canManage: boolean;
  uid: string;
  onError: (message: string | null) => void;
}) {
  const { visits, loading, error } = useDealershipVisits();
  const workshops = useWorkshops();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<{ visit: DealershipVisit; as: "back" | "edit" } | null>(null);

  const vanOf = (visit: DealershipVisit) => vans.find((van) => van.id === visit.vanId) ?? null;
  const { away, back } = splitVisits(visits.filter((visit) => matchesVisit(visit, query)));

  function run(what: string, write: Promise<unknown>) {
    setOpen(null);
    onError(null);
    write.catch((err: unknown) =>
      onError(err instanceof Error ? `${what}: ${err.message}` : `${what} did not save.`),
    );
  }

  if (loading) {
    return (
      <div
        className="h-48 animate-pulse rounded-xl border border-line bg-surface"
        aria-busy="true"
        aria-label="Loading the workshop visits"
      />
    );
  }

  return (
    <section aria-label="Workshops" className="space-y-4">
      {canManage ? (
        <div key={workshops.loading ? "loading" : "ready"} className="space-y-4">
          <CodeList
            label="Workshops"
            startsOpen
            words={{
              name: "Workshop name",
              code: "Abbreviation",
              example: "EC",
              hint: "Add an abbreviation only if you give repairs to them. It goes in front of the repair.",
            }}
            list={workshops.list}
            taken={[...workshops.list, ...workshops.people]}
            onAdd={(name, code) => run("Adding that workshop", addWorkshop(name, code, uid))}
            onCode={(name, code) => run("That abbreviation", setWorkshopCode(name, code, uid))}
            onRemove={(name) => run("Removing that workshop", removeWorkshop(name, uid))}
          />
          <CodeList
            label="People"
            codeNeeded
            words={{
              name: "Full name",
              code: "Initials",
              example: "JN",
              hint: "Repairs can be given to them. Vans can’t be sent to them.",
            }}
            list={workshops.people}
            taken={[...workshops.list, ...workshops.people]}
            onAdd={(name, code) => run("Adding that person", addPerson(name, code, uid))}
            onCode={(name, code) => run("Those initials", setWorkshopCode(name, code, uid))}
            onRemove={(name) => run("Removing that person", removeWorkshop(name, uid))}
          />
        </div>
      ) : null}

      {error ? (
        <ErrorNote>
          Could not read the workshop visits: {error}. If this says permission denied, the
          Firestore rules may not be published yet.
        </ErrorNote>
      ) : null}

      {visits.length > 0 ? (
        <div className="relative">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a van, workshop or PO"
            aria-label="Search the workshop visits"
            autoComplete="off"
            spellCheck={false}
            className="min-h-11 w-full rounded-xl border border-line-strong bg-surface px-3.5 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-caution md:text-[14px]"
          />
          <SearchClear show={query !== ""} onClear={() => setQuery("")} />
        </div>
      ) : null}

      {away.length > 0 ? (
        <ul aria-label="At a workshop now" className="grid gap-3 lg:grid-cols-2">
          {away.map((visit) => {
            const van = vanOf(visit);
            const issue = van ? van.issue : visit.issue;
            return (
              <li key={visit.id} className="flex flex-col rounded-xl border border-line bg-surface p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="tnum break-words font-mono text-[17px] font-bold leading-tight text-ink">
                      {van?.van ?? visit.van}
                    </h3>
                    <p className="mt-1 break-words text-[15px] font-semibold leading-snug text-ink">
                      {visit.workshop}
                    </p>
                  </div>
                  {visit.outAt ? (
                    <span className="tnum shrink-0 text-[13px] font-semibold text-ink-muted">
                      {awayFor(visit.outAt.toDate())}
                    </span>
                  ) : null}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5">
                  <Fact label="Out">{visit.outAt ? <When at={visit.outAt.toDate()} /> : "—"}</Fact>
                  <Fact label="PO number">
                    {visit.po ? <span className="tnum break-all font-mono">{visit.po}</span> : "Not yet"}
                  </Fact>
                  {issue ? (
                    <Fact label="Issue" wide>
                      {issue}
                    </Fact>
                  ) : null}
                </dl>
                {canMove ? (
                  <div className="mt-auto flex gap-2 pt-4">
                    <Button
                      variant="arrived"
                      size="lg"
                      className="flex-1"
                      onClick={() => setOpen({ visit, as: "back" })}
                      aria-label={`Mark ${visit.van} as back`}
                    >
                      Mark as back
                    </Button>
                    <Button
                      size="lg"
                      onClick={() => setOpen({ visit, as: "edit" })}
                      aria-label={`Edit ${visit.van}’s visit`}
                    >
                      Edit
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : query.trim() === "" ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-10 text-center">
          <p className="text-[15px] font-semibold text-ink-muted">No vans at a workshop</p>
          {canMove ? (
            <p className="mt-1.5 text-[13px] text-ink-faint">
              Send one from the Status tab with + Workshops.
            </p>
          ) : null}
        </div>
      ) : back.length === 0 ? (
        <p className="py-10 text-center text-[14px] text-ink-muted">
          Nothing matches “{query.trim()}”
        </p>
      ) : null}

      {back.length > 0 ? (
        <section className="space-y-2 pt-2">
          <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
            History · {back.length}
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {back.map((visit) => (
              <li key={visit.id} className="flex items-start gap-3 px-3.5 py-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-arrived text-ink-inverse"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="size-3">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1 text-[14px] leading-snug text-ink-muted">
                  <p className="text-[15px] text-ink">
                    <span className="tnum font-mono font-bold">{visit.van}</span>
                    <span className="font-semibold"> · {visit.workshop}</span>
                  </p>
                  <p className="tnum mt-1">
                    {visit.outAt ? <When at={visit.outAt.toDate()} /> : "—"} to{" "}
                    {visit.inAt ? <When at={visit.inAt.toDate()} /> : "—"}
                    {visit.outAt && visit.inAt
                      ? ` · ${daysAway(visit.outAt.toDate(), visit.inAt.toDate())}`
                      : ""}
                  </p>
                  <p className="mt-0.5">
                    {visit.po ? (
                      <>
                        PO <span className="tnum break-all font-mono text-ink">{visit.po}</span>
                      </>
                    ) : (
                      "No PO number yet"
                    )}
                  </p>
                  {visit.issue ? (
                    <p className="mt-0.5 break-words">
                      {visit.resolved ? "Resolved" : "Not resolved"}:{" "}
                      <span className="text-ink">{visit.issue}</span>
                    </p>
                  ) : null}
                </div>
                {canMove ? (
                  <Button
                    onClick={() => setOpen({ visit, as: "edit" })}
                    aria-label={`Edit ${visit.van}’s visit`}
                  >
                    {visit.po ? "Edit" : "Add PO"}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {open?.as === "back" ? (
        <BackSheet
          key={open.visit.id}
          visit={open.visit}
          issue={vanOf(open.visit)?.issue ?? ""}
          onBack={(draft) =>
            run(`${open.visit.van}`, bringBack(open.visit, vanOf(open.visit), draft, uid))
          }
          onClose={() => setOpen(null)}
        />
      ) : open?.as === "edit" ? (
        <EditVisitSheet
          key={open.visit.id}
          visit={open.visit}
          workshops={workshops.names}
          onSave={(draft) => run("That change", editVisit(open.visit.id, draft, uid))}
          onRemove={
            open.visit.inAt
              ? undefined
              : () => run("Removing that visit", removeVisit(open.visit, vanOf(open.visit), uid))
          }
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

function awayFor(out: Date): string {
  const days = daysAway(out, new Date());
  return days === "same day" ? "Out today" : `Out ${days}`;
}

/** "Thu 24 Dec, 2:10 PM", with the year only when it is not this one. */
function When({ at }: { at: Date }) {
  const day = stationDateLabel(at);
  const year = stationDateLabel().slice(-4);
  return (
    <>
      {day.endsWith(year) ? day.slice(0, -5).replace(/,$/, "") : day}, {stationTimeLabel(at)}
    </>
  );
}

function Fact({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-[12px] text-ink-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-[15px] leading-snug text-ink">{children}</dd>
    </div>
  );
}

/**
 * Who a repair can be given to, and the letters each is written as in front of
 * it: Economy is EC. The workshops are also the form's dropdown and start open;
 * the people are only given repairs.
 */
function CodeList({
  label,
  startsOpen = false,
  codeNeeded = false,
  words,
  list,
  taken,
  onAdd,
  onCode,
  onRemove,
}: {
  label: string;
  startsOpen?: boolean;
  /** A person is only ever their initials. A workshop can do without. */
  codeNeeded?: boolean;
  words: { name: string; code: string; example: string; hint: string };
  list: readonly Workshop[];
  /** Workshops and people together: no two share a name or letters. */
  taken: readonly Workshop[];
  onAdd: (name: string, code: string) => void;
  onCode: (name: string, code: string) => void;
  onRemove: (name: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [code, setCode] = useState("");
  const name = draft.trim().replace(/\s+/g, " ");
  const known = taken.some((each) => each.name.toLowerCase() === name.toLowerCase());
  const problem = known ? `${name} is already here.` : codeProblem(code, taken);
  const ready = name !== "" && problem === null && (code !== "" || !codeNeeded);

  return (
    <Fold label={label} count={list.length} startsOpen={startsOpen}>
      {list.length > 0 ? (
        <ul className="mb-3 divide-y divide-line border-b border-line">
          {list.map((each) => (
            <WorkshopRow
              key={`${each.name}:${each.code}`}
              workshop={each}
              codeLabel={words.code}
              others={taken.filter((other) => other.name !== each.name)}
              onCode={(next) => onCode(each.name, next)}
              onRemove={() => onRemove(each.name)}
            />
          ))}
        </ul>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          onAdd(name, code);
          setDraft("");
          setCode("");
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={WORKSHOP_MAX}
          aria-label={words.name}
          placeholder={words.name}
          autoComplete="off"
          autoCapitalize="words"
          className="min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand md:text-[14px]"
        />
        <input
          value={code}
          onChange={(event) => setCode(tidyCode(event.target.value))}
          aria-label={words.code}
          placeholder={words.example}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className={CODE_INPUT}
        />
        <Button type="submit" className="min-h-11 shrink-0" disabled={!ready}>
          Add
        </Button>
      </form>
      <p className={`mt-2 px-1 text-[13px] leading-snug ${problem ? "text-overdue" : "text-ink-muted"}`} role="status">
        {problem ?? words.hint}
      </p>
    </Fold>
  );
}

const CODE_INPUT =
  "min-h-11 w-[72px] shrink-0 rounded-lg border border-line-strong bg-surface px-2 text-center text-[16px] font-bold tracking-wide text-ink outline-none transition-colors placeholder:font-normal placeholder:text-ink-faint focus:border-brand md:text-[14px]";

/** Why these letters cannot be used, or null. */
function codeProblem(code: string, others: readonly Workshop[]): string | null {
  if (!code) return null;
  if (code === MT_CODE) return "MT is our own maintenance team. Pick other letters.";
  if (VAN_PREFIXES.includes(code)) return `${code} is how our vans start. Pick other letters.`;
  const taken = others.find((other) => other.code === code);
  return taken ? `${code} is already ${taken.name}.` : null;
}

function WorkshopRow({
  workshop,
  codeLabel,
  others,
  onCode,
  onRemove,
}: {
  workshop: Workshop;
  /** "Abbreviation" or "Initials". */
  codeLabel: string;
  others: readonly Workshop[];
  onCode: (code: string) => void;
  onRemove: () => void;
}) {
  const [code, setCode] = useState(workshop.code);
  const problem = codeProblem(code, others);
  return (
    <li className="py-1.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 break-words px-1 text-[15px] text-ink">{workshop.name}</span>
        <input
          value={code}
          onChange={(event) => setCode(tidyCode(event.target.value))}
          onBlur={() => {
            if (!problem && code !== workshop.code) onCode(code);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          aria-label={`${codeLabel} for ${workshop.name}`}
          aria-invalid={problem !== null}
          placeholder="Add"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className={CODE_INPUT}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${workshop.name}`}
          className="grid size-10 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:text-overdue"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4">
            <path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {problem ? <p className="px-1 pt-1 text-[13px] text-overdue">{problem}</p> : null}
    </li>
  );
}
