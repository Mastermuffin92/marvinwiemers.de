import type { Metadata } from 'next';
import './globals.css';

// Alle Seiten lesen aktuelle Daten aus der Datenbank: nie vorab statisch erzeugen.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Termine',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="de">
      <body>{children}</body>
    </html>
  );
}
