import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";
import { ErrorReporter } from "@/components/error-reporter";

const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans-face", display: "swap" });

export const metadata: Metadata = {
  title: { default: "ENQOR", template: "%s · ENQOR" },
  description: "Never lose an enquiry to silence.",
  appleWebApp: { capable: true, title: "ENQOR", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#fcfaf5" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable}>
      <body>
        {children}
        <ErrorReporter />
      </body>
    </html>
  );
}
