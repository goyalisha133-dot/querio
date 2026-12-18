"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

type Source = { id: number; documentName: string; chunkIndex: number; quotes: string[] };
type Message = { role: "user" | "assistant"; content: string; sources?: Source[] };
type UploadedFile = { id: string; name: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/files`)
      .then((res) => res.json())
      .then((data: { files: UploadedFile[] }) => setFiles(data.files))
      .catch(() => setUploadError("Could not load uploaded files"));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function handleUpload(selected: FileList | null) {
    if (!selected || selected.length === 0) return;
    setUploadError(null);
    setUploading(true);

    const form = new FormData();
    for (const file of Array.from(selected)) form.append("files", file);

    try {
      const res = await fetch(`${API_URL}/api/files`, { method: "POST", body: form });
      const data: { files?: UploadedFile[]; error?: string } = await res.json();
      const uploaded = data.files;
      if (!res.ok || !uploaded) throw new Error(data.error ?? `Upload failed: ${res.status}`);
      setFiles((prev) => [...prev, ...uploaded]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleRemove(id: string) {
    const res = await fetch(`${API_URL}/api/files/${id}`, { method: "DELETE" });
    if (res.ok || res.status === 404) setFiles((prev) => prev.filter((f) => f.id !== id));
    else setUploadError("Could not remove file");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
      });
      const data: { reply?: string; sources?: Source[]; error?: string } = await res.json();
      const reply = data.reply;
      if (!res.ok || !reply) throw new Error(data.error ?? `Request failed: ${res.status}`);
      setMessages((prev) => [...prev, { role: "assistant", content: reply, sources: data.sources }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setMessages((prev) => [...prev, { role: "assistant", content: `Error: ${msg}` }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-3xl flex-col px-4">
      <header className="border-b border-zinc-200 py-4 dark:border-zinc-800">
        <h1 className="text-lg font-semibold">Doc Q&amp;A Bot</h1>
      </header>

      <main className="flex-1 space-y-4 overflow-y-auto py-6">
        {messages.length === 0 && (
          <p className="mt-20 text-center text-zinc-500">Upload .md, .txt, .docx, .pdf or .xlsx files, then ask a question about them.</p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-4 py-2 ${
                m.role === "user"
                  ? "bg-blue-600 text-white"
                  : "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
              }`}
            >
              {m.content}
              {m.sources && m.sources.length > 0 && (
                <div className="mt-3 border-t border-zinc-300 pt-2 text-sm dark:border-zinc-700">
                  <p className="font-medium">Sources</p>
                  <ol className="mt-1 space-y-2">
                    {m.sources.map((s) => (
                      <li key={s.id}>
                        <span className="font-medium">[{s.id}] {s.documentName}</span>
                        <span className="text-zinc-500"> · section {s.chunkIndex + 1}</span>
                        {s.quotes.map((q, qi) => (
                          <blockquote key={qi} className="mt-1 border-l-2 border-zinc-400 pl-2 italic text-zinc-600 dark:text-zinc-400">
                            {q}
                          </blockquote>
                        ))}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="rounded-2xl bg-zinc-100 px-4 py-2 text-zinc-500 dark:bg-zinc-800">
              Thinking…
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </main>

      <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {files.map((f) => (
              <li
                key={f.id}
                className="flex items-center gap-1 rounded-full bg-zinc-100 py-1 pl-3 pr-1 text-sm dark:bg-zinc-800"
              >
                <span className="max-w-[200px] truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => handleRemove(f.id)}
                  aria-label={`Remove ${f.name}`}
                  className="rounded-full px-2 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {uploadError && <p className="mt-2 text-sm text-red-600">{uploadError}</p>}
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2 py-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.txt,.docx,.pdf,.xlsx"
          multiple
          hidden
          onChange={(e) => handleUpload(e.target.files)}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          title="Upload .md, .txt, .docx, .pdf or .xlsx files"
          className="rounded-xl border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          {uploading ? "Uploading…" : "Upload"}
        </button>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type your question…"
          className="flex-1 rounded-xl border border-zinc-300 bg-transparent px-4 py-2 outline-none focus:border-blue-600 dark:border-zinc-700"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="rounded-xl bg-blue-600 px-5 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </div>
  );
}
