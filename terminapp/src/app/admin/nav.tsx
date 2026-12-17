'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ITEMS = [
  { href: '/admin', label: 'Buchungen' },
  { href: '/admin/arten', label: 'Terminarten' },
  { href: '/admin/links', label: 'Private Links' },
  { href: '/admin/codes', label: 'Kunden-Codes' },
  { href: '/admin/verfuegbarkeit', label: 'Verfügbarkeit' },
  { href: '/admin/kalender', label: 'Kalender' },
  { href: '/admin/einstellungen', label: 'Einstellungen' },
];

export default function Nav() {
  const path = usePathname();
  return ITEMS.map(i => {
    const on = i.href === '/admin' ? path === '/admin' : path.startsWith(i.href);
    return <Link key={i.href} href={i.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{i.label}</Link>;
  });
}
