"use client";

import { useMemo, useState } from "react";
import { matchesStatus, setVanNote, setVanStatus, statusCounts, vanStatusOf } from "@/lib/db/vans";
import { SendSheet } from "@/components/repairs/DealershipSheet";
import { sendToDealership, useWorkshops } from "@/lib/db/dealership";
import {
  DealershipTag,
  NoteButton,
  NoteEditor,
  NoteLine,
  PmBadge,
  ROW_BUTTON,
} from "@/components/repairs/VanNote";
import { vanNumber } from "@/lib/vans";
import { compareVans } from "@/lib/waves";
import { SearchClear } from "@/components/ui/SearchClear";
import {
  StatusChip,
  StatusFilterGroup,
  StatusPicker,
  type StatusChoice,
  type StatusFilter,
} from "@/components/repairs/VansDatabase";
import type { VanRecord } from "@/lib/types";

/**
 * Every van and whether it is good to go — Yes, "Yes, (van issue)" or No.
 *
 * The vans database with everything but the answer taken away, for walking
 * the lot and checking vans off one after another: the van, its status, and
 * Edit. Only the Fleet login edits the status. The Fleet login and the closer
 * add a recall note (+ Recall) and send a van out for a big repair
 * (+ Dealership); the dispatcher crossing over reads both.
 */
export function VanStatusList({
  vans,
  loading,
  canEdit,
  canNote,
  uid,
  onError,
}: {
  vans: VanRecord[];
  loading: boolean;
  canEdit: boolean;
  canNote: boolean;
  uid: string;
  onError: (message: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [noting, setNoting] = useState<string | null>(null);
  /** The van whose dealership form is open. */
  const [sending, setSending] = useState<VanRecord | null>(null);
  const workshops = useWorkshops();

  const sorted = useMemo(
    () => [...vans].sort((a, b) => compareVans(a.van, b.van)),
    [vans],
  );

  const searched = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return sorted;
    return sorted.filter((van) => {
      const haystack = `${van.van} ${van.key} ${vanNumber(van.key)} ${van.issue} ${van.note} ${van.plate}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }, [sorted, query]);

  const counts = useMemo(() => statusCounts(searched), [searched]);

  const shown = searched.filter((van) => matchesStatus(van, filter));

  if (loading) {
    return (
      <div
        className="h-56 animate-pulse rounded-xl border border-line bg-surface"
        aria-busy="true"
        aria-label="Loading the van status list"
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
        <div className="relative md:w-72 md:shrink-0">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
            placeholder="Find a van or an issue"
            aria-label="Search van status"
            autoComplete="off"
            spellCheck={false}
            className="min-h-11 w-full rounded-xl border border-line-strong bg-surface py-2 pl-9 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-caution md:text-[14px]"
          />
          <SearchClear show={query !== ""} onClear={() => setQuery("")} />
        </div>
        <StatusFilterGroup value={filter} counts={counts} onChange={setFilter} />
      </div>

      {vans.length === 0 ? (
        <Empty title="No vans in the database yet" body="Add them on the Vans DB tab." />
      ) : shown.length === 0 ? (
        <Empty
          title={query.trim() ? `Nothing matches “${query.trim()}”` : "No vans here"}
          body={query.trim() ? "Try the van number on its own." : "Pick another filter."}
        />
      ) : (
        <ul
          aria-label="Van status"
          className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface"
        >
          {shown.map((van) => (
            <StatusRow
              key={van.id}
              van={van}
              canEdit={canEdit}
              canNote={canNote}
              editing={editing === van.id}
              noting={noting === van.id}
              onEdit={() => {
                setNoting(null);
                setEditing(van.id);
              }}
              onNote={() => {
                setEditing(null);
                setNoting((was) => (was === van.id ? null : van.id));
              }}
              onSend={() => setSending(van)}
              onClose={() => setEditing(null)}
              onCloseNote={() => setNoting(null)}
              onSaveNote={(note) => {
                setNoting(null);
                onError(null);
                setVanNote(van.id, note, uid).catch((err: unknown) =>
                  onError(
                    err instanceof Error
                      ? `${van.van}'s note: ${err.message}`
                      : `${van.van}'s note did not save.`,
                  ),
                );
              }}
              onSave={(choice, issue) => {
                setEditing(null);
                onError(null);
                setVanStatus(
                  van.id,
                  { active: choice !== "no", issue: choice === "issue" ? issue : "" },
                  uid,
                ).catch((err: unknown) =>
                  onError(
                    err instanceof Error
                      ? `${van.van}: ${err.message}`
                      : `${van.van} did not save.`,
                  ),
                );
              }}
            />
          ))}
        </ul>
      )}

      {sending ? (
        <SendSheet
          van={sending}
          workshops={workshops.names}
          onSend={(draft) => {
            setSending(null);
            onError(null);
            sendToDealership(sending, draft, uid).catch((err: unknown) =>
              onError(
                err instanceof Error
                  ? `Sending ${sending.van}: ${err.message}`
                  : `${sending.van} was not sent.`,
              ),
            );
          }}
          onClose={() => setSending(null)}
        />
      ) : null}
    </div>
  );
}

function StatusRow({
  van,
  canEdit,
  canNote,
  editing,
  noting,
  onEdit,
  onNote,
  onSend,
  onClose,
  onCloseNote,
  onSave,
  onSaveNote,
}: {
  van: VanRecord;
  canEdit: boolean;
  canNote: boolean;
  editing: boolean;
  noting: boolean;
  onEdit: () => void;
  onNote: () => void;
  onSend: () => void;
  onClose: () => void;
  onCloseNote: () => void;
  onSave: (choice: StatusChoice, issue: string) => void;
  onSaveNote: (note: string) => void;
}) {
  const status = vanStatusOf(van);

  return (
    <li className={editing ? "bg-caution-soft/35" : ""}>
      <div className="flex min-h-14 gap-x-3 gap-y-2.5 px-4 py-2.5 max-sm:flex-col sm:items-center">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="tnum w-[7.5rem] shrink-0 font-mono text-[15px] font-bold text-ink">
            {van.van}
          </span>
          <StatusChip van={van} />
          {van.dealership ? <DealershipTag /> : null}
          {van.note ? <PmBadge /> : null}
          {status === "issue" ? (
            <span className="min-w-0 basis-full break-words text-[13px] leading-snug text-ink-muted md:basis-auto md:flex-1">
              {van.issue}
            </span>
          ) : null}
        </div>
        {(canEdit && !editing) || canNote ? (
          <div className="flex shrink-0 flex-row-reverse items-center gap-1.5 max-sm:*:flex-auto">
            {canEdit && !editing ? (
              <button
                type="button"
                onClick={onEdit}
                aria-label={`Edit the status of ${van.van}`}
                className={ROW_BUTTON}
              >
                Edit
              </button>
            ) : null}
            {canNote ? <NoteButton van={van.van} note={van.note} onClick={onNote} /> : null}
            {canNote && !van.dealership ? (
              <button
                type="button"
                onClick={onSend}
                aria-label={`Send ${van.van} to the dealership`}
                className={ROW_BUTTON}
              >
                + Dealership
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {van.note && !noting ? <NoteLine note={van.note} className="mx-4 -mt-1 mb-3" /> : null}
      {noting ? (
        <div className="px-4 pb-4">
          <NoteEditor
            idPrefix={`status-${van.id}`}
            van={van.van}
            note={van.note}
            onCancel={onCloseNote}
            onSave={onSaveNote}
          />
        </div>
      ) : null}
      {editing ? (
        <StatusEditor van={van} status={status} onCancel={onClose} onSave={onSave} />
      ) : null}
    </li>
  );
}

function StatusEditor({
  van,
  status,
  onCancel,
  onSave,
}: {
  van: VanRecord;
  status: StatusChoice;
  onCancel: () => void;
  onSave: (choice: StatusChoice, issue: string) => void;
}) {
  const [choice, setChoice] = useState<StatusChoice>(status);
  const [issue, setIssue] = useState(van.issue);
  const ready = choice !== "issue" || issue.trim() !== "";
  const changed = choice !== status || (choice === "issue" && issue.trim() !== van.issue);

  return (
    <form
      className="flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-start md:justify-between"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        if (!changed) return onCancel();
        onSave(choice, issue.trim());
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <div className="md:order-2">
        <StatusPicker
          idPrefix={`status-${van.id}`}
          van={van.van}
          choice={choice}
          issue={issue}
          wasActive={van.active}
          onChoice={setChoice}
          onIssue={setIssue}
        />
      </div>
      <div className="flex gap-2 md:order-1">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 flex-1 rounded-lg border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink-muted transition-colors hover:bg-sunken md:flex-none"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!ready}
          className="min-h-11 flex-1 rounded-lg border border-caution-line bg-caution-soft px-5 text-[13px] font-bold text-caution transition-[filter] active:brightness-[0.97] disabled:opacity-45 md:flex-none"
        >
          Save
        </button>
      </div>
    </form>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-12 text-center">
      <p className="text-[15px] font-semibold text-ink-muted">{title}</p>
      <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-ink-faint">{body}</p>
    </div>
  );
}
