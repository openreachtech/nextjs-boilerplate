import type { Metadata } from "next";
import type { ReactNode } from "react";

import Shell from "@/components/Shell";

import "./globals.css";

export const metadata: Metadata = {
  title: "App",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-background text-foreground antialiased">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
