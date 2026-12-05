import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import "./globals.css";
import { ensureBootstrapped } from "@/lib/db/seed";
import { getCurrentUser } from "@/lib/auth/session";
import { ThemeProvider } from "@/components/ThemeProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Folio — Study Notes Reader",
  description:
    "Strictly read-only, responsive Markdown study notes browser with KaTeX, Mermaid diagrams, exact folder trees, and granular path-based RBAC.",
  icons: {
    icon: "/icon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await ensureBootstrapped();
  const user = await getCurrentUser();

  return (
    <html
      lang="en"
      data-theme={user?.preferences.theme || "light"}
      className={`${inter.variable} ${newsreader.variable} ${jetbrainsMono.variable} ${
        user?.preferences.theme === "dark" ? "dark" : ""
      }`}
    >
      <body className="bg-surface font-ui-body text-ui-body text-on-surface antialiased selection:bg-primary-fixed selection:text-on-primary-fixed">
        <ThemeProvider
          initialPrefs={user?.preferences}
          isAuthenticated={Boolean(user)}
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
