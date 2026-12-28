import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePdfBuffer } from '../lib/parser';

/** A minimal one-page PDF with a single line of text. */
function makePdf(line: string): Buffer {
  const stream = `BT /F1 12 Tf 40 700 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

describe('parsePdfBuffer', () => {
  it('extracts text from a PDF without adding page markers', async () => {
    const line = 'Jane Doe, software engineer with five years of TypeScript experience';
    await expect(parsePdfBuffer(makePdf(line))).resolves.toBe(line);
  });

  it('rejects bytes that are not a PDF', async () => {
    await expect(parsePdfBuffer(Buffer.from('not a pdf'))).rejects.toThrow('Failed to parse PDF');
  });
});
