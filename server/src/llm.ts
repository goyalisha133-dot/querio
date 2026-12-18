import Anthropic from "@anthropic-ai/sdk";
import type { StoredDocument } from "./documents.js";

// No key passed: the SDK resolves credentials itself
// (ANTHROPIC_API_KEY -> ANTHROPIC_AUTH_TOKEN -> `ant auth login` profile).
const client = new Anthropic();

const MODEL = "claude-opus-5-5";

function buildSystemPrompt(docs: StoredDocument[]): string {
  if (docs.length === 0) {
    return "You are a helpful assistant. No documents have been uploaded yet; answer from general knowledge and mention that the user can upload documents.";
  }
  const docBlocks = docs
    .map((d) => `<document name="${d.name}">\n${d.text}\n</document>`)
    .join("\n\n");
  return `You answer questions about the user's uploaded documents. Base answers on the documents below and name the document you used. If the answer isn't in them, say so.\n\n<documents>\n${docBlocks}\n</documents>`;
}

export async function askClaude(message: string, docs: StoredDocument[]): Promise<string> {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" },
    // On a safety refusal, the API retries on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Documents live in the system prompt, so cache them across questions.
    system: [{ type: "text", text: buildSystemPrompt(docs), cache_control: { type: "ephemeral" } }],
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
