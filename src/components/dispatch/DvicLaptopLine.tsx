"use client";

import Link from "next/link";
import { stationTimeLabel } from "@/lib/constants";
import { useDvicLaptop } from "@/lib/db/dvic";
import { CONNECTOR_ALIVE_MS } from "@/lib/dvic";

/** Whether the laptop reading Cortex is working. One line, and only while the check is on. */
export function DvicLaptopLine() {
  const laptop = useDvicLaptop();
  if (!laptop) return null;
  const { connector, now } = laptop;

  const wrong = !connector
    ? "No DVIC laptop connected."
    : connector.state === "signedOut"
      ? "The DVIC laptop is signed out of Cortex. Sign in on it again."
      : connector.state === "blocked"
        ? "Cortex is asking for something on the DVIC laptop."
        : now - connector.lastSeenAt >= CONNECTOR_ALIVE_MS
          ? `The DVIC laptop has not answered since ${stationTimeLabel(new Date(connector.lastSeenAt))}.`
          : connector.state === "pageChanged"
            ? "The DVIC laptop cannot read the Cortex page."
            : null;

  return (
    <p role="status" className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-muted">
      <span
        aria-hidden="true"
        className={`size-2 shrink-0 rounded-full ${wrong ? "bg-warn" : "bg-arrived"}`}
      />
      <span className={wrong ? "font-semibold text-warn" : ""}>{wrong ?? "DVIC laptop connected"}</span>
      {!connector ? (
        <Link
          href="/dispatch/keys"
          className="inline-flex min-h-10 items-center font-semibold text-brand hover:underline"
        >
          Connect one
        </Link>
      ) : null}
    </p>
  );
}
