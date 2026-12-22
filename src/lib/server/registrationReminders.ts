import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase/admin";
import { stationDateKey } from "@/lib/constants";
import {
  daysUntil,
  dueReminder,
  isEmail,
  isRegistrationDate,
  markSent,
  registrationLabel,
  vendorKey,
} from "@/lib/registration";
import { emailList, escapeHtml, sendEmail } from "@/lib/server/email";

/**
 * The daily registration reminders: 4, 3, 2 and 1 weeks, then 5, 3, 2 and 1
 * days before a van's registration expires (REMINDER_DAYS), one email to the
 * office and one to that van's vendor. Saving the renewed date stops them.
 *
 * Who gets them is typed in the app by the Repairs login — Vans database →
 * Registration emails — so no address sits in the repo:
 *
 *   emailSettings/registration   `team`: the SWFL addresses, every reminder.
 *   vendorContacts/{id}          a vendor's name and addresses. Matched to the
 *                                vans database's Vendor column, ignoring case
 *                                and extra spaces.
 *
 * What has been sent is kept in vanRegistrationNotices, one document per van
 * per expiry date, with the office's and the vendor's steps apart — a vendor
 * send that failed is retried tomorrow without emailing the office twice.
 * Changing a van's registration date starts a new document, so the renewed
 * registration gets its own reminders next year. Clients never read or write
 * the collection; firestore.rules denies it by the catch-all.
 */

const NOTICES = "vanRegistrationNotices";

type Notice = { office: number[]; vendor: number[] };

export type ReminderSummary = {
  dryRun: boolean;
  today: string;
  sent: { van: string; daysLeft: number; to: "office" | "vendor"; recipients: string[] }[];
  /** A vendor reminder was due, but there is no address for that vendor. */
  noVendorEmail: { van: string; vendor: string }[];
  errors: { van: string; to: "office" | "vendor" | "van"; message: string }[];
  /** Configuration problems that stop part of the job. */
  config: string[];
};

function addresses(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && isEmail(item))
    : [];
}

/** Each vendor's addresses, by vendorKey of its name. */
async function vendorEmails(db: Firestore): Promise<Map<string, string[]>> {
  const snapshot = await db.collection("vendorContacts").get();
  const map = new Map<string, string[]>();
  for (const doc of snapshot.docs) {
    const data = doc.data();
    const key = vendorKey(typeof data.name === "string" ? data.name : "");
    const list = addresses(data.emails);
    if (key && list.length > 0) map.set(key, [...new Set([...(map.get(key) ?? []), ...list])]);
  }
  return map;
}

function numbers(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((item): item is number => typeof item === "number") : [];
}

type Van = {
  id: string;
  van: string;
  vendor: string;
  vin: string;
  vendorNumber: string;
  expires: string;
};

/** The email, worded for whoever it is to. */
/** Where the vendor mails the new decals. */
const DECAL_ADDRESS = ["3 Waterford Way, Unit 301", "Manchester, NH 03102"];

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** "tomorrow", "in two days" — the vendor letter spells the number out. */
function spelledWhen(daysLeft: number): string {
  if (daysLeft === 1) return "tomorrow";
  return `in ${NUMBER_WORDS[daysLeft] ?? daysLeft} days`;
}

/** "November 27, 2026" — the full month, for the vendor letter. */
function registrationLongLabel(expires: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${expires}T12:00:00Z`));
}

function compose(
  van: Van,
  daysLeft: number,
  audience: "office" | "vendor",
  vendorTo: string[],
  /** The vendor's email was tried this run and refused. */
  vendorFailed: boolean,
) {
  const when = daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
  const date = registrationLabel(van.expires);
  const subject = `Registration for van ${van.van} expires ${when} (${date})`;

  const facts: [string, string][] = [
    ["Van", van.van],
    ["Vendor", van.vendor || "—"],
    ["VIN", van.vin || "—"],
    ["Vendor #", van.vendorNumber || "—"],
    ["Registration expires", `${date} — ${when}`],
  ];

  const closing =
    audience === "vendor"
      ? ""
      : van.vendor
        ? vendorFailed
          ? `The reminder to the vendor (${van.vendor}) at ${vendorTo.join(", ")} did not go through — it will be tried again tomorrow.`
          : vendorTo.length > 0
          ? `The vendor (${van.vendor}) has been sent the same reminder at ${vendorTo.join(", ")}.`
          : `There is no email on file for the vendor "${van.vendor}", so they were not sent this reminder.`
        : "This van has no vendor in the vans database, so no vendor was sent this reminder.";

  const rows = facts
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#6b6b6b;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:4px 0;font-weight:600;color:#1a1a1a">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const table = `<table style="border-collapse:collapse;font-size:14px;margin:0 0 16px">${rows}</table>`;
  const factLines = facts.map(([label, value]) => `${label}: ${value}`);

  if (audience === "vendor") {
    const opening = `The registration for the van below expires ${spelledWhen(daysLeft)}, on ${registrationLongLabel(van.expires)}. Please arrange for its renewal before the expiration date and:`;
    const asks = [
      "Send the updated registration in PDF format by replying to this email.",
      "Mail the new registration decals to the following address:",
    ];
    const thanks = "Thank you for your prompt attention to this matter.";

    const text = [
      opening,
      "",
      ...factLines,
      "",
      ...asks.map((ask) => `* ${ask}`),
      "",
      ...DECAL_ADDRESS,
      "",
      thanks,
    ].join("\n");

    const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">
<p style="margin:0 0 16px">${escapeHtml(opening)}</p>
${table}
<ul style="margin:0 0 16px;padding-left:20px">${asks.map((ask) => `<li style="margin:0 0 4px">${escapeHtml(ask)}</li>`).join("")}</ul>
<p style="margin:0 0 16px;font-weight:600">${DECAL_ADDRESS.map(escapeHtml).join("<br>")}</p>
<p style="margin:0">${escapeHtml(thanks)}</p>
</div>`;

    return { subject, text, html };
  }

  const opening = `The registration for van ${van.van} expires ${when}, on ${date}.`;

  const text = [
    opening,
    "",
    ...factLines,
    ...(closing ? ["", closing] : []),
  ].join("\n");

  const html = `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">
<p style="margin:0 0 16px">${escapeHtml(opening)}</p>
${table}
${closing ? `<p style="margin:0;color:#6b6b6b;font-size:13px">${escapeHtml(closing)}</p>` : ""}
</div>`;

  return { subject, text, html };
}

export async function sendRegistrationReminders({
  dryRun = false,
}: { dryRun?: boolean } = {}): Promise<ReminderSummary> {
  const today = stationDateKey();
  const summary: ReminderSummary = {
    dryRun,
    today,
    sent: [],
    noVendorEmail: [],
    errors: [],
    config: [],
  };

  const db = getAdminDb();
  const [settings, vendorMap, snapshot] = await Promise.all([
    db.collection("emailSettings").doc("registration").get(),
    vendorEmails(db),
    db.collection("vans").get(),
  ]);

  const office = addresses(settings.data()?.team);
  if (office.length === 0) {
    summary.config.push("No SWFL team addresses — the team will not be emailed.");
  }
  if (vendorMap.size === 0) {
    summary.config.push("No vendor addresses — no vendor will be emailed.");
  }
  const replyTo = emailList(process.env.REGISTRATION_EMAIL_REPLY_TO);

  for (const doc of snapshot.docs) {
    const data = doc.data();
    // A returned van is archive only: nobody is renewing its registration.
    if (data.active === false) continue;
    const string = (value: unknown) => (typeof value === "string" ? value : "");
    const van: Van = {
      id: doc.id,
      van: string(data.van),
      vendor: string(data.vendor).trim(),
      vin: string(data.vin),
      vendorNumber: string(data.vendorNumber),
      expires: string(data.registrationExpires),
    };
    if (!isRegistrationDate(van.expires)) continue;

    const daysLeft = daysUntil(van.expires, today);
    // Cheap check before any read: nothing is due outside the window.
    if (dueReminder(daysLeft, []) === null) continue;

    try {
      const noticeRef = db.collection(NOTICES).doc(`${van.id}_${van.expires}`);
      const noticeData = (await noticeRef.get()).data() ?? {};
      const notice: Notice = {
        office: numbers(noticeData.office),
        vendor: numbers(noticeData.vendor),
      };

      const vendorTo = van.vendor ? (vendorMap.get(vendorKey(van.vendor)) ?? []) : [];
      const officeDue = office.length > 0 && dueReminder(daysLeft, notice.office) !== null;
      const vendorDue = dueReminder(daysLeft, notice.vendor) !== null;

      if (vendorDue && van.vendor && vendorTo.length === 0) {
        summary.noVendorEmail.push({ van: van.van, vendor: van.vendor });
      }

      const sends: { to: "office" | "vendor"; recipients: string[] }[] = [];
      if (vendorDue && vendorTo.length > 0) sends.push({ to: "vendor", recipients: vendorTo });
      if (officeDue) sends.push({ to: "office", recipients: office });

      // The vendor goes first, so the office email can say truthfully
      // whether the vendor's went through.
      let vendorFailed = false;
      for (const send of sends) {
        if (dryRun) {
          summary.sent.push({ van: van.van, daysLeft, ...send });
          continue;
        }
        try {
          await sendEmail({
            to: send.recipients,
            replyTo,
            ...compose(van, daysLeft, send.to, vendorTo, vendorFailed),
            idempotencyKey: `registration-${van.id}-${van.expires}-${daysLeft}-${send.to}`,
          });
          notice[send.to] = markSent(daysLeft, notice[send.to]);
          await noticeRef.set(
            {
              van: van.van,
              expires: van.expires,
              [send.to]: notice[send.to],
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          summary.sent.push({ van: van.van, daysLeft, ...send });
        } catch (error) {
          if (send.to === "vendor") vendorFailed = true;
          summary.errors.push({
            van: van.van,
            to: send.to,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    } catch (error) {
      summary.errors.push({
        van: van.van,
        to: "van",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return summary;
}
