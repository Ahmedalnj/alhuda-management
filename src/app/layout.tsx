import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "الهُدى | إدارة الأعمال",
  description: "إدارة الحجوزات والمصاريف والسيولة في مكان واحد.",
};

export const viewport: Viewport = { themeColor: "#191919", viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ar" dir="rtl">
      <body className={`${cairo.variable} min-h-screen bg-paper font-sans text-ink`}>{children}</body>
    </html>
  );
}
