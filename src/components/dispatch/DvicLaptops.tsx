"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/ui/Button";
import { ErrorNote, Label, TextInput } from "@/components/ui/Field";
import type { LaptopRow } from "@/app/api/dvic/connect/route";
import { requestAuthed } from "@/lib/api";
import { stationDayTimeLabel, stationTimeLabel } from "@/lib/constants";
import { CONNECTOR_ALIVE_MS } from "@/lib/dvic";

const PATH = "/api/dvic/connect";
const EVERY_MS = 15_000;

type Pairing = { code: string; expiresAt: number };

/**
 * The laptops that read Cortex for the closer: connect one, see it is
 * working, cut one off. The code is typed into the extension once.
 */
export function DvicLaptops() {
  const [list, setList] = useState<{ laptops: LaptopRow[]; at: number } | null>(null);
  const [label, setLabel] = useState("");
  const [pairing, setPairing] = useState<(Pairing & { known: string[] }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const response = await requestAuthed(PATH, { method: "GET" });
    setList(await response.json());
  }, []);

  useEffect(() => {
    let live = true;
    const read = () =>
      load().catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : "Could not load the laptops.");
      });
    void read();
    // Faster while a code is waiting to be typed in, so it is seen to work.
    const timer = setInterval(() => void read(), pairing ? 3_000 : EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [load, pairing]);

  const joined = pairing
    ? list?.laptops.find((laptop) => !pairing.known.includes(laptop.id))
    : undefined;

  async function run(what: string, action: () => Promise<void>, failed: string) {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : failed);
    } finally {
      setBusy(null);
    }
  }

  const connect = () =>
    run(
      "connect",
      async () => {
        const response = await requestAuthed(PATH, { method: "POST", json: { label } });
        const made: Pairing = await response.json();
        setPairing({ ...made, known: list?.laptops.map((laptop) => laptop.id) ?? [] });
        setLabel("");
        setCopied(false);
      },
      "Could not make a code.",
    );

  async function copy(code: string) {
    setError(null);
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setError("Could not copy. Type it in from the screen instead.");
    }
  }

  const disconnect = (id: string) =>
    run(
      id,
      async () => {
        await requestAuthed(PATH, { method: "DELETE", json: { id } });
        setAsking(null);
        await load();
      },
      "Could not disconnect that laptop.",
    );

  return (
    <section aria-labelledby="dvic-laptops" className="space-y-3">
      <header>
        <h2 id="dvic-laptops" className="text-[19px] font-bold tracking-tight">
          DVIC laptops
        </h2>
        <p className="mt-1 max-w-prose text-[14px] leading-relaxed text-ink-muted">
          A laptop with Cortex open tells the closer whether each van&rsquo;s Post DVIC is done.
          You only connect it once. After that, leave it on, plugged in and signed in to Cortex
          until End Day.
        </p>
        <a href="/help/dvic-laptop" target="_blank" rel="noreferrer" className={buttonClass("secondary", "md", "mt-3")}>
          How to set one up
        </a>
      </header>

      {pairing ? (
        <div className="rounded-xl border border-brand-line bg-brand-soft px-5 py-5 text-center">
          {joined ? (
            <p role="status" className="text-[17px] font-bold text-ink">
              {joined.label} is connected
            </p>
          ) : (
            <>
              <p className="text-[12px] font-semibold uppercase tracking-[0.1em] text-brand">
                Put this into the extension
              </p>
              <p className="tnum mt-2 font-mono text-[34px] font-bold leading-none tracking-[0.1em] text-ink">
                {pairing.code.slice(0, 4)} {pairing.code.slice(4)}
              </p>
              <p className="mt-3 text-[13px] text-ink-muted">
                Works once, until {stationTimeLabel(new Date(pairing.expiresAt))}.
              </p>
            </>
          )}
          <div className="mt-4 flex justify-center gap-2">
            {joined ? null : (
              <Button variant="primary" size="lg" onClick={() => void copy(pairing.code)}>
                {copied ? "Copied" : "Copy the code"}
              </Button>
            )}
            <Button size="lg" onClick={() => setPairing(null)}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface px-5 py-4"
          onSubmit={(event) => {
            event.preventDefault();
            void connect();
          }}
        >
          <div className="min-w-[220px] flex-1">
            <Label htmlFor="laptop-name">Whose laptop is it</Label>
            <TextInput
              id="laptop-name"
              value={label}
              maxLength={40}
              autoComplete="off"
              placeholder="Office laptop"
              onChange={(event) => setLabel(event.target.value)}
              className="mt-2 min-h-12"
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={busy === "connect"}
            disabled={!label.trim()}
          >
            Connect a laptop
          </Button>
        </form>
      )}

      {error ? <ErrorNote>{error}</ErrorNote> : null}

      {list === null ? (
        error ? null : (
          <div className="h-16 animate-pulse rounded-xl border border-line bg-surface" />
        )
      ) : list.laptops.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-6 text-center text-[13px] text-ink-muted">
          No laptop connected yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {list.laptops.map((laptop) => {
            const state = stateOf(laptop, list.at);
            return (
              <li
                key={laptop.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${state.tone}`}
                    >
                      {state.label}
                    </span>
                    <span className="break-words text-[14px] font-semibold">{laptop.label}</span>
                  </p>
                  <p className="mt-1 text-[12px] text-ink-muted">
                    {laptop.lastSeenAt
                      ? `Last seen ${stationDayTimeLabel(new Date(laptop.lastSeenAt))}`
                      : `Connected ${stationDayTimeLabel(new Date(laptop.createdAt))}, not heard from yet`}
                  </p>
                </div>
                {asking === laptop.id ? (
                  <div className="flex gap-2">
                    <Button onClick={() => setAsking(null)}>Keep it</Button>
                    <Button
                      className="text-overdue"
                      loading={busy === laptop.id}
                      onClick={() => void disconnect(laptop.id)}
                    >
                      Yes, disconnect
                    </Button>
                  </div>
                ) : (
                  <Button onClick={() => setAsking(laptop.id)}>Disconnect</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function stateOf(laptop: LaptopRow, now: number) {
  const quiet = "border-line bg-sunken text-ink-muted";
  const amber = "border-warn-line bg-warn-soft text-warn";
  if (laptop.lastSeenAt === null) return { label: "New", tone: quiet };
  if (now - laptop.lastSeenAt >= CONNECTOR_ALIVE_MS) return { label: "Not answering", tone: quiet };
  if (laptop.state === "ok") {
    return { label: "Working", tone: "border-arrived-line bg-arrived-soft text-arrived" };
  }
  return {
    label:
      laptop.state === "signedOut"
        ? "Signed out of Cortex"
        : laptop.state === "blocked"
          ? "Cortex needs attention"
          : "Cannot read Cortex",
    tone: amber,
  };
}
