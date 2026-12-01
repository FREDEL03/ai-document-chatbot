"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Phone, PhoneOff, ArrowLeft, FileText, Loader2 } from "lucide-react";
import { authFetch } from "@/src/lib/auth-fetch";
import { getSupabaseClient } from "@/src/lib/supabase-client";
import { startRecorder } from "@/src/lib/record-audio";
import { MAX_DOCS } from "@/app/components/chat/types";

type Doc = { id: string; name: string };
type Line = { who: "you" | "ai"; text: string };

// Voice-only call with the AI about chosen documents: listen -> transcribe -> ask -> speak -> repeat.
// shortcut: always records + transcribes on the server (works in every browser, slower than Web Speech); no barge-in, use headphones.
export default function CallPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null); // null = not on a call
  const [lines, setLines] = useState<Line[]>([]);
  const onCall = useRef(false);
  const recorder = useRef<Awaited<ReturnType<typeof startRecorder>> | null>(null);
  const silent = useRef(0);
  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  });

  useEffect(() => {
    getSupabaseClient().auth.getUser().then(({ data }) => {
      if (!data.user) return router.replace("/");
      authFetch("/api/library")
        .then((r) => r.json())
        .then((d) => setDocs(d.documents ?? []))
        .catch(() => toast.error("Could not load your documents"));
    });
  }, [router]);

  const hangUp = () => {
    onCall.current = false;
    setStatus(null);
    recorder.current?.cancel();
    recorder.current = null;
    window.speechSynthesis.cancel();
  };
  useEffect(() => hangUp, []);

  const quiet = () => {
    if (++silent.current >= 3) {
      hangUp();
      toast.info("Call ended: I didn't hear anything.");
    } else listen();
  };

  const listen = async () => {
    if (!onCall.current) return;
    setStatus("Listening...");
    try {
      const rec = await startRecorder({
        onSilence: async (heard) => {
          recorder.current = null;
          if (!onCall.current) return rec.cancel();
          if (!heard) {
            rec.cancel();
            return quiet();
          }
          setStatus("Thinking...");
          try {
            const form = new FormData();
            form.append("audio", await rec.stop(), "voice.wav");
            form.append("language", localStorage.getItem("docuchat_lang") || "auto");
            const res = await authFetch("/api/transcribe", { method: "POST", body: form });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Transcription failed");
            if (!onCall.current) return;
            if (!data.text) return quiet();
            silent.current = 0;
            ask(data.text);
          } catch (err) {
            hangUp();
            toast.error((err as Error).message || "Call ended: voice input failed.");
          }
        },
      });
      recorder.current = rec;
    } catch {
      hangUp();
      toast.error("Couldn't access the microphone. Allow it in your browser's site settings.");
    }
  };

  const ask = async (text: string) => {
    setLines((l) => [...l, { who: "you", text }]);
    try {
      const ids = pickedRef.current;
      const res = await authFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: localStorage.getItem("docuchat_lang") || "auto",
          message: text,
          document: null,
          documentId: ids[0] ?? null,
          documentIds: ids,
          documents: (docs ?? []).filter((d) => ids.includes(d.id)),
        }),
      });
      // Streamed text/plain on success, JSON for errors / cached / mock answers
      const answer = res.headers.get("content-type")?.includes("application/json")
        ? await res.json().then((d) => {
            if (!res.ok) throw new Error(d.error || "Failed to get response");
            return d.answer as string;
          })
        : await res.text();
      if (!onCall.current) return;
      setLines((l) => [...l, { who: "ai", text: answer.trim() }]);
      speak(answer);
    } catch (err) {
      hangUp();
      toast.error((err as Error).message || "Call ended: the AI could not answer.");
    }
  };

  const speak = (text: string) => {
    // Plain text only; short sentences keep Chrome from cutting long utterances
    const parts = (
      text
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/^\s*[-*+]\s+/gm, "")
        .replace(/[*_#`>|]/g, "")
        .match(/[^.!?\n]+[.!?]*/g) ?? []
    )
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return listen();
    setStatus("Speaking...");
    window.speechSynthesis.cancel();
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      if (i === parts.length - 1) u.onend = u.onerror = listen;
      window.speechSynthesis.speak(u);
    });
  };

  const start = () => {
    onCall.current = true;
    silent.current = 0;
    setLines([]);
    listen();
  };

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_DOCS ? [...p, id] : p));

  return (
    <main className="min-h-screen bg-background text-foreground flex flex-col items-center px-4 py-6">
      <div className="w-full max-w-xl">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-accent-strong">
          <ArrowLeft className="w-4 h-4" aria-hidden />Back to chat
        </Link>

        <h1 className="text-2xl font-semibold text-heading mt-4">Call DocuChat AI</h1>
        <p className="text-sm text-muted mt-1">Pick up to {MAX_DOCS} documents, start the call, and just talk. Headphones recommended.</p>

        {status === null && (
          <>
            <div className="mt-5 rounded-lg border border-border bg-card divide-y divide-border max-h-64 overflow-y-auto">
              {docs === null ? (
                <div className="p-4 text-sm text-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading documents...</div>
              ) : docs.length === 0 ? (
                <div className="p-4 text-sm text-muted">No documents yet. Upload one in the chat first (or call without a document for general questions).</div>
              ) : (
                docs.map((d) => (
                  <label key={d.id} className="flex items-center gap-3 px-4 py-2.5 text-sm cursor-pointer hover:bg-surface">
                    <input type="checkbox" checked={picked.includes(d.id)} onChange={() => toggle(d.id)} className="accent-[var(--accent)]" />
                    <FileText className="w-4 h-4 text-muted shrink-0" aria-hidden />
                    <span className="truncate">{d.name}</span>
                  </label>
                ))
              )}
            </div>
            <button
              onClick={start}
              disabled={docs === null}
              className="mt-5 w-full flex items-center justify-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white py-3 font-medium cursor-pointer"
            >
              <Phone className="w-5 h-5" aria-hidden />Start call{picked.length ? ` (${picked.length} doc${picked.length > 1 ? "s" : ""})` : ""}
            </button>
          </>
        )}

        {status !== null && (
          <div className="mt-8 flex flex-col items-center">
            <div
              className={`w-28 h-28 rounded-full bg-accent/15 border border-accent/40 flex items-center justify-center ${
                status === "Listening..." ? "animate-pulse" : ""
              }`}
            >
              <Phone className="w-10 h-10 text-accent-strong" aria-hidden />
            </div>
            <p className="mt-4 text-sm text-accent-strong" aria-live="polite">{status}</p>
            <button onClick={hangUp} className="mt-5 flex items-center gap-2 rounded-full bg-red-600 hover:bg-red-700 text-white px-6 py-3 font-medium cursor-pointer">
              <PhoneOff className="w-5 h-5" aria-hidden />End call
            </button>
          </div>
        )}

        {lines.length > 0 && (
          <div className="mt-8 space-y-3">
            {lines.map((l, i) => (
              <div key={i} className={`text-sm rounded-lg px-4 py-2.5 ${l.who === "you" ? "bg-accent/10 ml-8" : "bg-card border border-border mr-8"}`}>
                <span className="block text-[11px] text-muted mb-0.5">{l.who === "you" ? "You" : "DocuChat AI"}</span>
                <span className="whitespace-pre-wrap">{l.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
