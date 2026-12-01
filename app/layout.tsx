
import type { Metadata } from "next";
import "./globals.css";

import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/providers/theme-provider";
import PwaInstall from "@/components/pwa/pwa-install";
import ParticleBackground from "@/components/effects/ParticleBackground";

export const metadata: Metadata = {
  title: "Sahand ERP | سیستم مدیریت یکپارچه",
  description: "سامانه مدیریت یکپارچه سهند",
  appleWebApp: { capable: true, title: "Sahand ERP", statusBarStyle: "default" },
  icons: { apple: "/pwa/apple-touch-icon.png" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <ParticleBackground />

          {children}
          <PwaInstall />

          <Toaster
            position="top-center"
            dir="rtl"
            richColors
            closeButton
            theme="system"
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
