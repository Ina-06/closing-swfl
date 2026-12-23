"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { Segmented, type SegmentTone } from "@/components/ui/Segmented";
import { useCallback, useMemo, useState } from "react";
import {
  addVan,
  editVan,
  matchesStatus,
  removeVan,
  setVanNote,
  statusCounts,
  vanStatusOf,
  type StatusFilter,
  type VanFields,
  type VanStatus,
} from "@/lib/db/vans";
import { NoteButton, NoteEditor, NoteLine, PmBadge } from "@/components/repairs/VanNote";
import { removeVanQr, uploadVanQr } from "@/lib/db/vanQr";
import { removeAllRegistrations } from "@/lib/db/vanRegistration";
import { RegIcon, RegistrationModal } from "@/components/repairs/VanRegistration";
import { BulkRegButton } from "@/components/repairs/BulkRegistration";
import { ImportVansButton } from "@/components/repairs/ImportVans";
import { EXPIRING_DAYS, activeRegistration } from "@/lib/regDocs";
import { shrinkForUpload } from "@/lib/qrImage";
import {
  BulkQrButton,
  KEEP_QR,
  QrField,
  QrIcon,
  QrModal,
  qrDraftBusy,
  type QrDraft,
} from "@/components/repairs/VanQr";
import { vanKey } from "@/lib/vans";
import { RegistrationEmails } from "@/components/repairs/RegistrationEmails";
import { stationDateKey } from "@/lib/constants";
import {
  daysLeftPhrase,
  daysUntil,
  registrationLabel,
  registrationState,
} from "@/lib/registration";
import { VAN_SPECS, VAN_SPEC_MAX, specText, vanSpecs } from "@/lib/vanSpecs";
import type { VanRecord } from "@/lib/types";

/**
 * The vans database — every van, and the things the office gets asked for
 * about one: who it is from, its VIN, the vendor's number for it, and when
 * its registration runs out. The registration date drives the reminder
 * emails — see lib/registration.ts and /api/cron/registration.
 *
 * Typed once by fleet/repairs and read on every job card: a job on BR.03 shows BR.03's
 * VIN, vendor and vendor number under it, looked up live, so a correction here
 * shows on every card at once.
 *
 * A table on a laptop, because columns are what a table is for. Cards on a
 * phone, because five columns at 390px is a table nobody can read. The ten
 * details of lib/vanSpecs.ts would not fit as columns anywhere, so tapping the
 * van number folds them out under its row.
 *
 * Each van is Yes (with us), "Yes, (issue)" (with us, but something is wrong
 * with it, so the opener cannot hand it out) or No (returned). The Repairs
 * login sets it in the van's Edit form; the row shows it as a chip. A returned
 * van is kept for the record only — no reminders, no QR — and sinks, greyed,
 * under Returned vans.
 */

const EMPTY: VanFields = {
  van: "",
  vendor: "",
  make: "",
  model: "",
  plate: "",
  vin: "",
  vendorNumber: "",
  registrationExpires: "",
  ...vanSpecs(() => ""),
};

/**
 * One grid for the heading, the rows and the form, so the columns line up.
 * The Repairs login gets one more column at the end, for the With us switch.
 */
const COLUMNS = "md:grid md:grid-cols-[92px_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_92px_minmax(0,2fr)_minmax(0,0.9fr)_130px_40px_40px_128px] md:items-center md:gap-2.5";
const COLUMNS_MANAGED = "md:grid md:grid-cols-[92px_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_92px_minmax(0,2fr)_minmax(0,0.9fr)_130px_40px_40px_124px_92px] md:items-center md:gap-2.5";
/**
 * Eleven columns need room: under this the laptop table scrolls sideways
 * inside its card rather than crushing the VIN into three lines.
 */
const TABLE_MIN = "md:min-w-[1160px]";
/**
 * From xl up the database steps out past the page's 64rem column, to 80rem at
 * most, so all eleven columns fit without scrolling on a laptop screen.
 */
const WIDE = "xl:-mx-[calc((min(100vw-1rem,80rem)-64rem)/2)]";

const FIELDS: {
  key: keyof VanFields;
  label: string;
  /** The column heading, when it is shorter than the label. */
  heading?: string;
  placeholder: string;
  mono?: boolean;
  type?: "date";
}[] = [
  { key: "van", label: "Van #", placeholder: "Van#", mono: true },
  { key: "vendor", label: "Vendor", placeholder: "Vendor" },
  { key: "make", label: "Make", placeholder: "Make" },
  { key: "model", label: "Model", placeholder: "Model" },
  { key: "plate", label: "Plate", placeholder: "Plate", mono: true },
  { key: "vin", label: "VIN #", placeholder: "VIN#", mono: true },
  { key: "vendorNumber", label: "Vendor #", placeholder: "Vendor#", mono: true },
  {
    key: "registrationExpires",
    label: "Registration expires",
    heading: "Registration",
    placeholder: "Registration",
    type: "date",
  },
];

export function VansDatabase({
  vans,
  loading,
  canManage,
  canManageQr,
  canNote,
  uid,
  onError,
}: {
  vans: VanRecord[];
  loading: boolean;
  /** May add, change and remove. The Repairs login only. */
  canManage: boolean;
  /** May add and clear a van's PM / recall note: the Fleet login and the closer. */
  canNote: boolean;
  /**
   * May put up, replace and take down a van's QR code: the Repairs login and
   * the dispatcher. The dispatcher's Edit opens the QR alone — the rest of the
   * van stays the Repairs login's. /api/vans/qr holds the same line.
   */
  canManageQr: boolean;
  uid: string;
  onError: (message: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  /** The van whose row is a form right now, and whether it opened on its QR. */
  const [editing, setEditing] = useState<{ id: string; qrFirst: boolean } | null>(null);
  const editingId = editing?.id ?? null;
  const closeEditor = useCallback(() => setEditing(null), []);
  /** The van whose QR is open in the viewer. */
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = viewingId ? (vans.find((van) => van.id === viewingId) ?? null) : null;
  const closeViewer = useCallback(() => setViewingId(null), []);
  /** The van whose registration modal is open. */
  const [regId, setRegId] = useState<string | null>(null);
  const regVan = regId ? (vans.find((van) => van.id === regId) ?? null) : null;
  const closeReg = useCallback(() => setRegId(null), []);
  /** The two quick filters over the vans still with us. */
  const [filter, setFilter] = useState<"missing" | "expiring" | null>(null);
  /** All, Yes (with us, fine), Issue (with us, not to hand out) or No (returned). */
  const [status, setStatus] = useState<StatusFilter>("all");
  /** The van whose note is open for writing. */
  const [notingId, setNotingId] = useState<string | null>(null);
  const counts = useMemo(() => statusCounts(vans), [vans]);
  /** Vans whose QR is uploading or being removed right now. */
  const [qrBusy, setQrBusy] = useState<ReadonlySet<string>>(new Set());
  /** The vans still with us. A returned van's QR and registration no longer matter. */
  const inService = useMemo(() => vans.filter((van) => van.active), [vans]);
  const returnedCount = vans.length - inService.length;
  const missingQr = useMemo(() => inService.filter((van) => !van.qrPath).length, [inService]);
  const columns = canManage ? COLUMNS_MANAGED : COLUMNS;
  /** Today at the station, for how close each registration is. */
  const today = stationDateKey();

  /** Vans with us and no registration document on file for drivers. */
  const missingDoc = useMemo(
    () => new Set(inService.filter((van) => !activeRegistration(van.registrationDocs)).map((van) => van.id)),
    [inService],
  );
  /** Vans with us whose registration has run out or runs out inside 30 days. */
  const expiring = useMemo(
    () =>
      new Set(
        inService
          .filter((van) => van.registrationExpires && daysUntil(van.registrationExpires, today) <= EXPIRING_DAYS)
          .map((van) => van.id),
      ),
    [inService, today],
  );

  /** Registrations run out or inside the reminder window, soonest first. */
  const due = useMemo(
    () =>
      inService
        .filter((van) => {
          const state = registrationState(van.registrationExpires, today);
          return state === "soon" || state === "expired";
        })
        .sort((a, b) => a.registrationExpires.localeCompare(b.registrationExpires)),
    [inService, today],
  );

  /** What the search leaves, split: vans with us first, returned ones under them. */
  const showing = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const pool =
      filter === "missing"
        ? vans.filter((van) => missingDoc.has(van.id))
        : filter === "expiring"
          ? vans
              .filter((van) => expiring.has(van.id))
              .sort((a, b) => a.registrationExpires.localeCompare(b.registrationExpires))
          : vans;
    const inStatus = pool.filter((van) => matchesStatus(van, status));
    const found =
      words.length === 0
        ? inStatus
        : inStatus.filter((van) => {
            const haystack =
              `${van.van} ${van.key} ${van.vendor} ${van.make} ${van.model} ${van.plate} ${van.vin} ${van.vendorNumber} ${van.note} ${registrationLabel(van.registrationExpires)} ${van.qrText ?? ""} ${van.issue} ${van.active ? "" : "returned"}`.toLowerCase();
            return words.every((word) => haystack.includes(word));
          });
    return {
      active: found.filter((van) => van.active),
      returned: found.filter((van) => !van.active),
    };
  }, [vans, query, filter, status, missingDoc, expiring]);
  const showingCount = showing.active.length + showing.returned.length;

  /** Same shape as the board's run(): local at once, loud if refused. */
  function run(what: string, write: Promise<unknown>) {
    onError(null);
    write.catch((err: unknown) =>
      onError(err instanceof Error ? `${what}: ${err.message}` : `${what} did not save.`),
    );
  }

  /**
   * Whatever the form's QR field says should happen, sent off after the rest
   * of the van has saved. Awaited, unlike the Firestore writes, so the row can
   * say it is still going — an image is seconds of upload, not a local write.
   */
  function saveQr(van: VanRecord, draft: QrDraft) {
    if (draft.kind === "keep") return;
    const mark = (on: boolean) =>
      setQrBusy((was) => {
        const next = new Set(was);
        if (on) next.add(van.id);
        else next.delete(van.id);
        return next;
      });
    mark(true);
    const work =
      draft.kind === "remove"
        ? removeVanQr(van.id)
        : shrinkForUpload(draft.file).then((image) => uploadVanQr(van.id, image, draft.qrText));
    run(
      draft.kind === "remove" ? `Removing ${van.van}'s QR` : `Saving ${van.van}'s QR`,
      work.finally(() => mark(false)),
    );
  }

  /** A van with a QR or registrations loses the files too — nothing in Storage outlives its van. */
  function deleteVan(van: VanRecord) {
    run(
      "Removing that van",
      (van.qrPath ? removeVanQr(van.id) : Promise.resolve())
        .then(() => (van.registrationDocs.length > 0 ? removeAllRegistrations(van.id) : undefined))
        .then(() => removeVan(van.id)),
    );
  }

  /** Another van already answering to this number, if there is one. */
  function clash(fields: VanFields, ignoreId: string | null): VanRecord | null {
    const key = vanKey(fields.van);
    if (!key) return null;
    return vans.find((van) => van.key === key && van.id !== ignoreId) ?? null;
  }

  return (
    <section aria-label="Vans database" className={`space-y-4 ${WIDE}`}>
      {canManage ? (
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Add a van
            </h2>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {vans.length > 0 ? <ImportVansButton vans={vans} uid={uid} /> : null}
              <BulkRegButton vans={inService} onError={onError} />
              <BulkQrButton vans={inService} onError={onError} />
            </div>
          </div>
          <VanForm
            idPrefix="van-add"
            initial={EMPTY}
            submitLabel="Add"
            clash={(fields) => clash(fields, null)}
            onSubmit={(fields) => run("Adding that van", addVan(fields, uid))}
            resetOnSubmit
          />
        </div>
      ) : null}

      {canManage ? <RegistrationEmails vans={inService} uid={uid} onError={onError} /> : null}

      {/* The dispatcher has no Add a van card to hang it on. */}
      {!canManage && canManageQr && inService.length > 0 ? (
        <div className="flex flex-wrap justify-end gap-2">
          <BulkRegButton vans={inService} onError={onError} />
          <BulkQrButton vans={inService} onError={onError} />
        </div>
      ) : null}

      {/* Search gets the full width on a phone, counts underneath; side by side from sm up. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="relative min-w-0 flex-1">
          <label htmlFor="vans-search" className="sr-only">
            Search the vans database
          </label>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-ink-faint"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="M16 16l4.5 4.5" />
          </svg>
          <input
            id="vans-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            spellCheck={false}
            placeholder="Search van, plate, VIN or QR"
            className="min-h-12 w-full rounded-xl border border-line-strong bg-surface pl-10 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-caution sm:min-h-11 sm:text-[14px]"
          />
          <SearchClear show={query !== ""} onClear={() => setQuery("")} />
        </div>
        <p className="tnum shrink-0 px-0.5 font-mono text-[13px] font-semibold text-ink-muted sm:px-0">
          {loading ? "" : `${inService.length} ${inService.length === 1 ? "van" : "vans"}`}
          {!loading && inService.length > 0 && missingQr > 0 ? (
            <span className="font-medium text-ink-faint"> · {missingQr} missing QR</span>
          ) : null}
          {!loading && returnedCount > 0 ? (
            <span className="font-medium text-ink-faint"> · {returnedCount} returned</span>
          ) : null}
        </p>
      </div>

      {!loading && vans.length > 0 ? (
        <div className="-mt-1 flex flex-wrap items-center gap-2">
          <StatusFilterGroup
            value={status}
            counts={counts}
            onChange={setStatus}
          />
          {inService.length > 0 ? (
            <div role="group" aria-label="Filter by registration" className="flex flex-wrap gap-2">
              <FilterChip
                on={filter === "missing"}
                count={missingDoc.size}
                onClick={() => setFilter((was) => (was === "missing" ? null : "missing"))}
              >
                Missing doc
              </FilterChip>
              <FilterChip
                on={filter === "expiring"}
                count={expiring.size}
                onClick={() => setFilter((was) => (was === "expiring" ? null : "expiring"))}
              >
                Expiring ≤{EXPIRING_DAYS} days
              </FilterChip>
            </div>
          ) : null}
        </div>
      ) : null}

      {!loading && due.length > 0 ? (
        <div
          role="status"
          className="rounded-xl border border-caution-line bg-caution-soft/60 px-3.5 py-2.5 text-[13px] text-ink"
        >
          <p className="font-semibold text-caution">
            {due.length === 1
              ? "1 registration needs renewing"
              : `${due.length} registrations need renewing`}
          </p>
          <ul className="mt-1 space-y-0.5">
            {due.map((van) => {
              const left = daysUntil(van.registrationExpires, today);
              return (
                <li key={van.id} className="flex flex-wrap gap-x-2">
                  <span className="tnum font-mono font-bold">{van.van}</span>
                  <span className={left < 0 ? "font-semibold text-overdue" : "text-ink-muted"}>
                    {left < 0 ? "expired" : "expires"} {daysLeftPhrase(left)}
                  </span>
                  {van.vendor ? <span className="text-ink-faint">· {van.vendor}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {loading ? (
        <div
          className="h-48 animate-pulse rounded-xl border border-line bg-surface"
          aria-busy="true"
          aria-label="Loading the vans database"
        />
      ) : vans.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-12 text-center text-[13px] leading-relaxed text-ink-faint">
          {canManage
            ? "No vans in the database yet. Add each one above once — its VIN, vendor and vendor number then show on every job for that van, and its registration date sets off the renewal reminders."
            : "No vans in the database yet. They are added from the Fleet login."}
        </p>
      ) : showingCount === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-12 text-center text-[13px] text-ink-faint">
          {query.trim()
            ? `No van matches “${query.trim()}”${filter || status !== "all" ? " under these filters" : ""}`
            : status === "no"
              ? filter
                ? "Missing doc and Expiring only look at vans with us — switch With us to All or Yes."
                : "No returned vans."
              : status === "issue" && !filter
                ? "No van has an issue right now."
              : status === "pm" && !filter
                ? "No van has a PM / recall note."
              : filter === "missing"
                ? "Every van with us has a registration on file."
                : filter === "expiring"
                  ? `No registration runs out in the next ${EXPIRING_DAYS} days.`
                  : "No vans with us right now."}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
         <div className="md:overflow-x-auto">
         <div className={TABLE_MIN}>
          {/* Column headings — laptop only; a phone card labels each value. */}
          <div
            className={`hidden border-b border-line bg-sunken px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint ${columns}`}
          >
            {FIELDS.map((field, index) => (
              <span
                key={field.key}
                className={index === 0 ? "md:sticky md:left-0 md:z-[1] md:-ml-3 md:-mr-2.5 md:bg-sunken md:pl-3 md:pr-2.5" : undefined}
              >
                {field.heading ?? field.label}
              </span>
            ))}
            <span className="text-center">QR</span>
            <span className="text-center">Reg</span>
            <span className="sr-only">Actions</span>
            {canManage ? <span className="text-right">With us</span> : null}
          </div>

          <ul className="divide-y divide-line">
            {[...showing.active, ...showing.returned].map((van, index) => (
              <li key={van.id}>
                {index === showing.active.length ? (
                  <h3 className="border-b border-line bg-sunken/60 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                    Returned vans · {showing.returned.length}
                  </h3>
                ) : null}
                {editingId === van.id && canManage ? (
                  <div className="bg-caution-soft/40 p-3">
                    <VanForm
                      idPrefix={`van-${van.id}`}
                      initial={van}
                      submitLabel="Save"
                      clash={(fields) => clash(fields, van.id)}
                      qr={
                        canManageQr && van.active
                          ? { van, focus: editing?.qrFirst ?? false }
                          : undefined
                      }
                      status={{ active: van.active, issue: van.issue }}
                      onSubmit={(fields, qr, status) => {
                        setEditing(null);
                        run("That change", editVan(van.id, fields, uid, status));
                        saveQr(van, qr);
                      }}
                      onCancel={closeEditor}
                      onDelete={() => {
                        setEditing(null);
                        deleteVan(van);
                      }}
                    />
                  </div>
                ) : editingId === van.id && canManageQr ? (
                  <div className="bg-caution-soft/40 p-3">
                    <QrOnlyForm
                      van={van}
                      onSubmit={(qr) => {
                        setEditing(null);
                        saveQr(van, qr);
                      }}
                      onCancel={closeEditor}
                    />
                  </div>
                ) : (
                  <>
                  <VanRow
                    van={van}
                    today={today}
                    onNote={canNote ? () => setNotingId((was) => (was === van.id ? null : van.id)) : undefined}
                    columns={columns}
                    showStatus={canManage}
                    qrBusy={qrBusy.has(van.id)}
                    onView={() => setViewingId(van.id)}
                    onReg={() => setRegId(van.id)}
                    canManageReg={canManageQr}
                    onAddQr={
                      canManageQr && van.active ? () => setEditing({ id: van.id, qrFirst: true }) : undefined
                    }
                    onEdit={
                      canManage || (canManageQr && van.active)
                        ? () => setEditing({ id: van.id, qrFirst: !canManage })
                        : undefined
                    }
                  />
                  {notingId === van.id && canNote ? (
                    <div className="px-3 pb-3">
                      <NoteEditor
                        idPrefix={`van-${van.id}`}
                        van={van.van}
                        note={van.note}
                        onCancel={() => setNotingId(null)}
                        onSave={(note) => {
                          setNotingId(null);
                          run(`${van.van}'s note`, setVanNote(van.id, note, uid));
                        }}
                      />
                    </div>
                  ) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
         </div>
         </div>
        </div>
      )}

      {viewing?.qrPath ? <QrModal van={viewing} onClose={closeViewer} /> : null}
      {regVan ? <RegistrationModal van={regVan} canManage={canManageQr} onClose={closeReg} /> : null}
    </section>
  );
}

/** One van, read-only. */
function VanRow({
  van,
  today,
  columns,
  qrBusy,
  onView,
  onReg,
  canManageReg,
  onAddQr,
  onEdit,
  onNote,
  showStatus,
}: {
  van: VanRecord;
  /** Opens the note under the row; absent for whoever cannot write one. */
  onNote?: () => void;
  today: string;
  /** The grid this row sits on — one column wider for the Repairs login. */
  columns: string;
  /** The With us column: the Repairs login's only. */
  showStatus: boolean;
  /** Its QR is uploading or being removed. */
  qrBusy: boolean;
  onView: () => void;
  /** Opens the registration modal. */
  onReg: () => void;
  /** May upload a registration: an empty one reads "Add" rather than "—". */
  canManageReg: boolean;
  /** Opens Edit on the QR field; absent for whoever cannot add one. */
  onAddQr?: () => void;
  onEdit?: () => void;
}) {
  /** Greyed, so the eye skips it; the chip and Edit stay full strength. */
  const faded = van.active ? "" : "opacity-50";
  /** The ten details, folded away until the van number is tapped. */
  const [open, setOpen] = useState(false);
  const specsId = `van-specs-${van.id}`;
  return (
    <div className={`relative px-3 py-3 ${van.active ? "" : "bg-sunken/40"} ${columns}`}>
      {/* Pinned on the left while the table scrolls sideways below xl. */}
      <p className={`tnum pr-16 font-mono text-[16px] font-bold text-ink md:sticky md:left-0 md:z-[1] md:-ml-3 md:-mr-2.5 md:self-stretch md:bg-surface md:pl-3 md:pr-2.5 md:text-[15px] md:flex md:items-center ${faded}`}>
        <button
          type="button"
          onClick={() => setOpen((was) => !was)}
          aria-expanded={open}
          aria-controls={specsId}
          aria-label={`${van.van}: ${open ? "hide" : "show"} details`}
          title={open ? "Hide details" : "Show details"}
          className="-mx-1.5 -my-1.5 inline-flex min-h-11 max-w-full items-center gap-1 rounded-lg px-1.5 text-left transition-colors hover:bg-sunken"
        >
          <span className="min-w-0 break-words">{van.van}</span>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`size-3 shrink-0 text-ink-faint transition-transform ${open ? "rotate-90" : ""}`}
          >
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </p>
      <dl className={`mt-1.5 grid grid-cols-[72px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-[13px] md:contents ${faded}`}>
        <Value label="Vendor" value={van.vendor} />
        <Value label="Make" value={van.make} />
        <Value label="Model" value={van.model} />
        <Value label="Plate" value={van.plate} mono />
        <Value label="VIN #" value={van.vin} mono />
        <Value label="Vendor #" value={van.vendorNumber} mono />
        <dt className="text-ink-faint md:sr-only">Registration</dt>
        <dd className="min-w-0 md:text-[14px]">
          {van.active ? (
            <Registration expires={van.registrationExpires} today={today} />
          ) : (
            <span className="tnum text-ink-faint">
              {van.registrationExpires ? registrationLabel(van.registrationExpires) : "—"}
            </span>
          )}
        </dd>
        <dt className="text-ink-faint md:sr-only">QR</dt>
        <dd className="min-w-0 md:flex md:justify-center">
          {!van.active ? (
            <span className="text-ink-faint">—</span>
          ) : qrBusy ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-muted" role="status">
              <span
                aria-hidden="true"
                className="size-3.5 animate-spin rounded-full border-2 border-line-strong border-t-caution motion-reduce:animate-none"
              />
              <span className="md:sr-only">Saving…</span>
            </span>
          ) : van.qrPath ? (
            <button
              type="button"
              onClick={onView}
              aria-label={`Show QR for ${van.van}`}
              title="Show QR"
              className="md:-my-1 inline-grid size-9 place-items-center rounded-lg border border-line text-ink transition-colors hover:border-line-strong hover:bg-sunken active:bg-sunken"
            >
              <QrIcon className="size-[18px]" />
            </button>
          ) : onAddQr ? (
            <button
              type="button"
              onClick={onAddQr}
              aria-label={`Add a QR for ${van.van}`}
              className="md:-my-1 -ml-1.5 min-h-9 rounded-md px-1.5 text-[12px] md:ml-0 font-semibold text-ink-faint underline decoration-line-strong underline-offset-2 transition-colors hover:text-ink hover:decoration-ink-faint"
            >
              Add
            </button>
          ) : (
            <span className="text-ink-faint">—</span>
          )}
        </dd>
        <dt className="text-ink-faint md:sr-only">Reg doc</dt>
        <dd className="min-w-0 md:flex md:justify-center">
          {!van.active ? (
            <span className="text-ink-faint">—</span>
          ) : activeRegistration(van.registrationDocs) ? (
            <button
              type="button"
              onClick={onReg}
              aria-label={`Registration for ${van.van}`}
              title="Registration"
              className="md:-my-1 inline-grid size-9 place-items-center rounded-lg border border-line text-ink transition-colors hover:border-line-strong hover:bg-sunken active:bg-sunken"
            >
              <RegIcon className="size-[18px]" />
            </button>
          ) : canManageReg ? (
            <button
              type="button"
              onClick={onReg}
              aria-label={`Add a registration for ${van.van}`}
              className="md:-my-1 -ml-1.5 min-h-9 rounded-md px-1.5 text-[12px] font-semibold text-overdue underline decoration-overdue-line underline-offset-2 transition-colors hover:decoration-overdue md:ml-0"
            >
              Add
            </button>
          ) : (
            <span className="text-ink-faint">—</span>
          )}
        </dd>
      </dl>
      {onEdit || onNote ? (
        <div className="absolute right-2 top-2 flex flex-col items-end gap-1 md:static md:flex-row md:items-center md:justify-end">
          {onEdit ? (
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${van.van}`}
              className="min-h-9 rounded-lg border border-line px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-sunken active:bg-sunken"
            >
              Edit
            </button>
          ) : null}
          {onNote ? <NoteButton van={van.van} note={van.note} onClick={onNote} /> : null}
        </div>
      ) : showStatus ? (
        <span aria-hidden="true" className="hidden md:block" />
      ) : null}
      {showStatus ? (
        <div className="mt-2 flex items-center justify-between gap-3 md:mt-0 md:justify-end">
          <span className="text-[13px] text-ink-faint md:sr-only">With us</span>
          <span className="flex flex-col items-end gap-1">
            <StatusChip van={van} />
            {van.note ? <PmBadge /> : null}
          </span>
        </div>
      ) : null}
      {showStatus && van.issue ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-snug text-caution md:col-span-full md:mt-0 md:justify-end">
          <span className="font-semibold">Issue:</span>
          <span className="min-w-0 break-words text-ink">{van.issue}</span>
        </p>
      ) : null}
      {van.note ? <NoteLine note={van.note} className="mt-2 md:col-span-full md:mt-0" /> : null}
      {open ? (
        <dl
          id={specsId}
          className={`mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-lg border border-line bg-sunken/40 p-3 md:col-span-full md:mt-0 md:grid-cols-5 ${faded}`}
        >
          {VAN_SPECS.map((spec) => (
            <div key={spec.key} className="min-w-0">
              <dt className="text-[11px] font-semibold text-ink-faint">{spec.label}</dt>
              <dd className={`mt-0.5 break-words text-[14px] ${van[spec.key] ? "text-ink" : "text-ink-faint"}`}>
                {specText(spec.key, van[spec.key]) || "—"}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

export type { StatusFilter };

/** All / Yes & issue / Yes / Issue / No / PM/Recall. One is always on. */
export function StatusFilterGroup({
  value,
  counts,
  onChange,
}: {
  value: StatusFilter;
  counts: Record<StatusFilter, number>;
  onChange: (value: StatusFilter) => void;
}) {
  const options: { value: StatusFilter; label: string; hint: string }[] = [
    { value: "all", label: "All", hint: "All vans" },
    { value: "yesIssue", label: "Yes & issue", hint: "Every van with us, fine or with an issue" },
    { value: "yes", label: "Yes", hint: "Vans with us and fine" },
    { value: "issue", label: "Issue", hint: "Vans with us with an issue" },
    { value: "no", label: "No", hint: "Returned vans" },
    { value: "pm", label: "PM/Recall", hint: "Vans with a PM or recall note" },
  ];
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">
        With us
      </span>
      <Segmented
        ariaLabel="Filter by with us"
        tone="ink"
        size="sm"
        scroll
        className="min-w-0"
        value={value}
        onChange={onChange}
        options={options.map((option) => ({
          key: option.value,
          label: option.label,
          count: counts[option.value],
          ariaLabel: `${option.hint}: ${counts[option.value]}`,
        }))}
      />
    </div>
  );
}

/** A quick filter: pressed or not, with how many vans it would show. */
function FilterChip({
  on,
  count,
  onClick,
  children,
}: {
  on: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors ${
        on
          ? "border-ink bg-ink text-ink-inverse"
          : "border-line-strong bg-surface text-ink-muted hover:border-ink-faint hover:text-ink"
      }`}
    >
      {children}
      <span className={`tnum font-mono ${on ? "text-ink-inverse/80" : count > 0 ? "text-overdue" : "text-ink-faint"}`}>
        {count}
      </span>
    </button>
  );
}

/** A van's With us answer, read-only on the row: green Yes, amber "Yes, issue", grey No. */
export function StatusChip({ van }: { van: VanRecord }) {
  const status = vanStatusOf(van);
  const look =
    status === "yes"
      ? "border-arrived-line bg-arrived-soft text-arrived"
      : status === "issue"
        ? "border-caution-line bg-caution-soft text-caution"
        : "border-line-strong bg-sunken text-ink-muted";
  return (
    <span
      title={status === "issue" ? van.issue : undefined}
      aria-label={
        status === "yes"
          ? `${van.van} is with us`
          : status === "issue"
            ? `${van.van} is with us, with an issue: ${van.issue}`
            : `${van.van} was returned`
      }
      className={`inline-flex min-h-8 items-center whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-bold ${look}`}
    >
      {status === "yes" ? "Yes" : status === "issue" ? "Yes, issue" : "No"}
    </span>
  );
}

export type StatusChoice = "yes" | "issue" | "no";

/**
 * Yes | Yes, (van issue) | No, in the van's Edit form. "Yes, (van issue)"
 * opens a box for what is wrong; the van then stays with us but the opener
 * cannot give it out until it is back to Yes.
 */
export function StatusPicker({
  idPrefix,
  van,
  choice,
  issue,
  wasActive,
  onChoice,
  onIssue,
}: {
  idPrefix: string;
  van: string;
  choice: StatusChoice;
  issue: string;
  /** What it was when the form opened, to say what switching to No does. */
  wasActive: boolean;
  onChoice: (choice: StatusChoice) => void;
  onIssue: (issue: string) => void;
}) {
  const options: { value: StatusChoice; label: string; tone: SegmentTone }[] = [
    { value: "yes", label: "Yes", tone: "arrived" },
    { value: "issue", label: "Yes, (van issue)", tone: "caution" },
    { value: "no", label: "No", tone: "neutral" },
  ];
  return (
    <div className="flex w-full flex-col items-stretch gap-2 md:w-auto md:items-end">
      <div className="flex items-center justify-between gap-3 md:justify-end">
        <span id={`${idPrefix}-status-label`} className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">
          With us
        </span>
        <Segmented
          ariaLabelledBy={`${idPrefix}-status-label`}
          ariaLabel={`Is ${van || "this van"} with us?`}
          size="md"
          className="font-bold"
          value={choice}
          onChange={onChoice}
          options={options.map((option) => ({
            key: option.value,
            label: option.label,
            tone: option.tone,
          }))}
        />
      </div>
      {choice === "issue" ? (
        <div className="w-full md:w-[26rem]">
          <label htmlFor={`${idPrefix}-issue`} className="mb-1 block text-[11px] font-semibold text-caution">
            What&rsquo;s wrong with the van?
          </label>
          <input
            id={`${idPrefix}-issue`}
            value={issue}
            onChange={(event) => onIssue(event.target.value)}
            maxLength={200}
            autoFocus
            autoComplete="off"
            placeholder="e.g. Check engine light, flat tire"
            className={`min-h-11 w-full rounded-lg border bg-surface px-3 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-caution md:text-[14px] ${
              issue.trim() ? "border-line-strong" : "border-caution-line"
            }`}
          />
          <p className="mt-1 text-[12px] text-ink-muted">
            It stays with us, but Issam can&rsquo;t give it out on the opening until it&rsquo;s back to Yes.
          </p>
        </div>
      ) : choice === "no" && wasActive ? (
        <p className="text-[12px] leading-snug text-overdue md:max-w-[26rem] md:text-right">
          Saving moves it to Returned vans: no renewal reminders, and drivers can no longer pull up its registration.
        </p>
      ) : null}
    </div>
  );
}

function Value({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <>
      <dt className="text-ink-faint md:sr-only">{label}</dt>
      <dd
        className={`min-w-0 break-all text-ink md:text-[14px] ${mono ? "tnum font-mono" : ""} ${
          value ? "" : "text-ink-faint"
        }`}
      >
        {value || "—"}
      </dd>
    </>
  );
}

/**
 * The registration date, and how close it is once that matters: amber inside
 * the reminder window, red once it has run out.
 */
function Registration({ expires, today }: { expires: string; today: string }) {
  const state = registrationState(expires, today);
  if (state === "none") return <span className="text-ink-faint">—</span>;

  const left = daysUntil(expires, today);
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className={`tnum ${state === "expired" ? "font-semibold text-overdue" : "text-ink"}`}>
        {registrationLabel(expires)}
      </span>
      {state === "soon" ? (
        <span className="rounded-md border border-caution-line bg-caution-soft px-1.5 py-px text-[11px] font-bold text-caution">
          {left === 0 ? "Today" : `${left}d left`}
        </span>
      ) : state === "expired" ? (
        <span className="rounded-md border border-overdue-line bg-overdue-soft px-1.5 py-px text-[11px] font-bold text-overdue">
          Expired
        </span>
      ) : null}
    </span>
  );
}

/**
 * A van's columns and its details, for adding one or changing one.
 *
 * Laid on the same grid as the rows on a laptop, so a van being edited stays
 * in its columns. On a phone it is two by two with the buttons underneath.
 */
function VanForm({
  idPrefix,
  initial,
  submitLabel,
  clash,
  onSubmit,
  onCancel,
  onDelete,
  qr,
  status: initialStatus,
  resetOnSubmit = false,
}: {
  idPrefix: string;
  initial: VanFields;
  submitLabel: string;
  /** The van already answering to this number, which blocks saving. */
  clash: (fields: VanFields) => VanRecord | null;
  /** The status picked in the form; undefined when the form has no picker (Add). */
  onSubmit: (fields: VanFields, qr: QrDraft, status?: VanStatus) => void;
  /** The van's With us as it stands, for the Edit form's Yes | Yes, issue | No. */
  status?: VanStatus;
  /** Show the QR field for this van, focused when the row was opened by its Add link. */
  qr?: { van: VanRecord; focus: boolean };
  onCancel?: () => void;
  onDelete?: () => void;
  resetOnSubmit?: boolean;
}) {
  const [fields, setFields] = useState<VanFields>({
    van: initial.van,
    vendor: initial.vendor,
    make: initial.make,
    model: initial.model,
    plate: initial.plate,
    vin: initial.vin,
    vendorNumber: initial.vendorNumber,
    registrationExpires: initial.registrationExpires,
    ...vanSpecs((key) => initial[key]),
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [qrDraft, setQrDraft] = useState<QrDraft>(KEEP_QR);
  const [choice, setChoice] = useState<StatusChoice>(
    initialStatus ? vanStatusOf(initialStatus) : "yes",
  );
  const [issue, setIssue] = useState(initialStatus?.issue ?? "");
  const taken = clash(fields);
  const issueMissing = initialStatus !== undefined && choice === "issue" && issue.trim() === "";
  const ready =
    fields.van.trim() !== "" && taken === null && !qrDraftBusy(qrDraft) && !issueMissing;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onSubmit(
          fields,
          qrDraft,
          initialStatus
            ? { active: choice !== "no", issue: choice === "issue" ? issue.trim() : "" }
            : undefined,
        );
        if (resetOnSubmit) {
          setFields(EMPTY);
          // Back to the van number, ready for the next one.
          document.getElementById(`${idPrefix}-van`)?.focus();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onCancel) onCancel();
      }}
    >
      <div className="md:overflow-x-auto">
      <div className={`grid grid-cols-2 gap-2 ${COLUMNS_MANAGED} ${TABLE_MIN}`}>
        {FIELDS.map((field) => (
          <div
            key={field.key}
            className={`min-w-0 ${field.type === "date" ? "col-span-2 md:col-span-1" : ""}`}
          >
            <label
              htmlFor={`${idPrefix}-${field.key}`}
              className="mb-1 block text-[11px] font-semibold text-ink-faint md:sr-only"
            >
              {field.label}
            </label>
            <input
              id={`${idPrefix}-${field.key}`}
              type={field.type ?? "text"}
              value={fields[field.key]}
              onChange={(event) =>
                setFields((was) => ({ ...was, [field.key]: event.target.value }))
              }
              placeholder={field.placeholder}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize={field.mono ? "characters" : "words"}
              aria-label={field.label}
              className={`min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-caution md:text-[14px] ${
                field.mono ? "tnum font-mono" : ""
              }`}
            />
          </div>
        ))}

        {/* The QR and Reg columns, kept so the buttons stay under Edit. */}
        <span aria-hidden="true" className="hidden md:block" />
        <span aria-hidden="true" className="hidden md:block" />

        <div className="col-span-2 flex items-center justify-end gap-1.5">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-11 rounded-lg px-3 text-[13px] font-semibold text-ink-muted hover:text-ink"
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            disabled={!ready}
            className="min-h-11 flex-1 rounded-lg border border-caution-line bg-caution-soft px-4 text-[13px] font-bold text-caution transition-[filter] active:brightness-[0.97] disabled:opacity-45 md:flex-none"
          >
            {submitLabel}
          </button>
        </div>
      </div>
      </div>

      {/* Open when changing a van, folded when adding one: the number and the
          VIN are what a new van needs, and these can follow. */}
      <details open={initialStatus !== undefined} className="mt-2.5">
        <summary className="w-fit cursor-pointer py-2.5 text-[12px] font-semibold text-ink-muted hover:text-ink">
          More details
          <span className="ml-1 font-normal text-ink-faint">· size, color, EZ Pass…</span>
        </summary>
        <div className="mt-1.5 grid grid-cols-2 items-end gap-2 md:grid-cols-5">
          {VAN_SPECS.map((spec) => (
            <div key={spec.key} className="min-w-0">
              <label
                htmlFor={`${idPrefix}-${spec.key}`}
                className="mb-1 block text-[11px] font-semibold text-ink-faint"
              >
                {spec.label}
              </label>
              <input
                id={`${idPrefix}-${spec.key}`}
                type="text"
                inputMode={"numeric" in spec ? "numeric" : undefined}
                maxLength={VAN_SPEC_MAX}
                value={fields[spec.key]}
                onChange={(event) =>
                  setFields((was) => ({ ...was, [spec.key]: event.target.value }))
                }
                autoComplete="off"
                spellCheck={false}
                className="min-h-11 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 text-[16px] text-ink outline-none transition-colors focus:border-caution md:text-[14px]"
              />
            </div>
          ))}
        </div>
      </details>

      {initialStatus ? (
        <div className="mt-2.5 flex md:justify-end">
          <StatusPicker
            idPrefix={idPrefix}
            van={fields.van.trim()}
            choice={choice}
            issue={issue}
            wasActive={initialStatus.active}
            onChoice={setChoice}
            onIssue={setIssue}
          />
        </div>
      ) : null}

      {taken ? (
        <p className="mt-2 text-[12px] text-overdue">
          {taken.van} is already in the database.
        </p>
      ) : null}

      {qr ? (
        <div className="mt-3 border-t border-caution-line/50 pt-3">
          <QrField van={qr.van} draft={qrDraft} setDraft={setQrDraft} autoFocus={qr.focus} />
        </div>
      ) : null}

      {onDelete ? (
        <div className="mt-2.5 flex items-center gap-2 border-t border-caution-line/50 pt-2.5">
          {confirmingDelete ? (
            <>
              <span className="text-[12px] text-ink-muted">Remove this van for good?</span>
              <button
                type="button"
                onClick={onDelete}
                className="min-h-9 rounded-md border border-overdue-line bg-overdue-soft px-2.5 text-[12px] font-bold text-overdue"
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="min-h-9 rounded-md px-2 text-[12px] font-semibold text-ink-faint hover:text-ink"
              >
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="min-h-9 rounded-md px-1 text-[12px] font-semibold text-overdue hover:underline"
            >
              Remove van
            </button>
          )}
        </div>
      ) : null}
    </form>
  );
}

/**
 * The dispatcher's Edit: the van's QR and nothing else. The rest of the van
 * is the Repairs login's — see canManageQr.
 */
function QrOnlyForm({
  van,
  onSubmit,
  onCancel,
}: {
  van: VanRecord;
  onSubmit: (qr: QrDraft) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<QrDraft>(KEEP_QR);
  const ready = draft.kind !== "keep" && !qrDraftBusy(draft);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSubmit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <p className="tnum mb-2.5 font-mono text-[15px] font-bold text-ink">{van.van}</p>
      <QrField van={van} draft={draft} setDraft={setDraft} autoFocus />
      <div className="mt-3 flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-lg px-3 text-[13px] font-semibold text-ink-muted hover:text-ink"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!ready}
          className="min-h-11 rounded-lg border border-caution-line bg-caution-soft px-4 text-[13px] font-bold text-caution transition-[filter] active:brightness-[0.97] disabled:opacity-45"
        >
          Save
        </button>
      </div>
    </form>
  );
}
