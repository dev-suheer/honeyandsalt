import type { Metadata, Viewport } from "next";
import { Gloock, Marcellus, Poppins, Yellowtail } from "next/font/google";
import "./globals.css";

const gloock = Gloock({ weight: "400", subsets: ["latin"], variable: "--font-gloock" });
const marcellus = Marcellus({ weight: "400", subsets: ["latin"], variable: "--font-marcellus" });
const yellowtail = Yellowtail({ weight: "400", subsets: ["latin"], variable: "--font-yellowtail" });
const poppins = Poppins({ weight: ["400", "500"], subsets: ["latin"], variable: "--font-poppins" });

export const metadata: Metadata = {
  title: "Honey & Salt Lahore | Cookies, brownies and coffee in DHA Phase 6",
  description:
    "Small batch cookies, brownies, tiramisu and coffee by four sisters. 146 CCA Street 1, DHA Phase 6, Lahore. Open daily, 11am to 12am.",
  // Unofficial concept: keep it out of search engines.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#FCF2E1" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${gloock.variable} ${marcellus.variable} ${yellowtail.variable} ${poppins.variable}`}>
      <body>{children}</body>
    </html>
  );
}
