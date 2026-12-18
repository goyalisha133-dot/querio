"use client";

import { type ReactNode, useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from "react";

type Source = { id: number; documentName: string; chunkIndex: number; quotes: string[] };
type Message = { role: "user" | "assistant"; content: string; sources?: Source[]; error?: boolean };
type UploadedFile = { id: string; name: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";
const ACCEPT = ".md,.txt,.docx,.pdf,.xlsx";

function extOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

type Cite = { msgIndex: number; sourceIds: Set<number> };

// Inline text: "**bold**" and "[1]" markers that jump to the matching source.
function Inline({ text, cite }: { text: string; cite: Cite }) {
  const { msgIndex, sourceIds } = cite;
  const parts = text.split(/(\*\*[^*]+\*\*|\[\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>;
        }
        const match = part.match(/^\[(\d+)\]$/);
        const id = match ? Number(match[1]) : null;
        if (id === null || !sourceIds.has(id)) return <span key={i}>{part}</span>;
        return (
          <a
            key={i}
            href={`#m${msgIndex}-s${id}`}
            aria-label={`Source ${id}`}
            className="mx-0.5 inline-grid min-w-[1.35em] place-items-center rounded-sm bg-mark px-1 align-super font-sans text-[0.62em] font-semibold leading-[1.5] text-mark-ink no-underline hover:outline hover:outline-1 hover:outline-ink"
          >
            {id}
          </a>
        );
      })}
    </>
  );
}

// Minimal Markdown for replies: paragraphs, "-"/"*"/"1." lists, "#" or all-bold lines as subheads.
function Answer({ text, cite }: { text: string; cite: Cite }) {
  const blocks = text.trim().split(/\n\s*\n/);
  return (
    <div className="space-y-4 font-serif text-lg leading-[1.7]">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").filter((l) => l.trim());
        const out: ReactNode[] = [];
        let list: { ordered: boolean; items: string[] } | null = null;
        const flush = () => {
          if (!list) return;
          const Tag = list.ordered ? "ol" : "ul";
          out.push(
            <Tag
              key={`l${out.length}`}
              className={`space-y-1 pl-6 ${list.ordered ? "list-decimal" : "list-disc"} marker:text-slate`}
            >
              {list.items.map((item, ii) => (
                <li key={ii} className="pl-1">
                  <Inline text={item} cite={cite} />
                </li>
              ))}
            </Tag>,
          );
          list = null;
        };
        for (const raw of lines) {
          const line = raw.trim();
          const bullet = line.match(/^[-*•]\s+(.*)$/);
          const numbered = line.match(/^\d+[.)]\s+(.*)$/);
          const heading = line.match(/^#{1,6}\s+(.*)$/) ?? line.match(/^\*\*([^*]+)\*\*:?$/);
          if (bullet || numbered) {
            const ordered = !bullet;
            if (list && list.ordered !== ordered) flush();
            list ??= { ordered, items: [] };
            list.items.push((bullet ?? numbered)![1]);
            continue;
          }
          flush();
          if (heading) {
            out.push(
              <h3 key={`h${out.length}`} className="pt-2 font-sans text-base font-semibold">
                {heading[1]}
              </h3>,
            );
          } else {
            out.push(
              <p key={`p${out.length}`}>
                <Inline text={line} cite={cite} />
              </p>,
            );
          }
        }
        flush();
        return <div key={bi} className="space-y-2">{out}</div>;
      })}
    </div>
  );
}

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/files`)
      .then((res) => res.json())
      .then((data: { files: UploadedFile[] }) => setFiles(data.files))
      .catch(() => setUploadError("Couldn't load your documents. Check that the server is running."));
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
    else setUploadError("Couldn't remove that document. Try again.");
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    handleUpload(e.dataTransfer.files);
  }

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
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
      setMessages((prev) => [...prev, { role: "assistant", content: msg, error: true }]);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  }

  return (
    <div
      className="relative flex h-dvh w-full flex-col md:flex-row"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(e) => handleUpload(e.target.files)}
      />

      {/* Library */}
      <aside className="flex shrink-0 flex-col border-b border-rule bg-sheet md:w-72 md:border-b-0 md:border-r">
        <div className="flex items-baseline justify-between px-4 pt-4 md:px-6 md:pt-8">
          <h1 className="font-serif text-2xl font-medium tracking-tight">Library</h1>
          <span className="text-sm text-slate">
            {files.length} {files.length === 1 ? "document" : "documents"}
          </span>
        </div>

        <ul className="flex gap-2 overflow-x-auto px-4 py-3 md:flex-1 md:flex-col md:gap-0 md:overflow-y-auto md:px-3 md:py-4">
          {files.map((f) => (
            <li
              key={f.id}
              className="group flex shrink-0 items-center gap-3 rounded-md border border-rule px-3 py-2 md:border-transparent md:hover:bg-paper"
            >
              <span className="w-9 shrink-0 text-xs font-semibold text-slate">{extOf(f.name)}</span>
              <span className="min-w-0 max-w-[180px] flex-1 truncate text-sm md:max-w-none" title={f.name}>
                {f.name}
              </span>
              <button
                type="button"
                onClick={() => handleRemove(f.id)}
                aria-label={`Remove ${f.name}`}
                className="shrink-0 rounded px-1.5 text-slate hover:bg-rule hover:text-ink md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
              >
                ×
              </button>
            </li>
          ))}
        </ul>

        <div className="px-4 pb-4 md:px-6 md:pb-6">
          {uploadError && (
            <p role="alert" className="mb-3 text-sm text-danger">
              {uploadError}
            </p>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="w-full rounded-md border border-dashed border-slate px-4 py-3 text-left text-sm hover:border-ink hover:bg-paper disabled:opacity-60"
          >
            <span className="block font-medium">{uploading ? "Adding documents…" : "Add documents"}</span>
            <span className="text-slate">Click or drop .md, .txt, .docx, .pdf or .xlsx files</span>
          </button>
        </div>
      </aside>

      {/* Reading column */}
      <section className="flex min-h-0 flex-1 flex-col">
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-2xl px-4 py-10 md:px-8 md:py-16">
            {messages.length === 0 && (
              <div className="md:mt-16">
                <p className="font-serif text-4xl leading-tight tracking-tight md:text-5xl">
                  Ask anything about your <span className="highlight sweep">documents.</span>
                </p>
                <p className="mt-5 max-w-md text-slate">
                  {files.length === 0
                    ? "Add a few files to the library first. Answers come only from what's in them, with the exact passages quoted."
                    : "Answers come only from the files in your library, with the exact passages quoted."}
                </p>
              </div>
            )}

            {messages.map((m, i) =>
              m.role === "user" ? (
                <h2
                  key={i}
                  className={`font-serif text-2xl font-medium leading-snug tracking-tight md:text-[1.75rem] ${
                    i === 0 ? "" : "mt-14 border-t border-rule pt-10"
                  }`}
                >
                  {m.content}
                </h2>
              ) : m.error ? (
                <p key={i} role="alert" className="mt-5 border-l-2 border-danger pl-4 text-danger">
                  {m.content}
                </p>
              ) : (
                <article key={i} className="mt-5">
                  <Answer
                    text={m.content}
                    cite={{ msgIndex: i, sourceIds: new Set((m.sources ?? []).map((s) => s.id)) }}
                  />

                  {m.sources && m.sources.length > 0 && (
                    <ol className="mt-8 space-y-6">
                      {m.sources.map((s) => (
                        <li
                          key={s.id}
                          id={`m${i}-s${s.id}`}
                          className="quote-target grid grid-cols-[1.75rem_1fr] gap-x-2"
                        >
                          <span className="pt-0.5 text-sm font-semibold text-slate">{s.id}</span>
                          <div>
                            <p className="text-sm">
                              <span className="font-medium">{s.documentName}</span>
                              <span className="text-slate">, section {s.chunkIndex + 1}</span>
                            </p>
                            {s.quotes.map((q, qi) => (
                              <blockquote key={qi} className="mt-1.5 font-serif text-base italic leading-[1.65]">
                                <span className="highlight-low">{q}</span>
                              </blockquote>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              ),
            )}

            {loading && (
              <p className="mt-5 font-serif text-lg italic text-slate" aria-live="polite">
                Reading your documents…
              </p>
            )}
            <div ref={bottomRef} />
          </div>
        </main>

        <form onSubmit={handleSubmit} className="border-t border-rule bg-paper">
          <div className="mx-auto flex w-full max-w-2xl items-end gap-3 px-4 py-4 md:px-8">
            <label htmlFor="question" className="sr-only">
              Your question
            </label>
            <textarea
              id="question"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask a question about your documents"
              className="max-h-40 min-h-12 flex-1 resize-none field-sizing-content rounded-md border border-rule bg-sheet px-4 py-3 font-serif text-lg leading-snug outline-none placeholder:text-slate focus:border-ink"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="h-12 shrink-0 rounded-md bg-ink px-5 font-medium text-paper hover:opacity-90 disabled:opacity-40"
            >
              Ask
            </button>
          </div>
        </form>
      </section>

      {dragging && (
        <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-lg border-2 border-dashed border-ink bg-paper/90">
          <p className="font-serif text-3xl">Drop to add to your library</p>
        </div>
      )}
    </div>
  );
}
