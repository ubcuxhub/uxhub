/** Underlined text link with a circled arrow. */
export function TextLink({ href, arrow, children }: { href: string; arrow: string; children: React.ReactNode }) {
  return (
    <a className="tlink" href={href}>
      <u>{children}</u>
      <i aria-hidden="true">{arrow}</i>
    </a>
  );
}
