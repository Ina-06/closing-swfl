"use client";

import { useEffect, useState } from "react";
import type { History } from "@/app/api/dvic/history/route";
import { Button } from "@/components/ui/Button";
import { ErrorNote, Label, TextInput } from "@/components/ui/Field";
import { Fold } from "@/components/ui/Fold";
import { Segmented } from "@/components/ui/Segmented";
import { requestAuthed, saveBlob } from "@/lib/api";
import { stationNightKey } from "@/lib/constants";
import { MOST_NIGHTS, countHistory, nightPlus, weekOf, type HistoryCounts } from "@/lib/dvicHistory";

const read = async (from: string, to: string): Promise<History> =>
  (await requestAuthed(`/api/dvic/history?from=${from}&to=${to}`, { method: "GET" })).json();
const why = (error: unknown) => (error instanceof Error ? error.message : "That did not load. Try again.");

/** How the DVIC checks are doing, folded away until somebody wants to know. */
export function DvicHistory() {
  return (
    <Fold label="How it is going">
      <Week />
      <Download />
    </Fold>
  );
}

function Week() {
  const [back, setBack] = useState<"0" | "1">("0");
  const [counts, setCounts] = useState<Record<string, HistoryCounts>>({});
  const [error, setError] = useState<string | null>(null);
  const shown = counts[back];

  useEffect(() => {
    let live = true;
    const { from, to } = weekOf(stationNightKey(), Number(back));
    read(from, to)
      .then(({ vans }) => {
        if (!live) return;
        setCounts((was) => ({ ...was, [back]: countHistory(vans) }));
        setError(null);
      })
      .catch((problem: unknown) => {
        if (live) setError(why(problem));
      });
    return () => {
      live = false;
    };
  }, [back]);

  return (
    <div>
      <Segmented
        ariaLabel="Which week"
        tone="brand"
        fill
        value={back}
        onChange={setBack}
        options={[
          { key: "0", label: "This week" },
          { key: "1", label: "Last week" },
        ]}
      />
      {error ? (
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      ) : null}
      {shown ? (
        <dl className="mt-2 divide-y divide-line">
          {rows(shown).map(([label, value, note]) => (
            <div key={label} className="flex min-h-11 items-center justify-between gap-4 py-2">
              <dt className="min-w-0">
                <span className="block text-[15px] font-semibold text-ink">{label}</span>
                {note ? <span className="block text-[13px] leading-snug text-ink-muted">{note}</span> : null}
              </dt>
              <dd className="tnum shrink-0 text-[17px] font-bold text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      ) : error ? null : (
        <div className="mt-3 h-64 animate-pulse rounded-xl bg-sunken" aria-busy="true" />
      )}
    </div>
  );
}

const rows = (one: HistoryCounts): [label: string, value: string, note?: string][] => [
  ["Vans saved", `${one.vans}`],
  ["Post DVIC done", `${one.done}`],
  ["Post DVIC not done", `${one.notDone}`],
  ["Could not be checked", `${one.notChecked}`, "The laptop was off, signed out or could not read Cortex."],
  ["Checked for damage", `${one.looked}`, one.failed > 0 ? `${one.failed} more got no answer from Gemini.` : undefined],
  [
    "Possible damage found",
    `${one.findings}`,
    one.findings > 0
      ? `${one.real} real, ${one.notDamage} not damage, ${one.findings - one.real - one.notDamage} not answered.`
      : undefined,
  ],
  ["Vans with issues typed by the closer", `${one.typed}`, "Some of these may be damage the check missed."],
  ["Usual wait after saving a van", one.seconds === null ? "None yet" : `${one.seconds} seconds`],
  ["Gemini cost", `$${one.cost.toFixed(2)}`, "Worked out from Google's prices. The bill can differ a little."],
];

function Download() {
  const [{ from, to }, setRange] = useState(() => {
    const tonight = stationNightKey();
    return { from: nightPlus(tonight, -13), to: tonight };
  });
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wrong = !from || !to || from > to;
  const long = !wrong && nightPlus(from, MOST_NIGHTS - 1) < to;

  async function download() {
    setBusy(true);
    setSaid(null);
    setError(null);
    try {
      const history = await read(from, to);
      if (history.vans.length === 0) setSaid("There is nothing on those nights.");
      else {
        const file = { ...history, counts: countHistory(history.vans) };
        saveBlob(new Blob([JSON.stringify(file, null, 1)], { type: "application/json" }), `dvic-${from}-to-${to}.json`);
        setSaid(`Downloaded ${history.vans.length} ${history.vans.length === 1 ? "van" : "vans"}.`);
      }
    } catch (problem) {
      setError(why(problem));
    }
    setBusy(false);
  }

  const date = (id: "from" | "to", label: string, value: string) => (
    <div className="min-w-0">
      <Label htmlFor={`dvic-${id}`}>{label}</Label>
      <TextInput
        id={`dvic-${id}`}
        type="date"
        value={value}
        onChange={(event) => {
          setSaid(null);
          setError(null);
          setRange((was) => ({ ...was, [id]: event.target.value }));
        }}
        className="mt-1.5 min-h-12 appearance-none text-[16px]"
      />
    </div>
  );

  return (
    <section aria-labelledby="dvic-download" className="mt-3 border-t border-line pt-4">
      <h3 id="dvic-download" className="text-[17px] font-bold tracking-tight">
        Download the details
      </h3>
      <p className="mt-1 text-[14px] leading-relaxed text-ink-muted">
        One file with every van on these nights, what was found and what the closer answered. No driver names and no
        photos. Give it to Claude to tune the damage check.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {date("from", "First night", from)}
        {date("to", "Last night", to)}
      </div>
      <Button
        variant="primary"
        size="lg"
        className="mt-3 w-full"
        loading={busy}
        disabled={wrong || long}
        onClick={() => void download()}
      >
        Download
      </Button>
      <p aria-live="polite" className="mt-2 text-[14px] text-ink-muted empty:hidden">
        {wrong ? "Pick a first night that is before the last." : long ? `${MOST_NIGHTS} nights at most. Pick fewer.` : said}
      </p>
      {error ? (
        <div className="mt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
      ) : null}
    </section>
  );
}
