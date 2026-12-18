import { requireUser } from '@/lib/auth';
import { logoutAction } from '../login/actions';
import Nav from './nav';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="layout">
      <nav className="side" aria-label="Hauptmenü">
        <div className="brand">Termine</div>
        <div className="links"><Nav isAdmin={user.role === 'admin'} /></div>
        <div className="bottom">
          {user.name}<br />
          <form action={logoutAction}><button>Abmelden</button></form>
        </div>
      </nav>
      <main className="content">{children}</main>
    </div>
  );
}
