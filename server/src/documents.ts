import path from "node:path";
import mammoth from "mammoth";
import { extractText as extractPdfText } from "unpdf";
import * as XLSX from "xlsx";
import { chunkText } from "./chunking.js";
import { pool, toVectorLiteral } from "./db.js";
import { embedDocumentChunks, embedQuery } from "./embeddings.js";

export type DocumentSummary = {
  id: string;
  name: string;
  uploadedAt: Date;
};

export type RetrievedChunk = {
  documentName: string;
  chunkIndex: number;
  content: string;
  distance: number;
};

export const ALLOWED_EXTENSIONS = [".md", ".txt", ".docx", ".pdf", ".xlsx"];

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

const SUMMARY_COLUMNS = `id, name, uploaded_at AS "uploadedAt"`;

export async function addDocument(filename: string, buffer: Buffer): Promise<DocumentSummary> {
  const text = (await extractText(filename, buffer)).trim();
  if (!text) throw new Error(`${filename} has no readable text`);

  const chunks = chunkText(text);
  // Embed before opening a transaction, so a slow API call doesn't hold a DB connection.
  const vectors = await embedDocumentChunks(filename, chunks);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<DocumentSummary>(
      `INSERT INTO documents (name) VALUES ($1) RETURNING ${SUMMARY_COLUMNS}`,
      [filename],
    );
    const doc = rows[0]!;
    for (const [i, content] of chunks.entries()) {
      await client.query(
        "INSERT INTO chunks (document_id, chunk_index, content, embedding) VALUES ($1, $2, $3, $4)",
        [doc.id, i, content, toVectorLiteral(vectors[i]!)],
      );
    }
    await client.query("COMMIT");
    return doc;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  const { rows } = await pool.query<DocumentSummary>(
    `SELECT ${SUMMARY_COLUMNS} FROM documents ORDER BY uploaded_at`,
  );
  return rows;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function removeDocument(id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false;
  // Chunks are removed by ON DELETE CASCADE.
  const { rowCount } = await pool.query("DELETE FROM documents WHERE id = $1", [id]);
  return rowCount === 1;
}

// Returns the chunks closest in meaning to the question (smallest cosine distance).
export async function searchChunks(question: string, limit = 5): Promise<RetrievedChunk[]> {
  const vector = await embedQuery(question);
  const { rows } = await pool.query<RetrievedChunk>(
    `SELECT d.name AS "documentName", c.chunk_index AS "chunkIndex", c.content, c.embedding <=> $1 AS distance
     FROM chunks c JOIN documents d ON d.id = c.document_id
     ORDER BY c.embedding <=> $1
     LIMIT $2`,
    [toVectorLiteral(vector), limit],
  );
  return rows;
}
