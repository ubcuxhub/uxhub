import { ForceLightTheme } from "@/components/shared/ForceLightTheme";
import { AuthShell } from "@/features/auth/components/AuthShell";

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <ForceLightTheme />
      <AuthShell>{children}</AuthShell>
    </>
  );
}
