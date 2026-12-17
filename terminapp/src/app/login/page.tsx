import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import LoginForm from './login-form';

export default async function LoginPage() {
  if (await currentUser()) redirect('/admin');
  return (
    <main className="public">
      <div className="card">
        <h1>Anmelden</h1>
        <p className="sub">Bereich für Gastgeber.</p>
        <LoginForm />
      </div>
    </main>
  );
}
