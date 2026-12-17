'use client';
import { startTransition } from 'react';

/**
 * Formular für Server Actions, das die Eingaben nach dem Absenden NICHT leert.
 * (React setzt Formulare mit `action={…}` nach jedem Absenden zurück – bei einem
 * Fehler müsste man sonst alles neu eintippen.)
 */
export default function ActionForm({ action, children, className }: {
  action: (form: FormData) => void; children: React.ReactNode; className?: string;
}) {
  return (
    <form className={className} onSubmit={e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      startTransition(() => action(data));
    }}>
      {children}
    </form>
  );
}
