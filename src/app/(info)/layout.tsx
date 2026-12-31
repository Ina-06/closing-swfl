import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "../globals.css";

/**
 * Pages anybody can read without a login: the DVIC laptop's guide, and the
 * privacy page the Chrome Web Store asks for. Nothing of the station is here.
 */
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = { robots: { index: false, follow: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#f4f6f9" };

export default function InfoLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={jakarta.variable}>
      <body className="min-h-dvh antialiased">
        <main className="mx-auto max-w-2xl px-5 py-10 sm:py-14 print:py-0">{children}</main>
      </body>
    </html>
  );
}
