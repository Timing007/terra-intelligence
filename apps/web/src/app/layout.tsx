import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: "Terra Intelligence — Subsurface & Hyperspectral Intelligence Workstation",
  description:
    "Earth Above. Intelligence Below. Probabilistic underground anomaly detection fusing Hyperspectral Imaging and Ground Penetrating Radar.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
