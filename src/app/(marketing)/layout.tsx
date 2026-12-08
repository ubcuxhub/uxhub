import { ForceLightTheme } from "@/components/shared/ForceLightTheme";

// The marketing palette is light-only (see `.marketing-home`), so these routes
// ignore the user's dark preference and restore it when they leave.
export default function MarketingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="marketing-home">
      <ForceLightTheme />
      {children}
    </div>
  );
}
