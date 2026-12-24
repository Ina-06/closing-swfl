"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { QrIcon, QrModal } from "@/components/repairs/VanQr";
import { RegIcon, RegistrationModal } from "@/components/repairs/VanRegistration";
import { StatusChip } from "@/components/repairs/VansDatabase";
import { DealershipTag, NoteLine, PmBadge } from "@/components/repairs/VanNote";
import { activeRegistration } from "@/lib/regDocs";
import { stationDateKey } from "@/lib/constants";
import { daysLeftPhrase, daysUntil, registrationLabel, registrationState } from "@/lib/registration";
import { lockScroll } from "@/lib/scrollLock";
import { VAN_SPECS, specText } from "@/lib/vanSpecs";
import type { VanRecord } from "@/lib/types";

/**
 * Everything the vans database knows about the van the closer has just saved:
 * its status and any recall note, make, model, plate, VIN, vendor, the
 * details of lib/vanSpecs.ts (size, color, EZ Pass…), the registration date, and the QR and registration document to open.
 *
 * Opened from Details above the van box. Read-only — the closer changes a
 * van's note from Fleet, not from here.
 */
export function VanDetailsSheet({
  written,
  van,
  onClose,
}: {
  /** The number as it is on the closer's row. */
  written: string;
  /** Its record, or null when the database has no such van. */
  van: VanRecord | null;
  onClose: () => void;
}) {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [showing, setShowing] = useState<"qr" | "reg" | null>(null);
  const closeInner = useCallback(() => setShowing(null), []);

  /**
   * Esc is caught before the arrival sheet hears it (see its handler), so it
   * closes this and not the driver's sheet under it. With the QR or the
   * registration open over this, that one takes Esc itself.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (!showing) onClose();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    const unlockScroll = lockScroll();
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
      unlockScroll();
    };
  }, [onClose, showing]);

  if (!mounted) return null;

  const today = stationDateKey();
  const regDoc = van ? activeRegistration(van.registrationDocs) : null;

  return createPortal(
    <>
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
          aria-labelledby="van-details-title"
          className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[92dvh] flex-col overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-safe sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[460px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border"
        >
          <div className="px-4 pb-5 pt-2.5 sm:pt-4">
            <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-line-strong sm:hidden" />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                  Van details
                </p>
                <h2
                  id="van-details-title"
                  className="tnum mt-0.5 font-mono text-[26px] font-bold leading-tight tracking-tight text-ink"
                >
                  {van?.van ?? written}
                </h2>
                {van ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusChip van={van} />
                    {van.dealership ? <DealershipTag /> : null}
                    {van.note ? <PmBadge /> : null}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close van details"
                className="-mr-1.5 grid size-11 shrink-0 place-items-center rounded-xl text-ink-muted transition-colors hover:bg-sunken hover:text-ink"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="size-5" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            {!van ? (
              <p className="mt-4 rounded-xl border border-dashed border-line-strong bg-sunken/50 px-4 py-6 text-center text-[14px] text-ink-muted">
                <span className="tnum font-mono font-bold text-ink">{written}</span> is not in the
                vans database. Check the number against the pouch, or ask Fleet to add it.
              </p>
            ) : (
              <>
                {van.note || van.issue ? (
                  <div className="mt-4 space-y-2">
                    <NoteLine note={van.note} />
                    {van.issue ? (
                      <p className="flex items-start gap-1.5 rounded-lg border border-caution-line bg-caution-soft px-2.5 py-1.5 text-[13px] leading-snug">
                        <span className="shrink-0 font-semibold text-caution">Issue:</span>
                        <span className="min-w-0 break-words text-ink">{van.issue}</span>
                      </p>
                    ) : null}
                  </div>
                ) : null}

                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-line bg-sunken/40 p-3.5">
                  <Detail label="Make" value={van.make} />
                  <Detail label="Model" value={van.model} />
                  <Detail label="Plate" value={van.plate} mono />
                  <Detail label="Vendor #" value={van.vendorNumber} mono />
                  <Detail label="VIN" value={van.vin} mono wide />
                  <Detail label="Vendor" value={van.vendor} />
                  <div className="min-w-0">
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">
                      Registration
                    </dt>
                    <dd className="mt-0.5 text-[15px]">
                      <RegistrationDate expires={van.registrationExpires} today={today} />
                    </dd>
                  </div>
                  {VAN_SPECS.map((spec) => (
                    <Detail key={spec.key} label={spec.label} value={specText(spec.key, van[spec.key])} />
                  ))}
                </dl>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setShowing("qr")}
                    disabled={!van.qrPath}
                    aria-label={van.qrPath ? `Show QR for ${van.van}` : `No QR for ${van.van}`}
                    className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-[15px] font-semibold text-ink transition-colors hover:bg-sunken active:bg-sunken disabled:cursor-not-allowed disabled:text-ink-faint disabled:opacity-60"
                  >
                    <QrIcon className="size-5" />
                    {van.qrPath ? "QR code" : "No QR"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowing("reg")}
                    disabled={!regDoc}
                    aria-label={regDoc ? `Registration for ${van.van}` : `No registration for ${van.van}`}
                    className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-line-strong bg-surface text-[15px] font-semibold text-ink transition-colors hover:bg-sunken active:bg-sunken disabled:cursor-not-allowed disabled:text-ink-faint disabled:opacity-60"
                  >
                    <RegIcon className="size-5" />
                    {regDoc ? "Registration" : "No registration"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {van && showing === "qr" && van.qrPath ? <QrModal van={van} onClose={closeInner} /> : null}
      {van && showing === "reg" ? (
        <RegistrationModal van={van} canManage={false} onClose={closeInner} />
      ) : null}
    </>,
    document.body,
  );
}

function Detail({
  label,
  value,
  mono = false,
  wide = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">{label}</dt>
      <dd
        className={`mt-0.5 ${mono ? "break-all" : "break-words"} text-[15px] ${value ? "text-ink" : "text-ink-faint"} ${
          mono ? "tnum font-mono font-semibold" : ""
        }`}
      >
        {value || "—"}
      </dd>
    </div>
  );
}

function RegistrationDate({ expires, today }: { expires: string; today: string }) {
  const state = registrationState(expires, today);
  if (state === "none") return <span className="text-ink-faint">—</span>;
  const left = daysUntil(expires, today);
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span className={`tnum ${state === "expired" ? "font-semibold text-overdue" : "text-ink"}`}>
        {registrationLabel(expires)}
      </span>
      {state === "soon" || state === "expired" ? (
        <span
          className={`rounded-md border px-1.5 py-px text-[11px] font-bold ${
            state === "expired"
              ? "border-overdue-line bg-overdue-soft text-overdue"
              : "border-caution-line bg-caution-soft text-caution"
          }`}
        >
          {state === "expired" ? "Expired" : daysLeftPhrase(left)}
        </span>
      ) : null}
    </span>
  );
}
