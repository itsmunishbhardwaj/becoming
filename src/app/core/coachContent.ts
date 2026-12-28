// The content hub's small, pure pieces: where a file lives, what kind of thing
// it is, and how a lesson's drip reads on screen. Kept free of Supabase and
// Angular so the rules can be tested on their own.

export const CONTENT_BUCKET = 'coach-content';

/** The folders a coach's bucket can hold. Kept in step with migration 024. */
export type ContentFolder = 'lessons' | 'library' | 'knowledge' | 'homework';

export type LibraryKind =
  | 'document'
  | 'pdf'
  | 'worksheet'
  | 'audio'
  | 'video'
  | 'link'
  | 'template'
  | 'image'
  | 'other';

/** What a file actually is, so the right viewer opens it. */
export type MediaKind = 'video' | 'audio' | 'image' | 'pdf' | 'text' | 'other';

/** A file name that is safe in a storage path: no folders, no surprises. */
export function safeFileName(name: string): string {
  const base = (name || '')
    .split(/[\\/]/)
    .pop()!
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return base.slice(0, 120) || 'file';
}

/**
 * One file's place in the bucket: `<coach>/<folder>/<key>/<file>`.
 * The coach id is the first folder, which is what the storage policies read.
 */
export function contentPath(coachId: string, folder: ContentFolder, key: string, fileName: string): string {
  const cleanKey = (key || 'item').replace(/[^A-Za-z0-9-]+/g, '-');
  return `${coachId}/${folder}/${cleanKey}/${safeFileName(fileName)}`;
}

export function mediaKind(mime: string, fileName = ''): MediaKind {
  const type = (mime || '').toLowerCase();
  const ext = (fileName.split('.').pop() ?? '').toLowerCase();
  if (type.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v'].includes(ext)) return 'video';
  if (type.startsWith('audio/') || ['mp3', 'm4a', 'wav', 'aac', 'ogg'].includes(ext)) return 'audio';
  if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic'].includes(ext)) return 'image';
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (type.startsWith('text/') || ['txt', 'md', 'csv'].includes(ext)) return 'text';
  return 'other';
}

/** The library's own label for a file, from what it is. */
export function libraryKind(mime: string, fileName = ''): LibraryKind {
  const media = mediaKind(mime, fileName);
  if (media === 'video') return 'video';
  if (media === 'audio') return 'audio';
  if (media === 'image') return 'image';
  if (media === 'pdf') return 'pdf';
  if (media === 'text') return 'worksheet';
  return 'document';
}

/** "4.2 MB", for a row that says how big a file is. */
export function fileSizeLabel(bytes: number): string {
  if (!bytes || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Minutes and seconds, as a player shows them. */
export function formatSeconds(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** How far through a piece of media the playhead is, 0 to 100. */
export function percentFrom(positionSec: number, durationSec: number): number {
  if (!durationSec || durationSec <= 0) return 0;
  const pct = Math.round((Math.max(0, positionSec) / durationSec) * 100);
  return Math.min(100, Math.max(0, pct));
}

export interface DripSetting {
  unlocks_day?: number | null;
  unlocks_after_lesson?: string | null;
}

/** The drip line a coach reads in the editor and a client reads on the lesson. */
export function dripLabel(drip: DripSetting, lessonTitles: Record<string, string> = {}): string {
  const day = drip.unlocks_day;
  if (day !== null && day !== undefined && day >= 0) {
    return day === 0 ? 'Open day one' : `Opens on day ${day}`;
  }
  const after = drip.unlocks_after_lesson;
  if (after) {
    const title = lessonTitles[after];
    return title ? `Opens after "${title}"` : 'Opens after an earlier lesson';
  }
  return 'Open with its module';
}

/** The next position to start a lesson at: never resume a finished lesson at the end. */
export function resumeAt(positionSec: number, percent: number): number {
  if (percent >= 100) return 0;
  return Math.max(0, Math.floor(positionSec || 0));
}
