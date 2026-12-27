// The coach's knowledge: extraction, chunking, the index and the search.
//
// PRD §3A "Train it on the coach's IP" and §5 "Under the hood" (a per-tenant
// persona record plus a search index of the coach's uploaded content).
//
// The pieces, in the order a document goes through them:
//   extractText()  bytes (PDF, DOCX, PPTX, HTML, text) → readable text
//   chunkText()    text → passages, each with the heading it sits under
//   ingestSource() one source row → chunks in coach_knowledge_chunks
//   searchCoachKnowledge()  a question → the passages worth quoting
//
// The index is Postgres full text (migrations 031) with no key and no external
// service. When an embeddings key is configured, migration 033's pgvector
// column is filled too and the search tries embeddings first, then falls back
// to full text. `indexMode()` says which one is live.

import { inflateRawSync, inflateSync } from 'node:zlib';

export interface KnowledgeSourceRow {
  id: string;
  coach_id: string;
  title: string;
  kind: 'document' | 'link' | 'note' | 'lesson' | 'transcript';
  storage_path: string | null;
  source_url: string | null;
  mime_type: string | null;
  status: 'queued' | 'extracting' | 'ready' | 'failed';
  error: string | null;
  bytes: number | null;
  chars: number;
  chunks: number;
  meta: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeHit {
  chunkId: string;
  sourceId: string;
  title: string;
  kind: string;
  heading: string;
  content: string;
  rank: number;
}

export interface Chunk {
  heading: string;
  content: string;
}

const MAX_TEXT_CHARS = 400_000;

// ── Chunking ───────────────────────────────────────────────────────────────

/**
 * Split text into passages of at most `max` characters, keeping the nearest
 * markdown heading with each one and carrying a little overlap so a sentence
 * cut in half still reads. Headings are what a citation names.
 */
export function chunkText(
  text: string,
  opts: { max?: number; overlap?: number; heading?: string } = {},
): Chunk[] {
  const max = Math.max(200, opts.max ?? 1100);
  const overlap = Math.max(0, Math.min(opts.overlap ?? 140, Math.floor(max / 3)));
  const clean = normalise(text).slice(0, MAX_TEXT_CHARS);
  if (!clean.trim()) return [];

  const lines = clean.split('\n');
  const blocks: { heading: string; text: string }[] = [];
  let heading = opts.heading ?? '';
  let buf: string[] = [];

  const flush = () => {
    const body = buf.join('\n').trim();
    if (body) blocks.push({ heading, text: body });
    buf = [];
  };

  for (const line of lines) {
    const h = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (h) {
      flush();
      heading = h[2].slice(0, 120);
      continue;
    }
    if (!line.trim()) {
      buf.push('');
      continue;
    }
    buf.push(line);
  }
  flush();

  const chunks: Chunk[] = [];
  let current = '';
  let currentHeading = opts.heading ?? '';
  const push = () => {
    const body = current.trim();
    if (body) chunks.push({ heading: currentHeading.slice(0, 120), content: body });
    current = '';
  };

  for (const block of blocks) {
    // A passage belongs to one heading: a citation must not say "Module 4" over
    // a paragraph that came from Module 3.
    if (current && block.heading && block.heading !== currentHeading) push();
    if (!current) currentHeading = block.heading || currentHeading;
    if (current && current.length + block.text.length + 1 > max) {
      push();
      currentHeading = block.heading || currentHeading;
      const tail = chunks.length ? chunks[chunks.length - 1].content.slice(-overlap) : '';
      current = tail ? `${tail}\n${block.text}` : block.text;
      continue;
    }
    current = current ? `${current}\n${block.text}` : block.text;
    // A single paragraph longer than a passage is split on sentence ends.
    while (current.length > max) {
      const cut = sentenceCut(current, max);
      const head = current.slice(0, cut).trim();
      if (!head) break;
      chunks.push({ heading: currentHeading.slice(0, 120), content: head });
      current = current.slice(cut).trim();
    }
  }
  push();
  return chunks.filter((c) => c.content.length > 0).slice(0, 400);
}

function sentenceCut(text: string, max: number): number {
  const window = text.slice(0, max);
  const stop = Math.max(window.lastIndexOf('. '), window.lastIndexOf('\n'), window.lastIndexOf('? '), window.lastIndexOf('! '));
  return stop > max * 0.4 ? stop + 1 : max;
}

function normalise(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ── PDF ────────────────────────────────────────────────────────────────────

/**
 * Text out of a PDF, with no dependency and no external service.
 *
 * It walks the file's objects, inflates any FlateDecode stream, and reads the
 * text-showing operators inside the content streams. That covers what a coach
 * actually uploads — Word exports, Keynote, Google Docs, slide decks — and it
 * degrades quietly: a page it cannot read (a scan, an unusual font encoding)
 * contributes nothing instead of throwing.
 */
export function extractPdfText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const raw = buf.toString('latin1');
  const pages: string[] = [];
  const objRe = /(\d+)\s+(\d+)\s+obj\b/g;
  let match: RegExpExecArray | null;

  while ((match = objRe.exec(raw)) !== null) {
    const bodyStart = match.index + match[0].length;
    const endObj = raw.indexOf('endobj', bodyStart);
    if (endObj < 0) break;
    objRe.lastIndex = endObj;

    const streamAt = raw.indexOf('stream', bodyStart);
    if (streamAt < 0 || streamAt > endObj) continue;

    const dict = raw.slice(bodyStart, streamAt);
    let dataStart = streamAt + 'stream'.length;
    if (raw[dataStart] === '\r') dataStart++;
    if (raw[dataStart] === '\n') dataStart++;
    const endStream = raw.indexOf('endstream', dataStart);
    if (endStream < 0 || endStream > endObj) continue;
    let dataEnd = endStream;
    while (dataEnd > dataStart && (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')) dataEnd--;

    const stream = buf.subarray(dataStart, dataEnd);
    let content = '';
    if (/\/FlateDecode/.test(dict)) {
      try {
        content = inflateSync(stream).toString('latin1');
      } catch {
        continue;
      }
    } else if (/\/Filter/.test(dict)) {
      continue; // an image or another codec: not text
    } else {
      content = stream.toString('latin1');
    }
    if (!/\bBT\b|\bTj\b|\bTJ\b/.test(content)) continue;
    const text = textFromContentStream(content);
    if (text.trim()) pages.push(text);
  }

  return normalise(pages.join('\n\n'));
}

function textFromContentStream(content: string): string {
  const token = /\((?:\\[\s\S]|[^()\\])*\)|<[0-9A-Fa-f\s]+>|T[dD]|T\*|ET|'|"/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  let lastWasText = false;

  while ((m = token.exec(content)) !== null) {
    const t = m[0];
    if (t.startsWith('(')) {
      const s = decodePdfString(t.slice(1, -1));
      if (s) {
        if (lastWasText && out.length && !/\s$/.test(out[out.length - 1])) out.push(' ');
        out.push(s);
      }
      lastWasText = true;
    } else if (t.startsWith('<')) {
      const s = decodeHexString(t.slice(1, -1));
      if (s) {
        if (lastWasText && out.length && !/\s$/.test(out[out.length - 1])) out.push(' ');
        out.push(s);
      }
      lastWasText = true;
    } else {
      out.push('\n');
      lastWasText = false;
    }
  }
  return out.join('');
}

function decodePdfString(body: string): string {
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = body[++i];
    if (next === undefined) break;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\n';
    else if (next === 't') out += ' ';
    else if (next === 'b' || next === 'f') out += ' ';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next >= '0' && next <= '7') {
      let oct = next;
      while (oct.length < 3 && body[i + 1] >= '0' && body[i + 1] <= '7') oct += body[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (next === '\n') {
      /* line continuation */
    } else out += next;
  }
  return fromPdfEncoding(out);
}

function decodeHexString(body: string): string {
  const hex = body.replace(/[^0-9A-Fa-f]/g, '');
  if (hex.length < 2) return '';
  let out = '';
  for (let i = 0; i + 1 < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return fromPdfEncoding(out);
}

/** PDF strings are often UTF-16BE with a byte-order mark. */
function fromPdfEncoding(value: string): string {
  if (value.length > 1 && value.charCodeAt(0) === 0xfe && value.charCodeAt(1) === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < value.length; i += 2) {
      out += String.fromCharCode((value.charCodeAt(i) << 8) | value.charCodeAt(i + 1));
    }
    return out;
  }
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

// ── Office (DOCX, PPTX) ────────────────────────────────────────────────────

/** Read one file out of a zip (docx and pptx are zips of XML). */
function readZipEntry(bytes: Buffer, matcher: (name: string) => boolean): Buffer | null {
  let offset = 0;
  while (offset + 30 < bytes.length) {
    if (bytes.readUInt32LE(offset) !== 0x04034b50) {
      const next = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), offset + 1);
      if (next < 0) return null;
      offset = next;
      continue;
    }
    const method = bytes.readUInt16LE(offset + 8);
    const compSize = bytes.readUInt32LE(offset + 18);
    const nameLen = bytes.readUInt16LE(offset + 26);
    const extraLen = bytes.readUInt16LE(offset + 28);
    const name = bytes.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const dataStart = offset + 30 + nameLen + extraLen;
    let size = compSize;
    if (size === 0) {
      const next = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), dataStart);
      size = (next < 0 ? bytes.length : next) - dataStart;
    }
    if (matcher(name)) {
      const data = bytes.subarray(dataStart, dataStart + size);
      try {
        return method === 8 ? inflateRawSync(data) : Buffer.from(data);
      } catch {
        return null;
      }
    }
    offset = dataStart + size;
  }
  return null;
}

export function extractDocxText(bytes: Uint8Array): string {
  const xml = readZipEntry(Buffer.from(bytes), (n) => n === 'word/document.xml');
  if (!xml) return '';
  return normalise(xmlToText(xml.toString('utf8')));
}

export function extractPptxText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const slides: string[] = [];
  for (let i = 1; i <= 200; i++) {
    const xml = readZipEntry(buf, (n) => n === `ppt/slides/slide${i}.xml`);
    if (!xml) break;
    const text = xmlToText(xml.toString('utf8')).trim();
    if (text) slides.push(text);
  }
  return normalise(slides.join('\n\n'));
}

function xmlToText(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<w:tab\s*\/>/g, '\t')
      .replace(/<w:br\s*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/a:p>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  );
}

// ── HTML and plain text ────────────────────────────────────────────────────

export function htmlToText(html: string): { title: string; text: string } {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return { title: normalise(decodeEntities(title)).slice(0, 200), text: normalise(decodeEntities(body)) };
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)));
}

/** Pick the extractor from the file's type or, failing that, its name. */
export function extractText(input: {
  bytes: Uint8Array;
  mimeType?: string | null;
  name?: string | null;
}): { text: string; title?: string } {
  const name = (input.name ?? '').toLowerCase();
  const mime = (input.mimeType ?? '').toLowerCase();
  const buf = Buffer.from(input.bytes);

  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return { text: extractPdfText(buf) };
  }
  if (name.endsWith('.docx') || mime.includes('wordprocessingml')) {
    return { text: extractDocxText(buf) };
  }
  if (name.endsWith('.pptx') || mime.includes('presentationml')) {
    return { text: extractPptxText(buf) };
  }
  if (mime === 'text/html' || name.endsWith('.html') || name.endsWith('.htm')) {
    const { title, text } = htmlToText(buf.toString('utf8'));
    return { text, title };
  }
  return { text: normalise(buf.toString('utf8')) };
}

// ── Embeddings (optional) ──────────────────────────────────────────────────

/** Which index is live: pgvector when a key exists, Postgres full text otherwise. */
export function indexMode(): 'vector' | 'full-text' {
  return embeddingsKey() ? 'vector' : 'full-text';
}

function embeddingsKey(): string | null {
  return process.env['EMBEDDINGS_API_KEY'] ?? process.env['OPENAI_API_KEY'] ?? null;
}

function embeddingsModel(): string {
  return process.env['EMBEDDINGS_MODEL'] ?? 'text-embedding-3-small';
}

/**
 * Vectors for a batch of passages. Null when no key is configured, or when the
 * provider refuses — the caller then keeps the full-text index as the answer.
 */
export async function embedTexts(texts: string[]): Promise<number[][] | null> {
  const key = embeddingsKey();
  if (!key || !texts.length) return null;
  const base = (process.env['EMBEDDINGS_BASE_URL'] ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: embeddingsModel(), input: texts }),
    });
    if (!res.ok) {
      console.error('[knowledge:embeddings]', res.status, (await res.text().catch(() => '')).slice(0, 200));
      return null;
    }
    const json = (await res.json()) as { data?: { embedding: number[] }[] };
    const vectors = (json.data ?? []).map((d) => d.embedding);
    return vectors.length === texts.length ? vectors : null;
  } catch (err) {
    console.error('[knowledge:embeddings]', err);
    return null;
  }
}

// ── Reading a source, whatever shape it came in ─────────────────────────────

export interface ExtractedSource {
  text: string;
  title?: string;
  bytes: number;
  mimeType: string | null;
}

const FETCH_MAX_BYTES = 2_000_000;

async function fetchSource(url: string): Promise<ExtractedSource> {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'BecomingKnowledge/1.0', Accept: 'text/html,application/pdf,text/plain,*/*' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`The link answered ${res.status}.`);
  const type = res.headers.get('content-type') ?? '';
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > FETCH_MAX_BYTES) throw new Error('That page is too large to read.');
  const { text, title } = extractText({ bytes, mimeType: type.split(';')[0], name: new URL(url).pathname });
  return { text, title, bytes: bytes.length, mimeType: type.split(';')[0] || null };
}

// ── Ingest ─────────────────────────────────────────────────────────────────

const CHUNK_INSERT_BATCH = 80;

/**
 * Turn one source row into searchable passages: read it, extract the text,
 * chunk it, store the chunks, embed them when a key exists. Every failure is
 * recorded on the row (status 'failed' plus the reason) rather than thrown, so
 * the studio can say what went wrong instead of going quiet.
 */
export async function ingestSource(
  sb: any,
  coachId: string,
  sourceId: string,
  opts: { bucket?: string } = {},
): Promise<KnowledgeSourceRow | null> {
  const { data: row } = await sb
    .from('coach_knowledge_sources')
    .select('*')
    .eq('id', sourceId)
    .eq('coach_id', coachId)
    .maybeSingle();
  if (!row) return null;
  const source = row as KnowledgeSourceRow;

  await sb
    .from('coach_knowledge_sources')
    .update({ status: 'extracting', error: null, updated_at: new Date().toISOString() })
    .eq('id', sourceId);

  try {
    let extracted: ExtractedSource;
    const meta = (source.meta ?? {}) as Record<string, unknown>;

    if (source.kind === 'note' || (!source.storage_path && !source.source_url)) {
      const text = typeof meta['text'] === 'string' ? (meta['text'] as string) : '';
      extracted = { text, bytes: text.length, mimeType: 'text/plain' };
    } else if (source.storage_path) {
      const bucket = opts.bucket ?? (typeof meta['bucket'] === 'string' ? (meta['bucket'] as string) : 'coach-material');
      const { data: blob, error } = await sb.storage.from(bucket).download(source.storage_path);
      if (error || !blob) throw new Error(error?.message ?? 'The file could not be read from storage.');
      const bytes = Buffer.from(await blob.arrayBuffer());
      const { text, title } = extractText({
        bytes,
        mimeType: source.mime_type,
        name: source.storage_path.split('/').pop() ?? source.title,
      });
      extracted = { text, title, bytes: bytes.length, mimeType: source.mime_type };
    } else {
      extracted = await fetchSource(source.source_url as string);
    }

    const chunks = chunkText(extracted.text, { heading: source.title });
    if (!chunks.length) throw new Error('No readable text in that file. A scan or an image needs OCR.');

    await sb.from('coach_knowledge_chunks').delete().eq('source_id', sourceId);
    for (let i = 0; i < chunks.length; i += CHUNK_INSERT_BATCH) {
      const batch = chunks.slice(i, i + CHUNK_INSERT_BATCH).map((c, j) => ({
        coach_id: coachId,
        source_id: sourceId,
        position: i + j,
        heading: c.heading,
        content: c.content,
      }));
      const { error } = await sb.from('coach_knowledge_chunks').insert(batch);
      if (error) throw new Error(error.message);
    }

    // Vectors, when the project has a key. Best effort: without them the
    // passages are still fully searchable by full text.
    const vectors = await embedTexts(chunks.map((c) => `${c.heading}\n${c.content}`.trim()));
    if (vectors) {
      const { data: stored } = await sb
        .from('coach_knowledge_chunks')
        .select('id,position')
        .eq('source_id', sourceId)
        .order('position', { ascending: true });
      const rows = (stored ?? []) as { id: string; position: number }[];
      for (let i = 0; i < rows.length; i++) {
        const vector = vectors[rows[i].position] ?? vectors[i];
        if (!vector) continue;
        await sb.from('coach_knowledge_chunks').update({ embedding: JSON.stringify(vector) }).eq('id', rows[i].id);
      }
    }

    const { data: updated } = await sb
      .from('coach_knowledge_sources')
      .update({
        status: 'ready',
        error: null,
        chars: extracted.text.length,
        chunks: chunks.length,
        bytes: extracted.bytes,
        mime_type: extracted.mimeType ?? source.mime_type,
        updated_at: new Date().toISOString(),
      })
      .eq('id', sourceId)
      .select('*')
      .maybeSingle();
    return (updated ?? null) as KnowledgeSourceRow | null;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await sb
      .from('coach_knowledge_sources')
      .update({ status: 'failed', error: message.slice(0, 400), updated_at: new Date().toISOString() })
      .eq('id', sourceId);
    return { ...source, status: 'failed', error: message.slice(0, 400) };
  }
}

// ── Search ─────────────────────────────────────────────────────────────────

function toHits(rows: unknown): KnowledgeHit[] {
  const list = (rows ?? []) as Record<string, unknown>[];
  return list.map((r) => ({
    chunkId: String(r['chunk_id'] ?? ''),
    sourceId: String(r['source_id'] ?? ''),
    title: String(r['title'] ?? ''),
    kind: String(r['kind'] ?? ''),
    heading: String(r['heading'] ?? ''),
    content: String(r['content'] ?? ''),
    rank: Number(r['rank'] ?? 0),
  }));
}

/**
 * The passages that answer a question, for one coach's own material.
 *
 * Order of attack: embeddings when a key is configured (033), then ranked full
 * text (031), then the substring fallback for the names and framework words the
 * stemmer drops. A missing table or a refused call returns no hits rather than
 * breaking the chat: a coach with no material yet still gets an answer.
 */
export async function searchCoachKnowledge(
  sb: any,
  coachId: string,
  query: string,
  limit = 6,
): Promise<KnowledgeHit[]> {
  const q = (query ?? '').trim();
  if (!q || !coachId) return [];

  try {
    const [vector] = (await embedTexts([q])) ?? [];
    if (vector) {
      const { data, error } = await sb.rpc('coach_knowledge_search_vector', {
        p_coach: coachId,
        p_embedding: JSON.stringify(vector),
        p_limit: limit,
      });
      if (!error && Array.isArray(data) && data.length) return toHits(data);
    }
  } catch (err) {
    console.error('[knowledge:vector-search]', err);
  }

  try {
    const { data, error } = await sb.rpc('coach_knowledge_search', {
      p_coach: coachId,
      p_query: q,
      p_limit: limit,
    });
    if (!error && Array.isArray(data) && data.length) return toHits(data);
    const loose = await sb.rpc('coach_knowledge_search_loose', {
      p_coach: coachId,
      p_query: q,
      p_limit: limit,
    });
    if (!loose.error && Array.isArray(loose.data)) return toHits(loose.data);
  } catch (err) {
    console.error('[knowledge:search]', err);
  }
  return [];
}

/** How a passage is named when the AI quotes it back. */
export function citationOf(hit: KnowledgeHit): string {
  const where = hit.heading && hit.heading.toLowerCase() !== hit.title.toLowerCase() ? `${hit.title} — ${hit.heading}` : hit.title;
  return where || 'your material';
}

/**
 * The block of the coach's own words that goes into the system prompt. Small
 * on purpose: the model's input budget is the tightest constraint in this app.
 */
export function knowledgeBlock(hits: KnowledgeHit[], maxChars = 1400): string {
  if (!hits.length) return '';
  const parts: string[] = [];
  let used = 0;
  for (const hit of hits) {
    const head = `[${citationOf(hit)}]`;
    const room = maxChars - used - head.length - 2;
    if (room < 120) break;
    const body = hit.content.length > room ? `${hit.content.slice(0, room).trimEnd()}…` : hit.content;
    parts.push(`${head}\n${body}`);
    used += head.length + body.length + 2;
  }
  return parts.join('\n\n');
}
