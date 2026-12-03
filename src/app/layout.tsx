import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegistrar } from "@/components/PwaRegistrar";

export const metadata: Metadata = {
  title: "MiaFinance — Controle Financeiro Pessoal e em Casal",
  description:
    "Organize suas finanças individuais ou em casal com Cofre de Estabilização, Reserva de Emergência, Importação de Extratos/Faturas, Simulador de Parcelas e Consultora IA Mia.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "MiaFinance",
  },
  icons: {
    icon: "/icons/icon-192.svg",
    apple: "/icons/icon-192.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#047857",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="font-sans antialiased min-h-screen bg-slate-50 text-slate-900">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
