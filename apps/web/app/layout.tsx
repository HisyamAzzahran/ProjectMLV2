import type { Metadata } from "next";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/500.css";
import "./globals.css";
import { Workspace } from "@/components/workspace";

export const metadata: Metadata = {
  title: { default: "SAEWS · Academic Intelligence", template: "%s · SAEWS" },
  description: "Smart Academic Early Warning System for historical OULAD data.",
  icons: { icon: "/mark.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body><Workspace>{children}</Workspace></body>
    </html>
  );
}
