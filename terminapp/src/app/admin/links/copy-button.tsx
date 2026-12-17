'use client';
import { useState } from 'react';

export default function CopyButton({ text, primary }: { text: string; primary?: boolean }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt('Zum Kopieren markieren:', text);
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  }
  return (
    <button type="button" className={primary ? 'btn sm' : 'btn ghost sm'} onClick={copy} style={{ flex: '0 0 auto', minWidth: 0 }}>
      {done ? 'Kopiert ✓' : 'Kopieren'}
    </button>
  );
}
