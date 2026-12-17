'use client';

export function FormStatus({ state }: { state: { error?: string; ok?: string } | null }) {
  if (state?.error) return <div className="alert err" role="alert">{state.error}</div>;
  if (state?.ok) return <div className="alert ok" role="status">{state.ok}</div>;
  return null;
}
