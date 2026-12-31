import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy: SWFL Post DVIC extension" };

const PARTS: [title: string, lines: string[]][] = [
  [
    "What it reads",
    [
      "On logistics.amazon.com only, in a tab it opens itself: the fleet list, and the inspections of a van whose closing form was saved tonight. That is the van's name and VIN, and each inspection's date, time, type, result, inspector's name and photos.",
      "It never reads passwords, cookies, sign-in pages, other websites or your browsing history, and it never changes anything on Amazon.",
    ],
  ],
  [
    "Where it goes",
    [
      "To the SWFL Closing app at swfl.app, over an encrypted connection, for the station's own closers and dispatchers.",
      "If the station has switched on the damage check, the photos are also sent to Google's Gemini API to look for damage. Nobody's name is sent with them.",
      "Nothing is sold, used for advertising, or given to anybody else.",
    ],
  ],
  [
    "How long it is kept",
    [
      "Photos are deleted the morning after. The date, time, result and inspector's name of each inspection, and what the damage check found, stay with that night's closing records.",
      "On the laptop the extension keeps only its name, its connection to the app and whether it is working. Removing the extension deletes them.",
    ],
  ],
  [
    "Limited use",
    [
      "The use of information received from the extension follows the Chrome Web Store User Data Policy, including the Limited Use requirements.",
    ],
  ],
  ["Questions", ["Ask your station's manager, or use the contact on the extension's page in the Chrome Web Store."]],
];

export default function DvicPrivacy() {
  return (
    <article className="space-y-8">
      <header>
        <h1 className="text-[30px] font-bold leading-tight tracking-tight">Privacy: SWFL Post DVIC</h1>
        <p className="mt-2 text-[16px] leading-relaxed text-ink-muted">
          A Chrome extension for one delivery station. It tells the closer whether each van&rsquo;s Post DVIC is done.
          Last changed 31 December 2026.
        </p>
      </header>
      {PARTS.map(([title, lines]) => (
        <section key={title}>
          <h2 className="text-[20px] font-bold tracking-tight">{title}</h2>
          {lines.map((line) => (
            <p key={line} className="mt-2 text-[16px] leading-relaxed text-ink">
              {line}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}
