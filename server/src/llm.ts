import Anthropic from "@anthropic-ai/sdk";

// No key passed: the SDK resolves credentials itself
// (ANTHROPIC_API_KEY -> ANTHROPIC_AUTH_TOKEN -> `ant auth login` profile).
const client = new Anthropic();

const MODEL = "claude-opus-5-5";

export async function askClaude(message: string): Promise<string> {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low" },
    // On a safety refusal, the API retries on a fallback model in the same call.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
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
