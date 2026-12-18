import { randomUUID } from "node:crypto";
import path from "node:path";
import mammoth from "mammoth";
import { extractText as extractPdfText } from "unpdf";
import * as XLSX from "xlsx";

export type StoredDocument = {
  id: string;
  name: string;
  text: string;
  uploadedAt: string;
};

export const ALLOWED_EXTENSIONS = [".md", ".txt", ".docx", ".pdf", ".xlsx"];

// In-memory store: cleared when the server restarts.
const documents = new Map<string, StoredDocument>();

export function isAllowedFile(filename: string): boolean {
  return ALLOWED_EXTENSIONS.includes(path.extname(filename).toLowerCase());
}

async function extractText(filename: string, buffer: Buffer): Promise<string> {
  switch (path.extname(filename).toLowerCase()) {
    case ".docx": {
      const result = await mammoth.extractRawText({ buffer });
      return result.value;
    }
    case ".pdf": {
      // Text-based PDFs only; scanned (image-only) PDFs come back empty.
      const { text } = await extractPdfText(new Uint8Array(buffer), { mergePages: true });
      return text;
    }
    case ".xlsx": {
      // One CSV block per sheet, so Claude can see rows and columns.
      const workbook = XLSX.read(buffer, { type: "buffer" });
      return workbook.SheetNames.map(
        (name) => `## Sheet: ${name}\n${XLSX.utils.sheet_to_csv(workbook.Sheets[name]!)}`,
      ).join("\n\n");
    }
    default:
      return buffer.toString("utf-8");
  }
}

export async function addDocument(filename: string, buffer: Buffer): Promise<StoredDocument> {
  const text = (await extractText(filename, buffer)).trim();
  if (!text) throw new Error(`${filename} has no readable text`);

  const doc: StoredDocument = {
    id: randomUUID(),
    name: filename,
    text,
    uploadedAt: new Date().toISOString(),
  };
  documents.set(doc.id, doc);
  return doc;
}

export function listDocuments(): StoredDocument[] {
  return [...documents.values()];
}

export function removeDocument(id: string): boolean {
  return documents.delete(id);
}
