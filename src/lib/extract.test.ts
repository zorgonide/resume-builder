import { describe, expect, it } from 'vitest';
import { extractCv } from './extract';
import { createCvDocument } from './document';
import { createCvPdf } from './pdf';
import { MAX_FILE_BYTES, MAX_TEXT_LENGTH } from './contracts';
import mammoth from 'mammoth';

const cv = 'Alex Example\nSoftware Engineer\nBuilt accessible React applications and maintained Node.js APIs.';

function pdfFile(text: string) {
  const stream = `BT /F1 12 Tf 50 700 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let data = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(data.length);
    data += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = data.length;
  data += `xref\n0 6\n0000000000 65535 f \n`;
  data += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  data += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new File([data], 'cv.pdf', { type: 'application/pdf' });
}

describe('CV extraction and export', () => {
  it('round-trips an edited CV through a real Word document', async () => {
    const edited = `${cv}\nSKILLS\nReact, Node.js, TypeScript\nText with <tags> & accents: café`;
    const blob = await createCvDocument(edited);
    const extracted = await extractCv(new File([blob], 'edited.docx'));
    for (const line of edited.split('\n')) expect(extracted).toContain(line);
  });

  it('exports Markdown headings, emphasis, links and nested lists as formatted Word content', async () => {
    const markdown =
      '# Alex Example\n\n## Experience\n\n**Engineer** at *Example Ltd*\n\n- Built accessible **React** applications\n  - Added unit tests\n\n3. Delivered the first release\n4. Improved reliability\n\n[Portfolio](https://example.com)\n\n[Email][contact]\n\n[contact]: mailto:alex@example.com';
    const blob = await createCvDocument(markdown, 'markdown');
    const buffer = Buffer.from(await blob.arrayBuffer());
    const { value: html } = await mammoth.convertToHtml({ buffer });
    expect(html).toContain('<h1><strong>Alex Example</strong></h1>');
    expect(html).toContain('<h2><strong>Experience</strong></h2>');
    expect(html).toContain('<strong>Engineer</strong>');
    expect(html).toContain('<em>Example Ltd</em>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>Added unit tests</li>');
    expect(html).toContain('3. Delivered the first release');
    expect(html).toContain('4. Improved reliability');
    expect(html).toContain('<a href="https://example.com">Portfolio</a>');
    expect(html).toContain('<a href="mailto:alex@example.com">Email</a>');
    const extracted = await extractCv(new File([blob], 'cv.docx'));
    expect(extracted).not.toContain('##');
    expect(extracted).not.toContain('**');
  });

  it('omits raw HTML, embedded images and unsafe hyperlinks from Markdown exports', async () => {
    const blob = await createCvDocument(
      '# Alex Example\n\n[Portfolio](javascript:alert)\n\n![Profile photo](https://example.com/tracking.png)\n\n<script>untrusted()</script>\n\nSoftware engineer with accessible React application experience.',
      'markdown',
    );
    const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(await blob.arrayBuffer()) });
    expect(html).toContain('Portfolio');
    expect(html).toContain('Profile photo');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('tracking.png');
    expect(html).not.toContain('untrusted()');
    expect(html).not.toContain('<img');
  });

  it('keeps literal Markdown when exporting in plain-text mode', async () => {
    const text = '# Alex Example\n\n**Engineer** building accessible React applications and Node.js APIs.';
    const blob = await createCvDocument(text, 'plain');
    const extracted = await extractCv(new File([blob], 'cv.docx'));
    expect(extracted).toContain('# Alex Example');
    expect(extracted).toContain('**Engineer**');
  });

  it('extracts a real text-based PDF', async () => {
    expect(await extractCv(pdfFile(cv.replaceAll('\n', ' ')))).toContain('accessible React applications');
  });

  it('exports the edited Markdown as a selectable PDF across page breaks', async () => {
    const entries = Array.from({ length: 60 }, (_, index) => `- Entry ${index}: Built accessible applications and maintained reliable APIs.`);
    const draft = ['# Alex Example', '## Experience', '**Edited role** at *Café Example*', entries.join('\n'), '<script>untrusted()</script>'].join('\n\n');
    const blob = await createCvPdf(draft);
    expect(blob.type).toBe('application/pdf');
    const extracted = await extractCv(new File([blob], 'cv.pdf'));
    expect(extracted).toContain('Edited role at Café Example');
    expect(extracted).toContain('Entry 59');
    expect(extracted).not.toContain('**');
    expect(extracted).not.toContain('untrusted()');
  });

  it('explains unreadable or scanned PDFs', async () => {
    await expect(extractCv(pdfFile(''))).rejects.toThrow('Scanned PDFs need OCR');
  });

  it.each(['cv.doc', 'cv.txt', 'cv.exe'])('rejects unsupported file %s', async (name) => {
    await expect(extractCv(new File([cv], name))).rejects.toThrow('PDF or DOCX');
  });

  it('rejects empty, oversized and disguised documents', async () => {
    await expect(extractCv(new File([], 'cv.pdf'))).rejects.toThrow('empty');
    await expect(extractCv(new File([new Uint8Array(MAX_FILE_BYTES + 1)], 'cv.pdf'))).rejects.toThrow('3 MB');
    await expect(extractCv(new File([cv], 'cv.pdf'))).rejects.toThrow('not a valid PDF');
    await expect(extractCv(new File(['x'], 'cv.docx'))).rejects.toThrow('not a valid DOCX');
  });

  it('rejects oversized extracted text without silently truncating', async () => {
    const blob = await createCvDocument('a'.repeat(MAX_TEXT_LENGTH + 1));
    await expect(extractCv(new File([blob], 'cv.docx'))).rejects.toThrow('too long');
  });
});
