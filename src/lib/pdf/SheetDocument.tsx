import {
  Document,
  Page,
  Path,
  StyleSheet,
  Svg,
  Text,
  View,
} from "@react-pdf/renderer";
import { STATION_CODE, stationDateLabel } from "@/lib/constants";
import { boxHeading, type FormBox } from "@/lib/formBoxes";
import type { Mark, SheetRow } from "@/lib/sheet";

/**
 * The paper sheet, reproduced.
 *
 * This is the artefact the whole app exists to produce: the thing that gets
 * photographed and posted to the group at the end of the night. It is not
 * trying to look like the app. It is trying to look like the grid the closer has
 * been drawing by hand, so nobody reading it has to learn anything.
 *
 * Landscape, because the handover checks each need a column wide enough to
 * carry their own name — a sheet where you have to remember what the fourth
 * tick means is a sheet that gets read wrong at midnight.
 */

/**
 * Column widths, in percent of the printable width. They sum to 100.
 *
 * Re-cut when the checks went from seven to nine, and again from nine to
 * twelve, and it follows the settings screen now (checkWidth). Everything else gave up a little rather than the checks giving up a
 * lot, and a tick column is the one thing here that cannot be read wrong for
 * being narrow — it holds a single glyph.
 *
 * And once more for rescues, which took its 6% from the name and the van
 * issues — the two columns that wrap rather than overflow when they are
 * tight, so the cost is a taller row now and then rather than a cut word.
 */
const COLUMNS = {
  number: 3,
  name: 13,
  time: 6,
  /** "RESCUES" at the heading size, and "+120" comfortably under it. */
  rescues: 6,
  van: 5.5,
} as const;

/** What is left for the checks and the van issues between them. */
const SHARED = 66.5;
/** A4 on its side, less the margins, in points. */
const PRINTABLE = 793.9;

/**
 * How wide each check is, by how many there are. Twelve get the 4.25% they
 * always had, which fits "CHARGER" at the heading size. More are narrower,
 * and take a little from van issues; fewer leave the room to it.
 */
function checkWidth(count: number): number {
  return Math.min(4.25, 56 / Math.max(count, 1));
}

/** Small enough that a heading's longest word stays on one line. */
function headingSize(heading: string, width: number): number {
  const longest = Math.max(1, ...heading.split(/\s+/).map((word) => word.length));
  const room = (PRINTABLE * width) / 100 - 2.5;
  return Math.max(3.5, Math.min(6, room / (longest * 0.72)));
}

const INK = "#101820";
const MUTED = "#5b6673";
const LINE = "#c9d1da";
const HEAD = "#eef1f6";
const YES = "#0b7a52";
const NO = "#c8153f";

const styles = StyleSheet.create({
  page: {
    paddingTop: 26,
    paddingBottom: 30,
    paddingHorizontal: 24,
    fontSize: 8,
    fontFamily: "Helvetica",
    color: INK,
  },

  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    marginBottom: 10,
  },
  title: { fontSize: 15, fontFamily: "Helvetica-Bold", letterSpacing: 0.4 },
  subtitle: { fontSize: 9, color: MUTED, marginTop: 3 },
  date: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  dateRow: { textAlign: "right" },

  table: { borderWidth: 0.7, borderColor: LINE },
  headRow: {
    flexDirection: "row",
    backgroundColor: HEAD,
    borderBottomWidth: 0.7,
    borderBottomColor: LINE,
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: LINE,
    minHeight: 15,
  },
  headCell: {
    paddingVertical: 4,
    paddingHorizontal: 3,
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    letterSpacing: 0.3,
    borderRightWidth: 0.5,
    borderRightColor: LINE,
  },
  /* The check headings are the longest words in the narrowest columns, so they
     give up the letter-spacing and half a point of size to stay on one line. */
  checkHead: { letterSpacing: 0, paddingHorizontal: 1 },
  cell: {
    paddingVertical: 3.5,
    paddingHorizontal: 3,
    borderRightWidth: 0.5,
    borderRightColor: LINE,
  },
  centre: { textAlign: "center" },
  bold: { fontFamily: "Helvetica-Bold" },

  footer: {
    position: "absolute",
    bottom: 14,
    left: 24,
    right: 24,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: MUTED,
  },
});

/**
 * One handover check.
 *
 * Drawn rather than typed. The standard PDF fonts have no tick or cross in
 * them, so a literal "✓" comes out as a blank box on some readers and nothing
 * at all on others — which on this sheet would read as "not checked".
 */
function CheckMark({ value }: { value: Mark }) {
  if (value === "") return <Text style={styles.centre}> </Text>;

  return (
    <Svg
      viewBox="0 0 10 10"
      style={{ width: 7, height: 7, marginLeft: "auto", marginRight: "auto" }}
    >
      {value === "yes" ? (
        <Path
          d="M1.2 5.2 L3.9 8 L8.8 1.8"
          stroke={YES}
          strokeWidth={1.7}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ) : (
        <Path
          d="M1.8 1.8 L8.2 8.2 M8.2 1.8 L1.8 8.2"
          stroke={NO}
          strokeWidth={1.7}
          strokeLinecap="round"
          fill="none"
        />
      )}
    </Svg>
  );
}

function Head({
  label,
  width,
  centre,
  size,
}: {
  label: string;
  width: number;
  centre?: boolean;
  /** Set for a check: its heading is a long word in a narrow column. */
  size?: number;
}) {
  return (
    <View
      style={[styles.headCell, size ? [styles.checkHead, { fontSize: size }] : {}, { width: `${width}%` }]}
    >
      <Text
        style={centre ? styles.centre : undefined}
        // Sized so its words fit whole, so none of them is ever hyphenated.
        hyphenationCallback={size ? (word) => [word] : undefined}
      >
        {label}
      </Text>
    </View>
  );
}

export function SheetDocument({
  nightKey,
  managedBy,
  rows,
  boxes,
  autoClosedAt = null,
}: {
  nightKey: string;
  managedBy: string;
  rows: SheetRow[];
  /** The columns after van issues: the boxes above it on the form. */
  boxes: readonly FormBox[];
  /**
   * When the server closed this night because nobody pressed End Day, as a
   * station time ("4:05 AM"), or null for a night somebody closed by hand.
   *
   * Said on the sheet itself because the sheet travels on its own — it is
   * forwarded and printed, and whoever reads the N/A cells on it has to be able
   * to tell "nobody clocked him out" apart from "the closer left it blank".
   */
  autoClosedAt?: string | null;
}) {
  const check = checkWidth(boxes.length);
  const vanIssues = SHARED - check * boxes.length;
  const date = stationDateLabel(new Date(`${nightKey}T12:00:00Z`));

  return (
    <Document
      title={`Closing sheet ${nightKey}`}
      author={`Closing — ${STATION_CODE}`}
    >
      <Page size="A4" orientation="landscape" style={styles.page} wrap>
        <View style={styles.header} fixed>
          <View>
            <Text style={styles.title}>CLOSING SHEET</Text>
            <Text style={styles.subtitle}>
              {STATION_CODE} · {rows.length}{" "}
              {rows.length === 1 ? "driver" : "drivers"}
            </Text>
          </View>
          <View style={styles.dateRow}>
            <Text style={styles.date}>{date}</Text>
            <Text style={styles.subtitle}>Managed by {managedBy || "—"}</Text>
          </View>
        </View>

        <View style={styles.table}>
          {/* Repeated at the top of every page, so a second page is still
              readable on its own in a photograph. */}
          <View style={styles.headRow} fixed>
            <Head label="#" width={COLUMNS.number} centre />
            <Head label="NAME" width={COLUMNS.name} />
            <Head label="TIME" width={COLUMNS.time} centre />
            {/* Straight after the time, where the closer asked for it: the two
                numbers that say how a driver's night ended. */}
            <Head label="RESCUES" width={COLUMNS.rescues} centre />
            <Head label="VAN" width={COLUMNS.van} centre />
            {/* Next to the van it is about, not nine tick columns away at the
                far edge of a landscape page. Whoever picks this up in the
                morning is looking for which van needs dealing with, and the
                number and the fault are one fact — reading them apart meant
                tracking a row across the whole sheet with a finger. */}
            <Head label="VAN ISSUES" width={vanIssues} />
            {boxes.map((box) => (
              <Head
                key={box.id}
                label={boxHeading(box)}
                width={check}
                centre
                size={headingSize(boxHeading(box), check)}
              />
            ))}
          </View>

          {rows.map((row) => (
            <View key={row.number} style={styles.row} wrap={false}>
              <View style={[styles.cell, { width: `${COLUMNS.number}%` }]}>
                <Text style={styles.centre}>{row.number}</Text>
              </View>
              <View style={[styles.cell, { width: `${COLUMNS.name}%` }]}>
                <Text style={styles.bold}>{row.name}</Text>
              </View>
              <View style={[styles.cell, { width: `${COLUMNS.time}%` }]}>
                <Text style={styles.centre}>{row.time}</Text>
              </View>
              {/* Green for packages he picked up, red for packages taken off
                  him — the same pair as the tick and the cross. */}
              <View style={[styles.cell, { width: `${COLUMNS.rescues}%` }]}>
                <Text
                  style={[
                    styles.centre,
                    styles.bold,
                    row.rescueSign === "plus"
                      ? { color: YES }
                      : row.rescueSign === "minus"
                        ? { color: NO }
                        : {},
                  ]}
                >
                  {row.rescues}
                </Text>
              </View>
              <View style={[styles.cell, { width: `${COLUMNS.van}%` }]}>
                <Text style={styles.centre}>{row.van}</Text>
              </View>
              <View style={[styles.cell, { width: `${vanIssues}%` }]}>
                <Text>{row.vanIssues}</Text>
              </View>
              {boxes.map((box, index) => (
                <View key={box.id} style={[styles.cell, { width: `${check}%` }]}>
                  <CheckMark value={row.checks[index]} />
                </View>
              ))}
            </View>
          ))}
        </View>

        <View style={styles.footer} fixed>
          <Text>
            Closing — {STATION_CODE}
            {autoClosedAt
              ? `   ·   Auto-closed at ${autoClosedAt} — End Day was not pressed`
              : ""}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `${pageNumber} of ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
