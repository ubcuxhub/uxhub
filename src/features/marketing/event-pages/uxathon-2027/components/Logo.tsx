export const LOGO_PATH =
  "M123.659 0H4.93344C4.93344 0 -6.1668 82.6547 4.93344 121.277C19.3814 171.547 123.659 187.885 123.659 187.885L4.93344 255.122V372H123.659L184.592 255.122L251.808 372H373.046V255.122L251.808 187.885C251.808 187.885 367.433 175.019 373.046 121.277C377.443 79.1757 373.046 0 373.046 0H251.808C251.808 0 232.5 121.277 184.592 121.277C136.685 121.277 123.659 0 123.659 0Z";

/** UBC UX Hub mark. Always decorative here; the surrounding link or card carries the label. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 375 372" aria-hidden="true">
      <path fill="currentColor" d={LOGO_PATH} />
    </svg>
  );
}
