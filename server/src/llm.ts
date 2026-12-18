import Anthropic from "@anthropic-ai/sdk";
import type { RetrievedChunk } from "./documents.js";

// No key passed: the SDK resolves credentials itself
// (ANTHROPIC_API_KEY -> ANTHROPIC_AUTH_TOKEN -> `ant auth login` profile).
const client = new Anthropic();

const MODEL = "claude-opus-5-5";

function buildSystemPrompt(chunks: RetrievedChunk[]): string {
  if (chunks.length === 0) {
    return "You are a helpful assistant. No documents have been uploaded yet; answer from general knowledge and mention that the user can upload documents.";
  }
  const excerptBlocks = chunks
    .map((c) => `<excerpt document="${c.documentName}">\n${c.content}\n</excerpt>`)
    .join("\n\n");
  return `You answer questions about the user's uploaded documents. Below are the excerpts most relevant to the question. Base answers on them and name the document you used. If the answer isn't in them, say so.\n\n<excerpts>\n${excerptBlocks}\n</excerpts>`;
}

export async function askClaude(message: string, chunks: RetrievedChunk[]): Promise<string> {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" },
    // On a safety refusal, the API retries on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Excerpts differ per question, so the system prompt isn't cached.
    system: buildSystemPrompt(chunks),
    messages: [{ role: "user", content: message }],
  });

  if (response.stop_reason === "refusal") {
    return "Sorry, I can't help with that request.";
  }

  return response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}
