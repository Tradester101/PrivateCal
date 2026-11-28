import type { Metadata, Viewport } from "next";
import { NO_FLASH_SCRIPT } from "@/lib/theme";
import ServiceWorkerRegister from "@/components/pwa/service-worker-register";
import "./globals.css";

export const metadata: Metadata = {
  title: "PrivateCal",
  description: "Agenda personal y profesional",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "PrivateCal", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#f6f6fa",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es" data-theme="light" data-palette="proton-violet" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: NO_FLASH_SCRIPT }} />
      </head>
      <body>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
