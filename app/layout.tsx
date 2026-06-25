import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import AwayOverlay from "@/app/components/AwayOverlay";
import DimOverlay from "@/app/components/DimOverlay";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Alexa Dash",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="h-full overflow-hidden">
        {children}
        <DimOverlay />
        <AwayOverlay />
      </body>
    </html>
  );
}
