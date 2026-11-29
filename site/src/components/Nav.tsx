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
          {href === "/" ? <span className="home"><Mark size={18} /><span className="sr">{label}</span></span> : label}
        </Link>
      ))}
    </nav>
  );
}
