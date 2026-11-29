import { AsyncSemaphore } from "./crypto.js";

/**
 * Concurrency semaphore (max = 2) guarding on-demand PDF generation (09 §7.2).
 * Zero Puppeteer, zero outbound network fetches, control-character stripped.
 */
export const pdfSemaphore = new AsyncSemaphore(2);

function sanitizePdfText(input: string): string {
  return input
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(") .replace(/\)/g, "\\)")
    .slice(0, 120);
}

/**
 * Generates a compact, standards-compliant PDF 1.4 document buffer in pure Node.js
 * with zero external font/image network fetches (zero SSRF surface).
 */
export async function renderDocumentPdf(params: {
  title: string;
  subtitle: string;
  lines: string[];
}): Promise<Buffer> {
  return pdfSemaphore.run(async () => {
    const textCommands: string[] = [
      "BT",
      "/F1 18 Tf",
      "50 760 Td",
      `(${sanitizePdfText(params.title)}) Tj`,
      "/F1 11 Tf",
      "0 -22 Td",
      `(${sanitizePdfText(params.subtitle)}) Tj`,
      "0 -18 Td",
    ];

    for (const line of params.lines) {
      textCommands.push("0 -16 Td");
      textCommands.push(`(${sanitizePdfText(line)}) Tj`);
    }
    textCommands.push("ET");

    const streamContent = textCommands.join("\n");
    const objects = [
      "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
      "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
      "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
      "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
      `5 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    ];

    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(Buffer.byteLength(pdf, "utf8"));
      pdf += obj;
    }

    const xrefOffset = Buffer.byteLength(pdf, "utf8");
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += "0000000000 65535 f \n";
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

    return Buffer.from(pdf, "utf8");
  });
}