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
  title: { default: "Prevu: a safe price for tokenized stocks while Wall Street is closed", template: "%s · Prevu" },
  description:
    "A safe value for Base's tokenized stocks on weekends and holidays, when the official price is frozen: a Chainlink-compatible feed lenders can value collateral at, measured against every reopen.",
  metadataBase: new URL("https://www.prevu.site"),
  openGraph: { type: "website", siteName: "Prevu", url: "/", images: [{ url: "/og.png", width: 1200, height: 630, alt: "Prevu home page" }] },
  twitter: { card: "summary_large_image" },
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
