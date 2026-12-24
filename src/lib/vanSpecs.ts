/**
 * What a van is, past the columns of the vans database: the details that
 * fold out under its row in Fleet and show in the closer's van details.
 *
 * One list, so the form, the row and the closer's sheet cannot drift apart. A
 * new one goes here, on VanRecord, and in specsOk() in firestore.rules.
 *
 * Plain text, "" for not typed yet: the station's own sheet is where these
 * come from, and it says "Yes", "N/A" or a tag number as it likes. The ones
 * with `options` are picked from a dropdown and are one of those or "".
 */
export const VAN_SPECS = [
  { key: "size", label: "Size" },
  { key: "type", label: "Type" },
  { key: "type2", label: "Type2" },
  { key: "year", label: "Year", numeric: true },
  { key: "color", label: "Color" },
  { key: "fuelType", label: "Fuel Type" },
  { key: "telematics", label: "Netradyne/Geotab" },
  { key: "ezPass", label: "EZ Pass" },
  { key: "odometerReceived", label: "Odometer when received", numeric: true },
  { key: "snowTires", label: "Snow Tires" },
  { key: "partitioned", label: "Partitioned", options: ["Yes", "No", "Removed"] },
  { key: "damages", label: "Damages", options: ["Yes", "No", "Repaired"] },
] as const satisfies readonly {
  key: string;
  label: string;
  numeric?: boolean;
  options?: readonly string[];
}[];

export type VanSpecKey = (typeof VAN_SPECS)[number]["key"];
export type VanSpecs = Record<VanSpecKey, string>;

/** What a detail may be picked from, or null for one that is typed. */
export function specOptions(key: string): readonly string[] | null {
  const spec = VAN_SPECS.find((each) => each.key === key);
  return spec && "options" in spec ? spec.options : null;
}

/** The longest one may be. firestore.rules holds the same line. */
export const VAN_SPEC_MAX = 60;

/** Every spec, read by `read` — for building one of these from anything. */
export function vanSpecs(read: (key: VanSpecKey) => string): VanSpecs {
  return Object.fromEntries(VAN_SPECS.map(({ key }) => [key, read(key)])) as VanSpecs;
}

/** As it is shown: a bare odometer figure gets its commas, 45210 → 45,210. */
export function specText(key: VanSpecKey, value: string): string {
  return key === "odometerReceived" && /^\d+$/.test(value)
    ? value.replace(/\B(?=(\d{3})+$)/g, ",")
    : value;
}
