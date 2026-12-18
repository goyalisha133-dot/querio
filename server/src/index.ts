import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import Anthropic from "@anthropic-ai/sdk";
import { askClaude } from "./llm.js";
import {
  ALLOWED_EXTENSIONS,
  addDocument,
  isAllowedFile,
  listDocuments,
  removeDocument,
} from "./documents.js";

const app = express();
const PORT = process.env.PORT ?? 5000;

app.use(cors({ origin: process.env.CLIENT_URL ?? "http://localhost:8080" }));
app.use(express.json());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (_req, file, cb) => {
    if (isAllowedFile(file.originalname)) cb(null, true);
    else cb(new Error(`Unsupported file type: ${file.originalname}. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}`));
  },
});

const toSummary = ({ id, name, uploadedAt }: { id: string; name: string; uploadedAt: string }) => ({
  id,
  name,
  uploadedAt,
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/files", (_req, res) => {
  res.json({ files: listDocuments().map(toSummary) });
});

app.post("/api/files", upload.array("files"), async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) {
    res.status(400).json({ error: "No files uploaded" });
    return;
  }
  try {
    const docs = await Promise.all(files.map((f) => addDocument(f.originalname, f.buffer)));
    res.status(201).json({ files: docs.map(toSummary) });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Could not read file" });
  }
});

app.delete("/api/files/:id", (req, res) => {
  if (!removeDocument(req.params.id)) {
    res.status(404).json({ error: "File not found" });
    return;
  }
  res.status(204).end();
});

app.post("/api/chat", async (req, res) => {
  const message = req.body?.message;
  if (typeof message !== "string" || !message.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  try {
    const reply = await askClaude(message, listDocuments());
    res.json({ reply });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      console.error("Anthropic auth failed - run `ant auth login`:", error.message);
      res.status(500).json({ error: "LLM authentication failed" });
    } else if (error instanceof Anthropic.RateLimitError) {
      res.status(429).json({ error: "Rate limited, try again shortly" });
    } else if (error instanceof Anthropic.APIError) {
      console.error(`Anthropic API error ${error.status}:`, error.message);
      res.status(502).json({ error: "LLM request failed" });
    } else {
      console.error(error);
      res.status(500).json({ error: "Internal server error" });
    }
  }
});

// Upload errors (bad type, too large) come here instead of crashing the request.
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
  res.status(status).json({ error: err.message });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
