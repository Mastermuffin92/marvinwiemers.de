// Kurze Beschreibung einer Terminart, damit gleich benannte Arten unterscheidbar sind
export function typeMeta(t: { duration: number; access: string; host_mode: string }): string {
  const who = t.host_mode === 'collective' ? ' · gemeinsam' : t.host_mode === 'round_robin' ? ' · reihum' : '';
  return `${t.duration} Min. · ${t.access === 'public' ? 'öffentlich' : 'privater Link'}${who}`;
}
