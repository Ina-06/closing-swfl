import { None, Performance, Rescues, Tinted } from "@/components/closer/DispatchFacts";
import { METRICS } from "@/lib/constants";
import { onlyDvic, type WorkedDay } from "@/lib/trackRecord";

/** What a row of Before you start can say about a day already worked. */
export type RecordOf =
  | "dvic"
  | "productivity"
  | "infractions"
  | "quality"
  | "returns"
  | "rescues"
  | "notes"
  | "timeEdits";

/** One fact about one past day, in the look it has on the night itself. */
export function DayFact({ day, of }: { day: WorkedDay; of: RecordOf }) {
  const said = (field: "infractions" | "quality" | "returnsRaw" | "notes", between = ", ") =>
    day.entries.map((entry) => entry[field].trim()).filter(Boolean).join(between);

  if (of === "productivity") {
    const graded = day.entries.find((entry) => entry.performance || entry.metric);
    return graded ? (
      <Performance
        direction={graded.performance}
        metric={METRICS.find((option) => option.value === graded.metric)}
      />
    ) : (
      <None>Not set</None>
    );
  }
  if (of === "rescues") {
    return <Rescues count={day.entries.reduce((sum, entry) => sum + entry.rescues, 0)} />;
  }
  if (of === "returns") return said("returnsRaw") || <None />;
  if (of === "quality") {
    const quality = said("quality");
    return quality ? (
      <Tinted tone="border-caution-line bg-caution-soft font-semibold text-caution">{quality}</Tinted>
    ) : (
      <None />
    );
  }
  if (of === "timeEdits") {
    return day.timeEdits.length > 0 ? (
      <Tinted tone="whitespace-pre-line break-words border-bud-line bg-bud-soft font-mono text-[14px] text-bud">
        {day.timeEdits.join("\n\n")}
      </Tinted>
    ) : (
      <None />
    );
  }

  const text =
    of === "dvic"
      ? onlyDvic(day.faults).join(", ")
      : of === "notes"
        ? said("notes", "\n")
        : said("infractions");
  return text ? (
    <Tinted
      tone={`border-warn-line bg-warn-soft text-warn ${of === "notes" ? "whitespace-pre-line" : "font-semibold"}`}
    >
      {text}
    </Tinted>
  ) : (
    <None />
  );
}
