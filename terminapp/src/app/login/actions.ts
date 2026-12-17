'use server';
import { redirect } from 'next/navigation';
import { login, logout } from '@/lib/auth';

export async function loginAction(_prev: { error?: string } | null, form: FormData) {
  const error = await login(String(form.get('email') ?? ''), String(form.get('password') ?? ''));
  if (error) return { error };
  redirect('/admin');
}

export async function logoutAction() {
  await logout();
  redirect('/login');
}
