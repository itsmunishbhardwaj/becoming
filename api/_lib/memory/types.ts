import type { serviceSupabase } from '../supabase.js';

export type MindItemKind = 'unsorted' | 'task' | 'project' | 'habit' | 'goal_seed' | 'note';
export type MindItemStatus = 'captured' | 'ready' | 'planned' | 'done' | 'released' | 'became_goal';

export interface MindItem {
  id: string;
  user_id: string;
  raw_text: string;
  title: string;
  kind: MindItemKind;
  status: MindItemStatus;
  done_when: string | null;
  next_step: string | null;
  estimate_min: number | null;
  due_on: string | null;
  goal_id: string | null;
  parent_id: string | null;
  capture_id: string | null;
  times_planned: number;
  released_note: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface CaptureResult {
  items: Array<{ id: string; title: string; kind: 'unsorted' }>;
  duplicates: Array<{ title: string; existingId: string; similarity: number }>;
  llmDown: boolean;
}

export type Sb = ReturnType<typeof serviceSupabase>;
