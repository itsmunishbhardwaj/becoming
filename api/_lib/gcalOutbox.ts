import { calendarLogEvent } from './googleCalendar';
import { serviceSupabase } from './supabase';

export interface CalendarOp {
  kind: 'log' | 'delete-log' | 'task' | 'complete-task' | 'delete-task';
  userId: string;
  payload: Record<string, unknown>;
}

export async function enqueueCalendarOp(
  op: CalendarOp,
  sb: ReturnType<typeof serviceSupabase>,
): Promise<void> {
  const { error } = await sb.from('gcal_outbox').insert({
    user_id: op.userId,
    kind: op.kind,
    payload: op.payload,
    status: 'pending',
  });
  if (error) throw error;
}

export async function drainOutbox(
  userId: string,
  sb: ReturnType<typeof serviceSupabase>,
): Promise<void> {
  const { data: rows } = await sb
    .from('gcal_outbox')
    .select('id,kind,payload,attempts')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .order('created_at')
    .limit(10);

  for (const row of rows ?? []) {
    const r = row as { id: string; kind: string; payload: Record<string, unknown>; attempts: number };
    try {
      await executeOp(userId, r.kind as CalendarOp['kind'], r.payload);
      await sb.from('gcal_outbox').update({ status: 'done', processed_at: new Date().toISOString() }).eq('id', r.id);
    } catch (err) {
      // Googleapis wraps HTTP errors as GaxiosError with status in .response.status;
      // some versions also set .code to the numeric HTTP status.
      const e = err as { code?: number | string; status?: number; response?: { status?: number } };
      const httpStatus = e.response?.status ?? (typeof e.code === 'number' ? e.code : undefined);

      if (httpStatus === 429 || httpStatus === 503) {
        // Back-pressure: leave pending, break drain loop
        break;
      }

      const attempts = r.attempts + 1;
      await sb.from('gcal_outbox').update({
        attempts,
        last_error: err instanceof Error ? err.message : String(err),
        ...(attempts >= 3 ? { status: 'failed' } : {}),
      }).eq('id', r.id);

      if (attempts >= 3) {
        console.error('[gcal-outbox] row failed permanently', r.id, err);
      }
    }
  }
}

async function executeOp(userId: string, kind: CalendarOp['kind'], payload: Record<string, unknown>): Promise<void> {
  if (kind === 'log') {
    await calendarLogEvent(userId, {
      summary: payload['summary'] as string,
      date: payload['date'] as string,
      description: payload['description'] as string | undefined,
      refId: payload['refId'] as string | undefined,
    });
    return;
  }
  // delete-log, task, complete-task, delete-task handled in later phases
  throw new Error(`Unsupported outbox op kind: ${kind}`);
}
