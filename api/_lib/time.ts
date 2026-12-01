export function todayInZone(tz: string, nowMs?: number): string {
  try {
    const d = new Date(nowMs ?? Date.now());
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return new Date(nowMs ?? Date.now()).toISOString().slice(0, 10);
  }
}

export async function userTZ(
  userId: string,
  sb: ReturnType<typeof import('./supabase.js').serviceSupabase>,
): Promise<string> {
  const { data } = await sb
    .from('user_prefs')
    .select('timezone')
    .eq('user_id', userId)
    .maybeSingle();
  return (data as { timezone?: string } | null)?.timezone ?? 'Asia/Kolkata';
}
