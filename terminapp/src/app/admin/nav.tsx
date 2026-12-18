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

export default function Nav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  const items = isAdmin ? [...ITEMS, { href: '/admin/team', label: 'Team' }] : ITEMS;
  return items.map(i => {
    const on = i.href === '/admin' ? path === '/admin' || path.startsWith('/admin/woche') || path.startsWith('/admin/kunde') : path.startsWith(i.href);
    return <Link key={i.href} href={i.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>{i.label}</Link>;
  });
}
