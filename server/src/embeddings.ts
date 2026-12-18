import { GoogleGenAI } from "@google/genai";

const MODEL = "gemini-embedding-2";
// 768 keeps storage small and stays under pgvector's 2000-dim HNSW limit.
// Gemini Embedding 2 auto-normalizes truncated outputs.
export const EMBEDDING_DIMENSIONS = 768;
// Chunks sent per API request, to stay within free-tier rate limits.
const BATCH_SIZE = 50;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// gemini-embedding-2 has no task_type field; the task goes in the text instead.
const asDocument = (title: string, text: string) => `title: ${title} | text: ${text}`;
const asQuery = (text: string) => `task: question answering | query: ${text}`;

async function embed(texts: string[]): Promise<number[][]> {
  const response = await ai.models.embedContent({
    model: MODEL,
    // One Content per text, otherwise the model returns a single combined vector.
    contents: texts.map((text) => ({ parts: [{ text }] })),
    config: { outputDimensionality: EMBEDDING_DIMENSIONS },
  });
  const vectors = response.embeddings?.map((e) => e.values ?? []) ?? [];
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
    throw new Error(`Embedding API returned ${vectors.length} vectors for ${texts.length} inputs`);
  }
  return vectors;
}

export async function embedDocumentChunks(title: string, chunks: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE).map((c) => asDocument(title, c));
    vectors.push(...(await embed(batch)));
  }
  return vectors;
}

export async function embedQuery(question: string): Promise<number[]> {
  const [vector] = await embed([asQuery(question)]);
  return vector!;
}
