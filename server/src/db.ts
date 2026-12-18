import pg from "pg";
import { EMBEDDING_DIMENSIONS } from "./embeddings.js";

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

// Creates tables on startup; safe to run every time (IF NOT EXISTS).
export async function initDb(): Promise<void> {
  await pool.query(`
    CREATE EXTENSION IF NOT EXISTS vector;

    CREATE TABLE IF NOT EXISTS documents (
      id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name        text NOT NULL,
      uploaded_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS chunks (
      id          bigserial PRIMARY KEY,
      document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      chunk_index int NOT NULL,
      content     text NOT NULL,
      embedding   vector(${EMBEDDING_DIMENSIONS}) NOT NULL
    );

    -- HNSW index for fast approximate cosine-distance search.
    CREATE INDEX IF NOT EXISTS chunks_embedding_idx
      ON chunks USING hnsw (embedding vector_cosine_ops);
  `);
}

// pgvector accepts vectors as text like '[0.1,0.2,...]'.
export const toVectorLiteral = (v: number[]): string => `[${v.join(",")}]`;
