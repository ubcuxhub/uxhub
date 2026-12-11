import Link from "next/link";
import { SECTIONS } from "@/features/marketing/event-pages/uxathon-2027/lib/content";
import { Logo } from "../Logo";

const LINKS = SECTIONS.filter((s) => s.id !== "top");

export function Footer() {
  return (
    <footer>
      <div className="g">
        <div className="all frow">
          {/* the UX Hub logo leads to the club's main site */}
          <a className="flogo" href="https://www.ubcuxhub.ca/" aria-label="UBC UX Hub website">
            <Logo />
          </a>
          <nav aria-label="Footer">
            {LINKS.map((s) => (
              <a key={s.id} href={`#${s.id}`}>
                {s.name}
              </a>
            ))}
            {/* the way back to the rest of UX Hub */}
            <Link href="/">UBC UX Hub</Link>
          </nav>
          <p>© 2026 UBC UX Hub.</p>
        </div>
      </div>
    </footer>
  );
}
