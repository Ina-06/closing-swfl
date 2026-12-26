import type { Timestamp } from "firebase/firestore";
import type { ReturnsReason } from "@/lib/returns";
import type { CheckField, Metric, Scorecard } from "@/lib/constants";
import type { WeekCard } from "@/lib/scorecards";
import type { VanSpecs } from "@/lib/vanSpecs";

/**
 * A person on the roster. The full name is canonical and is copied onto the
 * session roster and onto every entry, so editing or removing someone here
 * never rewrites a sheet that has already been closed.
 */
export type Driver = {
  id: string;
  fullName: string;
  /** Normalised for matching a pasted line against this record. Never displayed. */
  nameKey: string;
  /**
   * His last scorecard tier, or null if nobody has set one.
   *
   * Unlike BUD, TRN and RES this one is about the person rather than the
   * night — it is the week Amazon graded, and it stays true until the next
   * card comes out — so it lives here, on the record, and is read off it
   * by the closer's phone rather than copied onto every entry.
   */
  scorecard: Scorecard | null;
  /** The weeks before this one, oldest first. See lib/scorecards. */
  scorecards: WeekCard[];
  createdAt: Timestamp | null;
};

/**
 * One line of tonight's roster, after matching.
 *
 * The three flags live here and nowhere else. They describe the night, not the
 * person — who is training or on rescues changes wave to wave — so they are
 * set on the roster and are not editable from the driver database.
 */
export type RosterEntry = {
  driverId: string;
  fullName: string;
  /** Leaves early. */
  isBud: boolean;
  /** Training tonight. */
  isTrainer: boolean;
  /** On rescues tonight. */
  isRescuer: boolean;
  /**
   * When he launched this morning — "C0", "W1" — or null. Comes across from
   * the opener's list when dispatch pulls it; see lib/waves. The closer's
   * cards read it from here by driverId rather than off a copy on the entry,
   * so a wave corrected on the roster is corrected everywhere at once.
   */
  wave: string | null;
  /**
   * The van the opener launched him in, as it stood when dispatch pulled the
   * opening. Only a fallback: his entry is pre-filled from the live opener
   * list, and kept in step with it — see lib/db/openerVans.
   */
  van: string;
  /** His route off the opening — "CX61" — or "". For reference. */
  route: string;
  /**
   * His name as the opener's list writes it, when that differs from the
   * database spelling in `fullName` — "" when it does not, or when he did not
   * come from the opening. What stops a pull from adding him a second time
   * under the other spelling, and what his van is looked up by.
   */
  openerName: string;
  /**
   * The wave the opener's list had for him the last time it was pulled. Lets a
   * pull tell the opener changing his wave (taken) from the dispatcher
   * changing it here (kept). Missing on rosters saved before this existed,
   * where it reads as `wave`.
   */
  openerWave: string | null;
  /**
   * The van and route the opener's list had for him the last time it was
   * pulled, for the same reason: while `van` still says the same as
   * `openerVan` nobody here has touched it, so a pull after a swap may move
   * it. Null when no pull has said — rosters saved before this existed, and
   * names pasted by hand.
   */
  openerVan: string | null;
  openerRoute: string | null;
  /**
   * The opener's sheet had "❌ Post DVIC" against him: he did not complete it
   * the night before, so the closer is told to remind him tonight.
   */
  postDvicMissed: boolean;
  /**
   * What the opener's sheet said about his DVIC, "⏰DVIC 82 sec", or "". The
   * closer's own phone reads the opening live; this is for a code issued only
   * for the closing, which cannot.
   */
  dvic: string;
};

/**
 * One driver on the morning's opener list.
 *
 * Lives under `openings/{nightKey}/rows`, one document each, so a paste on
 * the laptop and a tick on the phone at the same second never overwrite each
 * other. The night key flips at 4 AM, which is what gives the opener a blank
 * list every morning — nothing is deleted.
 */
export type OpenerRow = {
  id: string;
  wave: string | null;
  fullName: string;
  /** `fullName`, normalised — what a second paste is checked against. */
  nameKey: string;
  van: string;
  /** The route — "CX61", "TX98" — or "" if the sheet had none. */
  route: string;
  /** Under the name: "Trainee", then the sheet's faults as written, emoji and all. */
  notes: string[];
  /** The laptop's heads-up, shown above the name with ⚠️ — "" when there is none. */
  alert: string;
  /**
   * What a BUD is doing instead of a route — "Shuttle vans", "Help with
   * launch" — or "". Shown only while the wave is BUD, and goes with the spot
   * rather than the person when two drivers are swapped.
   */
  task: string;
  launched: boolean;
  launchedAt: Timestamp | null;
  /**
   * The van last copied onto each of tonight's entries for this driver, keyed
   * by entry id. A van here that differs from `van` means the opener changed
   * it since, and the entry follows; one that matches means the entry already
   * had it, and anything the closer typed after stands. See lib/db/openerVans.
   */
  vanSent: Record<string, string>;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  updatedBy: string;
};

/** When one wave starts. How many are on it is counted off the list. */
export type WaveTime = {
  wave: string;
  /** "5:55" — kept as typed. */
  time: string;
};

/** The note at the top of the opener's list: start times and spare vans. */
export type Opening = {
  /** Only the waves with a start time, in launch order. */
  waveTimes: WaveTime[];
  /** The old free-text spare vans line. No longer shown — see extraVansAdded. */
  extraVans: string;
  /**
   * Extra vans are worked out live: every Yes van not given to anyone on the
   * list. These are the opener's own changes on top — vans he put on by hand
   * (as written) and vans he took off (by vanKey).
   */
  extraVansAdded: string[];
  extraVansRemoved: string[];
  /** What the opener wants to say at this morning's stand up meeting. */
  talkingPoints: string;
};

/** One change to a driver's hours, open until it is submitted. See lib/timeEdits. */
export type TimeEdit = {
  id: string;
  driverId: string;
  /** Copied on, so an edit still names somebody no longer in the database. */
  fullName: string;
  /** As HR pasted it, line breaks and all. */
  text: string;
  /** The night it was written. */
  nightKey: string;
  /** When, in milliseconds, to order two from one night. */
  writtenAt: number;
  submitted: boolean;
  /** Who said so, or "" while it is open. */
  submittedBy: "" | "hr" | "closer";
  /** The night it was marked, or "" while it is open. */
  submittedNight: string;
};

export type SessionStatus = "open" | "allReturning" | "closed";

/**
 * Where a driver is in the close.
 *
 * Three states, not two. `arrived` is the van standing in the yard with the closer
 * at it, part-way through the handover; `clockedOut` is the handover finished
 * and the time on the record. Collapsing them meant tapping Arrived stamped a
 * time before anyone had looked at the van, which is not what happens.
 */
export type EntryStatus = "enroute" | "arrived" | "clockedOut";

/**
 * One driver's line on tonight's sheet.
 *
 * Split down the middle by who owns what: the dispatcher owns everything the
 * driver said on the phone, the closer owns everything that happened in the
 * yard. firestore.rules enforces that split, so a stale phone can never
 * overwrite a live edit on the other side.
 *
 * fullName is a copy, not a reference. Renaming or deleting a driver later
 * leaves this line reading exactly as it does tonight.
 */
export type Entry = {
  id: string;
  /** Row number on the PDF. Survives a deletion — it is max+1, not a count. */
  seq: number;
  driverId: string;
  fullName: string;
  isBud: boolean;
  isTrainer: boolean;
  isRescuer: boolean;

  // Dispatcher-owned
  /** Typed plainly, e.g. "9:45". Never parsed, never a picker. */
  eta: string;
  /** Verbatim, always. See lib/returns. */
  returnsRaw: string;
  returnsCount: number | null;
  returnsReasons: ReturnsReason[];
  returnsMismatch: boolean;
  performance: "up" | "down" | null;
  metric: Metric | null;
  infractions: string;
  /**
   * Quality issues dispatch has against him tonight — a missed photo, a
   * concession. Free text, written the same way infractions are.
   */
  quality: string;
  /** Signed, in packages: +23 he picked up, -11 taken off him. */
  rescues: number;
  /** Anything the closer needs to know about this driver. Surfaced on his card. */
  notes: string;
  /**
   * A clock-out the driver reported to the dispatcher, typed by hand.
   *
   * Separate from `clockOut` on purpose. That one is stamped by the server when
   * the closer clocks him out at the van; this one is hearsay relayed over the
   * phone, and the two should never be mistaken for each other.
   */
  clockOutManual: string;

  // Closer-owned
  /** Either side may set this — the dispatcher clocks out task drivers early. */
  status: EntryStatus;
  clockOut: Timestamp | null;
  van: string;
  /**
   * Whether there is anything wrong with the van at all.
   *
   * The same three states as the checks, and it is the gate in front of the two
   * fields below it: crossed means there is something to write, and the box and
   * the Grounded switch appear. Ticked means he looked and it is fine — which is
   * a different thing from nobody having looked, and the reason this is not a
   * plain boolean.
   */
  vanOk: boolean | null;
  /**
   * The van number the closer ticked as matching the DA's pouch, or "".
   *
   * The number itself rather than a yes/no, so the van changing — typed over,
   * cleared, or swapped by the opener — un-confirms it without anyone having
   * to remember to: it is confirmed only while this equals `van`.
   */
  vanConfirmed: string;
  vanIssues: string;
  /**
   * The van is off the road until someone deals with it.
   *
   * Two states, not the three the checks have. A check that nobody has looked
   * at yet is real information; a van nobody has grounded is simply not
   * grounded, and there is no third thing it could be.
   */
  grounded: boolean;
  fuel: boolean | null;
  key: boolean | null;
  charger: boolean | null;
  sharpie: boolean | null;
  mobile: boolean | null;
  snack: boolean | null;
  ankleBoots: boolean | null;
  iceCleats: boolean | null;
  lights: boolean | null;
  bungees: boolean | null;
  doors: boolean | null;
  tires: boolean | null;
  wiperFluid: boolean | null;
  coolant: boolean | null;
  sandBags: boolean | null;
  /** Boxes added on the settings screen, by box id — see lib/formBoxes. */
  extraChecks: Record<string, boolean>;
  /**
   * Boxes the app ticked because they were off his form that night: he had
   * them seven shifts in a row. See lib/boxStreaks.
   */
  assumedChecks: string[];
  /**
   * Turned up without being announced, and is not on tonight's roster either.
   *
   * Nobody knew he was coming — that is what the badge on both screens means,
   * and why it is worth one. A driver the closer gets to before the dispatcher does
   * is not this: his name is on the roster, he was expected, and the only thing
   * missing is the ETA the dispatcher has not typed yet.
   */
  addedByCloser: boolean;
  /** The place the row was made with, when the closer opened it. See lib/openedForms. */
  openedSeq: number | null;
  /**
   * A driver's second turn of the night, on a row of his own.
   *
   * He went back out and came in again, so there are two vans, two sets of
   * checks and two times against one name — and one row cannot hold that. This
   * one's time is typed rather than stamped: by the time the closer is putting it in
   * he is recording a trip, not standing at the end of one.
   *
   * Written once, when the row is created, and never touched again. It is a
   * fact about why the row exists.
   */
  secondTrip: boolean;

  updatedAt: Timestamp | null;
  updatedBy: string;
};

/**
 * The handover checks as stored.
 *
 * Keyed off CHECKS, so adding a seventh thing to look at is one line in
 * constants and a type error everywhere that has to render it.
 */
export type EntryChecks = Pick<Entry, CheckField>;

/** The dispatcher's half of an entry — the only fields this role may write. */
export type EntryDispatchFields = Pick<
  Entry,
  | "eta"
  | "returnsRaw"
  | "returnsCount"
  | "returnsReasons"
  | "returnsMismatch"
  | "performance"
  | "metric"
  | "infractions"
  | "quality"
  | "rescues"
  | "notes"
  | "clockOutManual"
  | "status"
>;

/**
 * One thing wrong with a van, on a list that outlives the night it came off.
 *
 * Everything on it is a copy, and that is the whole point. A repair is opened
 * on one night and closed on another, often weeks later, and by then the entry
 * it came from is buried in a closed session and the driver may not work here
 * any more. So the van number, the driver's name and the night are written
 * onto the task as text — the same reason `fullName` is copied onto an entry.
 * Nothing on this board ever has to go and look a night up, and no correction
 * made to a past sheet can change what a mechanic was asked to do.
 *
 * There is no reference back to the entry for the same reason. The task is the
 * record now.
 */
export type RepairTask = {
  id: string;
  /**
   * The whole job, as one line: "63 - Pass side out".
   *
   * For a task End Day posted this is the van number and then the van issues
   * column exactly as it reads on the PDF, GROUNDED and all. The board and the
   * sheet saying two different things about one van is the failure worth
   * designing against, so nothing is reworded on the way across.
   *
   * There is no van field beside it and no notes field under it. The van
   * number is the front of the line because that is how the yard says it, and
   * one box is one thing to fill in at midnight.
   */
  title: string;
  /** Posted by End Day, or typed on the board by hand. */
  source: "endDay" | "manual";
  /** The night it came off, `YYYY-MM-DD`, or "" for one typed here. */
  nightKey: string;
  /** Who brought the van in. "" for a task typed on the board. */
  driverName: string;
  /**
   * The line, normalised — what stops the same fault landing twice.
   *
   * End Day compares this against every task already on the board and drops
   * the ones that match something still open. A van that is broken for a week
   * is one line to tick off, not seven identical ones. See lib/repairs.
   */
  matchKey: string;
  done: boolean;
  /** When it was ticked off. The archive clock runs from here. */
  doneAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  updatedBy: string;
};

/**
 * The opener's note for a driver's next shift. See lib/driverNotes.
 *
 * `givenNight` is "" while it waits, then the night the closer clocked the
 * driver out with it on the sheet.
 */
export type DriverNote = {
  id: string;
  /** "" when only the name was on record; matched by `nameKey` then. */
  driverId: string;
  fullName: string;
  nameKey: string;
  text: string;
  givenNight: string;
};

/**
 * One line on today's list of spare vans and fuel cards.
 *
 * Typed by fleet/repairs each day, one by one, like a to-do list — "BR.03", "Card
 * 1142" — and not linked to the vans database. Vans and cards work the same
 * way, so they are one collection, but they are two lists on screen: someone
 * reaching for a spare van is not looking for a card.
 *
 * Every line belongs to the round it was written in, and only the current
 * round's lines are shown. End Day moves the round on, which is what empties
 * the list for the next day without deleting anything. See lib/fleetRound.
 */
export type FleetKind = "van" | "gasCard";

export type FleetItem = {
  id: string;
  /** Which of the two lists it is on. */
  kind: FleetKind;
  /** What is painted on the van or written on the card: "BR.03", "Card 1142". */
  label: string;
  /** The round it was written in — see `fleetMeta/round`. */
  round: string;
  /** Ticked off as used, by fleet/repairs or the closer. */
  used: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  updatedBy: string;
};

/**
 * A van in the station's vans database.
 *
 * Four facts, typed once by fleet/repairs. Each job on the repairs board looks its van
 * up here by the number at the front of the line, live, so correcting a VIN
 * here corrects every job card on that van.
 */
/**
 * One line of the MT inventory: a part kept on site, how many are on the
 * shelf, and the fewest there should ever be. Below the minimum is "low".
 */
export type InventoryItem = {
  id: string;
  name: string;
  quantity: number;
  minQuantity: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  updatedBy: string;
};

/** The details in lib/vanSpecs.ts are on here too, "" for not typed yet. */
export type VanRecord = VanSpecs & {
  id: string;
  /** "BR.03", as written. */
  van: string;
  vendor: string;
  vin: string;
  vendorNumber: string;
  /** Licence plate, upper case. "" for not typed yet. */
  plate: string;
  make: string;
  model: string;
  /**
   * A recall note: the van is still usable (its status is untouched) but
   * something is due on it. Any van with a note is listed under Recall, and
   * the opener is warned when he hands it out. "" for none. Written by the
   * Fleet login and the closer.
   */
  note: string;
  /**
   * The day the registration expires, `YYYY-MM-DD`, or "" for not typed yet.
   * The daily registration job emails the office and the vendor on each
   * of REMINDER_DAYS before it — see lib/registration.ts.
   */
  registrationExpires: string;
  /** `van`, normalised for lookup — see vanKey. */
  key: string;
  /**
   * Whether the van is still with the station. A returned van (false) is kept
   * for the record only: no registration reminders go out for it, its QR is
   * not offered, and the database lists it greyed out under Returned vans.
   * Absent on vans written before the field existed, which reads as true.
   * Flipped by the Repairs login only.
   */
  active: boolean;
  /**
   * What is wrong with a van that is still with us, or "" for nothing. A van
   * with an issue is "Yes, (issue)": still the station's, but not given out
   * on the opener's list. Absent on vans written before the field existed.
   */
  issue: string;
  /**
   * The open visit in `dealershipVisits` while the van is away for a repair,
   * or "" when it is here. Its status is untouched, but it cannot be given
   * out until somebody fills in when it came back. See lib/dealership.ts.
   */
  dealership: string;
  /**
   * The van's QR image in Storage, `vans/{id}/qr.{ext}`, or null for none.
   * Written only by /api/vans/qr — see lib/vanQr.ts.
   */
  qrPath: string | null;
  /** What the QR says, when it could be read on upload; null otherwise. */
  qrText: string | null;
  qrUpdatedAt: Timestamp | null;
  /**
   * Every registration document uploaded for the van, oldest first. At most
   * one is active — the one drivers are shown on reg.swfl.app. Older ones are
   * kept, inactive, rather than deleted. Written only by
   * /api/vans/registration — see lib/regDocs.ts.
   */
  registrationDocs: RegistrationDoc[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  updatedBy: string;
};

/** One van's trip to a dealership or workshop. See lib/dealership.ts. */
export type DealershipVisit = {
  id: string;
  vanId: string;
  /** As it was written the day it left, so the record outlives the van. */
  van: string;
  workshop: string;
  /** Often not known until later; "" until then. */
  po: string;
  /** What was wrong with it, kept here once it is cleared off the van. */
  issue: string;
  outAt: Timestamp | null;
  /** Null while it is away. */
  inAt: Timestamp | null;
  /** Whether the issue was resolved; null when there was none to ask about. */
  resolved: boolean | null;
};

export type RegistrationDoc = {
  /** Also the file's name in Storage: registrations/{vanId}/{id}.{ext}. */
  id: string;
  /** Only "registration" for now; the field leaves room for a lease or insurance card. */
  type: "registration";
  storagePath: string;
  /** What is stored — a HEIC upload is stored as image/jpeg. */
  contentType: string;
  /** What it was called on the computer it came from. */
  fileName: string;
  uploadedAt: Timestamp | null;
  /** The uploader's uid: role-repairs or role-dispatcher. */
  uploadedBy: string;
  active: boolean;
};

export type Session = {
  /** Document id and date, both `YYYY-MM-DD` — see stationNightKey. */
  date: string;
  managedBy: string;
  status: SessionStatus;
  totalExpected: number;
  /**
   * Tonight's roster, denormalised onto the session.
   *
   * Entries are created one at a time as drivers text in (Phase 3), so the
   * roster is what remembers who was expected and how they were flagged. It is
   * small — one wave — and read as part of the session document.
   */
  roster: RosterEntry[];
  /**
   * Notes the closer has left himself about drivers who have no row yet, by driverId.
   *
   * They live on the session rather than as entries because creating a row is
   * not a neutral act: a row means dispatch has heard from him, it takes his
   * name off the still-to-call-in list, and the next thing anyone does — the
   * dispatcher entering him properly — would add a *second* row for the same
   * driver. Half of what the closer wants to write down is about a driver nobody has
   * heard from yet, so the note has to be able to exist before the row does.
   *
   * It moves onto the entry the moment one is created, wherever it is created
   * from. Until then it shows on his dashed card, and the driver stays exactly
   * what he is: on the roster, still out, not yet entered.
   */
  rosterNotes: Record<string, string>;
  /**
   * What HR has changed about a driver's hours, by driverId, pasted verbatim.
   *
   * Keyed by driver rather than by entry, and deliberately never copied onto
   * one. Three reasons, and they are the same three every time:
   *
   *   - HR writes hours before the wave is back and often before the driver has
   *     phoned in at all, so there is frequently no row to write on;
   *   - a driver's second trip is a second row under one name, and his hours
   *     were edited once, for the man, not twice, once per van;
   *   - a row removed in error must not take the edit with it. Nothing in this
   *     app can delete a session, so a note on one is the safest place it can be.
   *
   * Separate from `notes`, which is the amber strip and is shared between the
   * desk and the yard. That one is about the handover — take his badge, the ramp
   * is jammed. This one is a payroll correction, it arrives already written in
   * HR's own words, and letting either overwrite the other would be losing
   * something somebody typed on purpose.
   *
   * Multi-line, because it is pasted. Every place that renders it keeps the
   * breaks.
   */
  timeEdits: Record<string, string>;
  /**
   * One thing everybody needs to hear tonight, written once.
   *
   * Not forty copies of the same note. The gate code changed, the fuel card is
   * in the office, nobody parks on the north side — that is a fact about the
   * night, not about any one driver, and writing it onto every row would mean
   * forty writes to say it and forty more to take it back, with no way to tell
   * it apart afterwards from something somebody wrote about one man.
   *
   * So it lives here, beside the roster it applies to, and both screens render
   * it in blue: amber is what this driver did, blue is what the station is
   * saying. Either side may write it — whoever knows the thing says it — and
   * clearing the box takes it off both screens at once.
   */
  broadcastNote: string;
  /**
   * The same for one wave, by wave. Read off the roster's waves, so a driver
   * moved into the wave gets it and one moved out loses it.
   */
  waveNotes: Record<string, string>;
  allReturningAt: Timestamp | null;
  closedAt: Timestamp | null;
  /**
   * Who closed the night: the closer pressing End Day, or the server at the
   * 4 AM rollover because nobody did. Null on an open night and on every night
   * closed before this field existed — those were all End Day, but the app does
   * not claim to know it.
   *
   * Written by the Admin SDK as "auto" only. A client may write "manual" and
   * nothing else — see firestore.rules.
   */
  closedBy: "manual" | "auto" | null;
  /** The PDF filed in Storage for the latest close, or null if none yet. */
  archivedPdf: ArchivedPdf | null;
  /**
   * Every PDF ever filed for this night, oldest first.
   *
   * A night reopened and closed again files a new one and keeps the old: the
   * sheet that went to the group at midnight and the corrected one from the
   * morning are both things somebody may need to see.
   */
  pdfVersions: ArchivedPdf[];
};

/**
 * One PDF filed in Storage. Written only by the server.
 *
 * `closedAt` is the close it was filed for, copied off the session at the time.
 * It is how anything can tell whether the latest close has its copy yet: a
 * night reopened and closed again has a new closedAt, its archivedPdf still
 * carries the old one, and the mismatch is what says "file another".
 */
export type ArchivedPdf = {
  /** Object path in the bucket, `sheets/{night}/closing-{night}-{stamp}.pdf`. */
  path: string;
  at: Timestamp | null;
  /** The uid that asked for it, or "system" for the 4 AM job. */
  by: string;
  /** Filed by the 4 AM job rather than by End Day. */
  auto: boolean;
  rows: number;
  closedAt: Timestamp | null;
};
