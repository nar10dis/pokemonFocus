import type { Metadata, Viewport } from "next";
import { Figtree, Pixelify_Sans } from "next/font/google";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
});

const pixelify = Pixelify_Sans({
  variable: "--font-pixelify",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Pokemon Focus",
  description: "Reste concentré, dresseur.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // plein écran sous l'encoche : les marges viennent de env(safe-area-inset-*) (globals.css)
  viewportFit: "cover",
  themeColor: "#18D384",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      className={`${figtree.variable} ${pixelify.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <Providers>
          <SiteHeader />
          {children}
        </Providers>
      </body>
    </html>
  );
}
