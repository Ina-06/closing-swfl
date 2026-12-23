"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { importVanDetails, type VanImportChange } from "@/lib/db/vans";
import { lockScroll } from "@/lib/scrollLock";
import { SHEET_ACCEPT, readSpreadsheet, type SheetTab } from "@/lib/spreadsheetFile";
import { byVanOf, planImport, readVanSheet, type ImportItem } from "@/lib/vanImport";
import { specText, type VanSpecKey } from "@/lib/vanSpecs";
import type { VanRecord } from "@/lib/types";

/**
 * Import from Excel — the station's vans sheet into the vans database.
 *
 * Pick the file, look over what it would do, save. What is empty in the app is
 * filled; what is there already and different is asked about, and stays as it
 * is unless somebody says otherwise. lib/vanImport.ts decides which is which.
 */
export function ImportVansButton({ vans, uid }: { vans: VanRecord[]; uid: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-sunken hover:text-ink"
      >
        <SheetIcon />
        Import from Excel
      </button>
      {open ? (
        <ImportSheet
          vans={vans}
          uid={uid}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

const show = (item: ImportItem, value: string) => specText(item.key as VanSpecKey, value);
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function ImportSheet({ vans, uid, onClose }: { vans: VanRecord[]; uid: string; onClose: () => void }) {
  const [file, setFile] = useState<{ name: string; tabs: SheetTab[] } | null>(null);
  const [tab, setTab] = useState(0);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ details: number; vans: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The items to take from Excel although the app differs or the value looks wrong. */
  const [useExcel, setUseExcel] = useState<ReadonlySet<string>>(new Set());
  /** Vans to import although the VINs differ. */
  const [trusted, setTrusted] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    const unlockScroll = lockScroll();
    return () => {
      window.removeEventListener("keydown", onKey);
      unlockScroll();
    };
  }, [onClose, saving]);

  const sheet = useMemo(() => (file ? readVanSheet(file.tabs[tab]?.table ?? []) : null), [file, tab]);
  // Worked out from the live database, so a detail typed meanwhile is not written over.
  const plan = useMemo(() => (sheet ? planImport(vans, sheet, trusted) : null), [vans, sheet, trusted]);

  const changes = useMemo((): VanImportChange[] => {
    if (!plan) return [];
    const chosen = [...plan.fill, ...[...plan.differ, ...plan.check].filter((item) => useExcel.has(item.id))];
    return byVanOf(chosen).map(({ van, items }) => ({
      id: van.id,
      values: Object.fromEntries(items.map((item) => [item.key, item.excel])),
    }));
  }, [plan, useExcel]);
  const details = changes.reduce((sum, change) => sum + Object.keys(change.values).length, 0);

  function startOver() {
    setUseExcel(new Set());
    setTrusted(new Set());
    setSaved(null);
    setError(null);
  }

  async function pick(picked: File | undefined) {
    if (!picked || reading || saving) return;
    startOver();
    setFile(null);
    setReading(true);
    try {
      const tabs = await readSpreadsheet(picked);
      // The tab with the most vans is the vans tab; the picker is there if it is not.
      const sizes = tabs.map((each) => readVanSheet(each.table)?.rows.length ?? 0);
      const best = Math.max(...sizes, 0);
      if (best === 0) throw new Error("No “Van Code” column with vans under it in that file. Is it the vans sheet?");
      setTab(sizes.indexOf(best));
      setFile({ name: picked.name, tabs });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That file could not be read.");
    } finally {
      setReading(false);
    }
  }

  function answer(items: readonly ImportItem[], excel: boolean) {
    setUseExcel((was) => {
      const next = new Set(was);
      for (const item of items) {
        if (excel) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  }

  async function save() {
    if (changes.length === 0 || saving) return;
    setError(null);
    // Offline the write would wait without a word; better to say so.
    if (!navigator.onLine) {
      setError("You are offline. Nothing was saved.");
      return;
    }
    const total = { details, vans: changes.length };
    setSaving(true);
    try {
      await importVanDetails(changes, uid);
      setSaved(total);
    } catch (problem) {
      setError(`Nothing was saved. ${problem instanceof Error ? problem.message : "Try again."}`);
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-40">
      <button type="button" tabIndex={-1} aria-label="Close" onClick={saving ? undefined : onClose} className="absolute inset-0 bg-ink/45" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-vans-title"
        className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-2xl border-t border-line bg-surface pb-safe sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[min(760px,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border"
      >
        <div className="border-b border-line px-4 pb-3 pt-2.5 sm:pt-4">
          <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-line-strong sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="import-vans-title" className="text-[20px] font-bold leading-tight tracking-tight">
                Import from Excel
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-ink-muted">
                Fills in the plate, make, model and details that are empty in the app. Nothing saves until you
                press Save.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close"
              className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-sunken disabled:opacity-40"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          {saved ? null : (
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setOver(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setOver(false);
                void pick(event.dataTransfer.files[0]);
              }}
              className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border-2 border-dashed transition-colors ${
                file ? "px-3 py-2.5" : "flex-col px-4 py-6 text-center"
              } ${over ? "border-caution bg-caution-soft/50" : "border-line-strong bg-sunken/40"}`}
            >
              <input
                ref={input}
                type="file"
                accept={SHEET_ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  void pick(picked);
                }}
              />
              <Button autoFocus loading={reading} disabled={saving} onClick={() => input.current?.click()}>
                {reading ? "Reading…" : file ? "Change file" : "Choose file"}
              </Button>
              {file ? (
                <p className="min-w-0 flex-1 break-words text-[13px] text-ink">{file.name}</p>
              ) : (
                <p className="text-[12px] leading-snug text-ink-muted">
                  or drop it here · the Excel file (.xlsx) or a CSV of the vans tab
                </p>
              )}
              {file && file.tabs.length > 1 ? (
                <label className="flex w-full items-center gap-2 text-[12px] font-semibold text-ink-muted sm:w-auto">
                  Tab
                  <select
                    value={tab}
                    disabled={saving}
                    onChange={(event) => {
                      startOver();
                      setTab(Number(event.target.value));
                    }}
                    className="min-h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-2 text-[16px] font-normal text-ink sm:max-w-56 sm:text-[13px]"
                  >
                    {file.tabs.map((each, index) => (
                      <option key={index} value={index}>
                        {each.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          )}
        </div>

        {saved ? (
          <div role="status" className="px-4 py-10 text-center">
            <p className="text-[17px] font-bold text-arrived">
              Saved {count(saved.details, "detail")} on {count(saved.vans, "van")}
            </p>
            <p className="mt-1 text-[13px] text-ink-muted">Tap a van&rsquo;s number in the list to see them.</p>
          </div>
        ) : file && !plan ? (
          <p className="px-4 py-10 text-center text-[13px] text-ink-muted">
            That tab has no “Van Code” column. Pick the vans tab above.
          </p>
        ) : plan && sheet ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <p className="px-4 py-3 text-[13px] leading-relaxed text-ink-muted">
              <strong className="font-semibold text-ink">{count(plan.matched, "van")}</strong> found in both ·{" "}
              {count(plan.fill.length, "empty detail")} to fill · {plan.differ.length} different ·{" "}
              {plan.same.toLocaleString("en-US")} already the same
            </p>
            {sheet.missing.length > 0 ? (
              <p className="mx-4 mb-3 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-[13px] text-ink">
                Not in this sheet, so left alone: {sheet.missing.join(", ")}.
              </p>
            ) : null}

            {plan.differ.length > 0 ? (
              <Section
                title="Already in the app, but different"
                count={plan.differ.length}
                hint="Replace with Excel’s, or keep the app’s?"
                action={
                  <Choice
                    label="Answer for all of them"
                    options={["Keep all", "Use Excel for all"]}
                    value={
                      plan.differ.every((item) => useExcel.has(item.id))
                        ? true
                        : plan.differ.some((item) => useExcel.has(item.id))
                          ? null
                          : false
                    }
                    disabled={saving}
                    onChange={(excel) => answer(plan.differ, excel)}
                  />
                }
              >
                {plan.differ.map((item) => (
                  <Question
                    key={item.id}
                    item={item}
                    options={["Keep app", "Use Excel"]}
                    value={useExcel.has(item.id)}
                    disabled={saving}
                    onChange={(excel) => answer([item], excel)}
                  />
                ))}
              </Section>
            ) : null}

            {plan.otherVehicle.length > 0 ? (
              <Section
                title="Different VIN"
                count={plan.otherVehicle.length}
                hint="Same van number, but the sheet’s VIN is another vehicle’s. Left out unless you say so."
              >
                {plan.otherVehicle.map(({ van, excelVin }) => (
                  <li key={van.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1 basis-56 text-[13px]">
                      <p className="tnum font-mono text-[14px] font-bold">{van.van}</p>
                      <Compare app={van.vin} excel={excelVin} />
                    </div>
                    <Choice
                      label={`${van.van}, different VIN`}
                      options={["Leave out", "Import anyway"]}
                      value={trusted.has(van.id)}
                      disabled={saving}
                      onChange={(yes) =>
                        setTrusted((was) => {
                          const next = new Set(was);
                          if (yes) next.add(van.id);
                          else next.delete(van.id);
                          return next;
                        })
                      }
                    />
                  </li>
                ))}
              </Section>
            ) : null}

            {plan.check.length > 0 ? (
              <Section
                title="Check these"
                count={plan.check.length}
                hint="They look like mistakes in the sheet. Left out unless you say so."
              >
                {plan.check.map((item) => (
                  <Question
                    key={item.id}
                    item={item}
                    options={[item.app ? "Keep app" : "Leave out", "Use Excel"]}
                    value={useExcel.has(item.id)}
                    disabled={saving}
                    onChange={(excel) => answer([item], excel)}
                  />
                ))}
              </Section>
            ) : null}

            {plan.tooLong.length > 0 ? (
              <Section title="Can’t be filled in" count={plan.tooLong.length} hint="Type a shorter version in the van’s Edit form.">
                {plan.tooLong.map((item) => (
                  <Question key={item.id} item={item} />
                ))}
              </Section>
            ) : null}

            {plan.fill.length > 0 ? (
              <Section title="Empty in the app, will be filled in" count={plan.fill.length}>
                {byVanOf(plan.fill).map(({ van, items }) => (
                  <li key={van.id} className="px-4 py-2.5 sm:flex sm:gap-4">
                    <p className="tnum font-mono text-[14px] font-bold sm:w-28 sm:shrink-0">
                      {van.van}
                      {van.active ? null : (
                        <span className="ml-1.5 font-sans text-[11px] font-semibold text-ink-muted sm:ml-0 sm:block">Returned</span>
                      )}
                    </p>
                    <dl className="mt-1 flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-[13px] sm:mt-0">
                      {items.map((item) => (
                        <div key={item.key} className="flex min-w-0 gap-1.5">
                          <dt className="shrink-0 text-ink-muted">{item.label}</dt>
                          <dd className="min-w-0 break-words font-semibold text-ink">{show(item, item.excel)}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </Section>
            ) : null}

            <VanList title="In the app, not in the sheet" hint="Left as they are." vans={plan.notInSheet} />
          </div>
        ) : null}

        <div className="space-y-2.5 border-t border-line px-4 py-3">
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p role="status" className="text-[13px] text-ink-muted">
              {plan && !saved
                ? details > 0
                  ? `${count(details, "detail")} on ${count(changes.length, "van")}`
                  : "Nothing to save"
                : ""}
            </p>
            <div className="ml-auto flex gap-2">
              {saved ? (
                <Button variant="primary" autoFocus className="max-sm:min-h-11" onClick={onClose}>
                  Done
                </Button>
              ) : (
                <>
                  <Button className="max-sm:min-h-11" onClick={onClose} disabled={saving}>
                    Cancel
                  </Button>
                  <Button variant="primary" className="max-sm:min-h-11" onClick={save} disabled={details === 0} loading={saving}>
                    {saving ? "Saving…" : details > 0 ? `Save ${count(details, "detail")}` : "Save"}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Section({
  title,
  count: total,
  hint,
  action,
  children,
}: {
  title: string;
  count: number;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-sunken px-4 py-2.5">
        <div className="min-w-0">
          <h3 className="text-[13px] font-bold text-ink">
            {title} <span className="tnum font-mono font-semibold text-ink-muted">{total.toLocaleString("en-US")}</span>
          </h3>
          {hint ? <p className="text-[12px] leading-snug text-ink-muted">{hint}</p> : null}
        </div>
        {action}
      </div>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

/** Both values, one above the other, so a single different character stands out. */
function Compare({ app, excel }: { app: string; excel: string }) {
  return (
    <dl className="mt-0.5 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[13px]">
      {app ? (
        <>
          <dt className="text-ink-muted">App</dt>
          <dd className="break-words font-semibold text-ink">{app}</dd>
        </>
      ) : null}
      <dt className="text-ink-muted">Excel</dt>
      <dd className="break-words font-semibold text-ink">{excel}</dd>
    </dl>
  );
}

/** One detail and its answer; without options, just the reason it cannot go in. */
function Question({
  item,
  options,
  value = false,
  disabled,
  onChange,
}: {
  item: ImportItem;
  options?: [string, string];
  value?: boolean;
  disabled?: boolean;
  onChange?: (excel: boolean) => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-[13px] text-ink-muted">
          <span className="tnum font-mono text-[14px] font-bold text-ink">{item.van.van}</span> · {item.label}
        </p>
        <Compare app={show(item, item.app)} excel={show(item, item.excel)} />
        {item.why ? <p className="mt-0.5 text-[12px] text-caution">{item.why}</p> : null}
      </div>
      {options && onChange ? (
        <Choice label={`${item.van.van}, ${item.label}`} options={options} value={value} disabled={disabled} onChange={onChange} />
      ) : null}
    </li>
  );
}

/** Two answers side by side. `null` is a mix of both, for the one that answers for all. */
function Choice({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: [string, string];
  value: boolean | null;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 rounded-lg border border-line-strong bg-surface p-0.5 text-[12px] font-semibold">
      {options.map((option, index) => {
        const on = value === (index === 1);
        return (
          <button
            key={option}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onChange(index === 1)}
            className={`min-h-10 rounded-md px-3 transition-colors sm:min-h-8 ${
              on ? (index === 1 ? "bg-caution-soft text-caution" : "bg-sunken text-ink") : "text-ink-muted hover:text-ink"
            }`}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

function VanList({ title, hint, vans }: { title: string; hint: string; vans: string[] }) {
  if (vans.length === 0) return null;
  return (
    <details className="border-t border-line bg-sunken/50">
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-[13px] font-bold text-ink">
        {title} <span className="tnum font-mono font-semibold text-ink-muted">{vans.length}</span>{" "}
        <span className="text-[12px] font-normal text-ink-muted">· {hint}</span>
      </summary>
      <p className="tnum px-4 pb-3 font-mono text-[13px] leading-relaxed text-ink-muted">{vans.join(", ")}</p>
    </details>
  );
}

function SheetIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 10h16M4 15h16M10 4v16" />
    </svg>
  );
}
