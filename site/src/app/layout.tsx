import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { IBM_Plex_Mono, Inter_Tight } from "next/font/google";
import { Nav } from "@/components/Nav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { THEME_SCRIPT } from "@/lib/market";
import { REPO } from "@/lib/site";
import "./globals.css";

const sans = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: { default: "Prevu: what a tokenized stock is worth while Wall Street is closed", template: "%s · Prevu" },
  description:
    "Weekend and holiday fair values, with a safe lower band, for Base's tokenized stocks. A Chainlink-compatible feed lenders can read while the official price is frozen.",
};
export const viewport: Viewport = { themeColor: [{ color: "#eeece6" }] };



export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a href="#main" className="sr">Skip to content</a>
        <Nav />
        <main id="main">{children}</main>
        <footer className="foot pad">
          <div className="wrap">
            <div className="links">
              <Link href="/live/">Live estimates</Link>
              <Link href="/proof/">Proof</Link>
              <Link href="/developers/">Developers</Link>
              <a href={REPO}>Source on GitHub</a>
              <ThemeToggle />
            </div>
            <p className="legal">
              A testnet demonstration on Base Sepolia, using real recorded Base mainnet prices. Prevu publishes estimates; it
              does not offer trading or lending. Base&apos;s tokenized stocks are offered only to people outside the United
              States. Prevu is independent and not affiliated with or endorsed by Base, Coinbase, Chainlink, Hyperliquid or
              the companies whose stocks are mentioned. Estimates are not investment advice.
            </p>
            <p className="big" aria-hidden="true">prevu</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
