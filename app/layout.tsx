import type { Metadata } from "next";
import "./globals.css";
import { SessionProvider } from "../components/auth/SessionProvider";

export const metadata: Metadata = {
  title: "Twiggy Genie",
  description: "A safer, conversational way to discover food and order it.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-bold focus:text-emerald-800 focus:shadow-lg"
        >
          Skip to main content
        </a>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
