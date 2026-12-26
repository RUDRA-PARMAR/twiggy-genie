import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Order Food via AI & MCP",
  description:
    "Natural-language food ordering across 6 Indian cities with code-enforced diet & allergen guardrails, live cart sync, and a remote Streamable HTTP MCP server.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#FAF9F6] font-sans text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
