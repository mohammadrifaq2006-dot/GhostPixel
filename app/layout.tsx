import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "GhostPixel — Steganography & Self-Destructing Media Vault",
  description:
    "Dual-layer covert communication platform combining client-side AES-256-GCM encryption, lossless PNG LSB pixel injection, bit-plane steganalysis, and 1-view self-destructing dead-drop links.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[#030608] text-slate-100 font-sans selection:bg-[#00ff66]/30 selection:text-[#00ff66]">
        {children}
      </body>
    </html>
  );
}
