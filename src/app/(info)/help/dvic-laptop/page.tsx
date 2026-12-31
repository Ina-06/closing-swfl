import type { Metadata } from "next";

export const metadata: Metadata = { title: "Setting up the DVIC laptop" };

const SETUP = [
  ["Sign in to Cortex", "In Chrome on the dispatch laptop, and check that you can open the list of vehicles."],
  ["Add the extension", "Open the link your manager sent you, press Add to Chrome, then pin SWFL Post DVIC so you can see its icon."],
  ["Get a code", "In Closing, open Dispatch, then Codes. Under DVIC laptops, name the laptop and press Connect a laptop."],
  ["Type in the code", "Click the extension's icon and put in the 8 digits within 10 minutes. You only do this once."],
] as const;

const NIGHT = [
  "Keep the laptop on, plugged in and online, with the lid open.",
  "Keep Chrome open and signed in to Cortex.",
  "Leave the Cortex tab it opens alone. Use another tab for your own work.",
  "Stop at End Day, not before.",
];

const WRONG = [
  ["Sign in to Cortex", "Press Open Cortex and sign in as you always do. It carries on by itself."],
  ["Cortex needs you", "Press Open Cortex and do what the page asks."],
  ["Cannot reach Closing", "Check the internet. It keeps trying by itself."],
  ["Connect this laptop again", "It was disconnected. Get a new code in Dispatch, under Codes."],
] as const;

export default function DvicLaptopGuide() {
  return (
    <article className="space-y-9">
      <header>
        <h1 className="text-[30px] font-bold leading-tight tracking-tight">Setting up the DVIC laptop</h1>
        <p className="mt-2 text-[16px] leading-relaxed text-ink-muted">
          This laptop looks up each van&rsquo;s Post DVIC in Cortex, so the closer sees whether it is done.
        </p>
      </header>

      <section aria-labelledby="setup">
        <h2 id="setup" className="text-[20px] font-bold tracking-tight">Once, on a new laptop</h2>
        <ol className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface px-5">
          {SETUP.map(([title, line], index) => (
            <li key={title} className="flex gap-4 py-4">
              <span aria-hidden="true" className="tnum w-5 shrink-0 text-[20px] font-bold leading-snug text-brand">
                {index + 1}
              </span>
              <div>
                <p className="text-[16px] font-bold leading-snug text-ink">{title}</p>
                <p className="mt-0.5 text-[15px] leading-relaxed text-ink-muted">{line}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="night">
        <h2 id="night" className="text-[20px] font-bold tracking-tight">Every night</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[16px] leading-relaxed text-ink marker:text-ink-faint">
          {NIGHT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="wrong">
        <h2 id="wrong" className="text-[20px] font-bold tracking-tight">When its icon shows a “!”</h2>
        <p className="mt-1 text-[15px] leading-relaxed text-ink-muted">Click it. It says one of these:</p>
        <dl className="mt-3 divide-y divide-line rounded-2xl border border-line bg-surface px-5">
          {WRONG.map(([title, line]) => (
            <div key={title} className="py-3.5 sm:flex sm:gap-6">
              <dt className="text-[15px] font-bold text-ink sm:w-52 sm:shrink-0">{title}</dt>
              <dd className="text-[15px] leading-relaxed text-ink-muted">{line}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-muted">
          While it is not working the closing still goes on. The closer sees “Not checked” and asks each driver.
        </p>
      </section>
    </article>
  );
}
