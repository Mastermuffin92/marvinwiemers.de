import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';

// Alle Seiten lesen aktuelle Daten aus der Datenbank: nie vorab statisch erzeugen.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Termine',
  robots: { index: false, follow: false },
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  // Auf dem iPhone „Zum Home-Bildschirm“ → läuft als App, nur dann sind Push-Benachrichtigungen möglich
  appleWebApp: { capable: true, title: 'Termine', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#f6f4ee' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
