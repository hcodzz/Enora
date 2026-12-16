import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Creator Performance Copilot",
  description:
    "AI copilot for posting timing, winning reel styles, audience insights, and creator experiments.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
