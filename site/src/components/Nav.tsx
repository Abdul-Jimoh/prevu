"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mark } from "./Mark";

const LINKS = [["/", "Home"], ["/live/", "Live"], ["/proof/", "Proof"], ["/developers/", "Developers"]] as const;

export function Nav() {
  const path = usePathname();
  const norm = (p: string) => (p.endsWith("/") ? p : `${p}/`);
  return (
    <nav className="nav pad" aria-label="Main">
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={norm(path) === href ? "page" : undefined}>
          {href === "/" && <span className="markwrap"><Mark size={16} /></span>}
          {label}
        </Link>
      ))}
    </nav>
  );
}
