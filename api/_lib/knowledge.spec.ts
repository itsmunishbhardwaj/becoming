import { describe, it, expect } from 'vitest';
import { deflateSync, deflateRawSync } from 'node:zlib';
import {
  chunkText,
  extractPdfText,
  extractDocxText,
  htmlToText,
  extractText,
  citationOf,
  knowledgeBlock,
  indexMode,
} from './knowledge.js';

/** A tiny one-page PDF with a Flate-compressed content stream. */
function makePdf(lines: string[]): Buffer {
  const content = `BT /F1 12 Tf 72 720 Td ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
  const compressed = deflateSync(Buffer.from(content, 'latin1'));
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>',
    `<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n${compressed.toString('latin1')}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  objects.forEach((body, i) => {
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  out += 'trailer\n<< /Root 1 0 R >>\n%%EOF';
  return Buffer.from(out, 'latin1');
}

/** A minimal zip holding one entry, enough for the docx reader. */
function makeZip(name: string, body: string): Buffer {
  const nameBuf = Buffer.from(name, 'utf8');
  const data = deflateRawSync(Buffer.from(body, 'utf8'));
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(0, 10);
  header.writeUInt32LE(0, 14);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt32LE(Buffer.byteLength(body), 22);
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, nameBuf, data]);
}

describe('chunkText', () => {
  it('keeps the nearest heading with each passage', () => {
    const text = '# Module 3: Image\n\nThe image pillar is about how you are seen.\n\n# Module 4: Communication\n\nSay the thing early.';
    const chunks = chunkText(text);
    expect(chunks).toHaveLength(2);
    expect(chunks[0].heading).toBe('Module 3: Image');
    expect(chunks[0].content).toContain('how you are seen');
    expect(chunks[1].heading).toBe('Module 4: Communication');
  });

  it('splits a long document into passages of at most the cap, with overlap', () => {
    const paragraph = 'The pillar matters because presence is a practice. '.repeat(40);
    const chunks = chunkText(paragraph, { max: 400, overlap: 60 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.content.length).toBeLessThanOrEqual(420);
  });

  it('returns nothing for text with nothing in it', () => {
    expect(chunkText('   \n\n  ')).toEqual([]);
  });
});

describe('extractPdfText', () => {
  it('reads the text out of a compressed content stream', () => {
    const pdf = makePdf(['The Image pillar', 'Module 3 of the program']);
    const text = extractPdfText(pdf);
    expect(text).toContain('The Image pillar');
    expect(text).toContain('Module 3 of the program');
  });

  it('returns empty text rather than throwing on a file that is not a PDF', () => {
    expect(extractPdfText(Buffer.from('not a pdf at all'))).toBe('');
  });
});

describe('extractDocxText', () => {
  it('pulls the paragraphs out of word/document.xml', () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Session one</w:t></w:r></w:p><w:p><w:r><w:t>Ask for the meeting</w:t></w:r></w:p></w:body></w:document>';
    const text = extractDocxText(makeZip('word/document.xml', xml));
    expect(text).toContain('Session one');
    expect(text).toContain('Ask for the meeting');
  });
});

describe('htmlToText', () => {
  it('keeps the readable text and drops the scripts', () => {
    const { title, text } = htmlToText('<html><head><title>Skip-level prep</title><script>alert(1)</script></head><body><h1>How to prep</h1><p>Ask for the agenda &amp; come early.</p></body></html>');
    expect(title).toBe('Skip-level prep');
    expect(text).toContain('How to prep');
    expect(text).toContain('Ask for the agenda & come early.');
    expect(text).not.toContain('alert(1)');
  });
});

describe('extractText', () => {
  it('picks the extractor from the mime type', () => {
    const html = Buffer.from('<html><body><p>Hello</p></body></html>');
    expect(extractText({ bytes: html, mimeType: 'text/html' }).text).toContain('Hello');
    expect(extractText({ bytes: Buffer.from('plain words'), name: 'notes.txt' }).text).toBe('plain words');
  });
});

describe('citations and the prompt block', () => {
  const hit = {
    chunkId: 'c1',
    sourceId: 's1',
    title: 'EPICC program',
    kind: 'document',
    heading: 'Module 3: Image',
    content: 'Presence is a practice you rehearse.',
    rank: 1,
  };

  it('names the document and the heading, not just the file', () => {
    expect(citationOf(hit)).toBe('EPICC program — Module 3: Image');
  });

  it('falls back to the title when the heading repeats it', () => {
    expect(citationOf({ ...hit, heading: 'EPICC program' })).toBe('EPICC program');
  });

  it('builds a block that stays inside its character budget', () => {
    const long = { ...hit, content: 'x'.repeat(5000) };
    const block = knowledgeBlock([long, long, long], 900);
    expect(block.length).toBeLessThanOrEqual(950);
    expect(block).toContain('[EPICC program — Module 3: Image]');
  });

  it('is empty when there is nothing to quote', () => {
    expect(knowledgeBlock([])).toBe('');
  });
});

describe('indexMode', () => {
  it('is full text when no embeddings key is configured', () => {
    const saved = process.env['EMBEDDINGS_API_KEY'];
    delete process.env['EMBEDDINGS_API_KEY'];
    delete process.env['OPENAI_API_KEY'];
    expect(indexMode()).toBe('full-text');
    if (saved) process.env['EMBEDDINGS_API_KEY'] = saved;
  });

  it('is vector when a key is configured', () => {
    const saved = process.env['EMBEDDINGS_API_KEY'];
    process.env['EMBEDDINGS_API_KEY'] = 'test-key';
    expect(indexMode()).toBe('vector');
    if (saved) process.env['EMBEDDINGS_API_KEY'] = saved;
    else delete process.env['EMBEDDINGS_API_KEY'];
  });
});
