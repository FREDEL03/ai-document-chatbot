"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Phone, PhoneOff, ArrowLeft, FileText, Loader2, Check } from "lucide-react";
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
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
    audioRef.current?.pause();
    audioRef.current = null;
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
          voice: true,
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

  const speak = async (text: string) => {
    // Plain text only
    const plain = text
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/[*_#`>|]/g, "")
      .trim();
    if (!plain) return listen();
    setStatus("Speaking...");
    // Natural Gemini voice first; the browser voice is the fallback if that fails
    try {
      const res = await authFetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: plain }),
      });
      if (!res.ok) throw new Error("tts");
      const url = URL.createObjectURL(await res.blob());
      if (!onCall.current) return URL.revokeObjectURL(url);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = audio.onerror = () => {
        URL.revokeObjectURL(url);
        listen();
      };
      return void (await audio.play());
    } catch {
      if (!onCall.current) return;
    }
    // Short sentences keep Chrome from cutting long utterances
    const parts = (plain.match(/[^.!?\n]+[.!?]*/g) ?? []).map((x) => x.trim()).filter(Boolean);
    window.speechSynthesis.cancel();
    // Use a Filipino voice only if the device has one; otherwise the default voice reads Taglish fine
    const fil = window.speechSynthesis.getVoices().find((v) => /^(fil|tl)/i.test(v.lang));
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      if (fil) u.voice = fil;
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

  const live = status !== null;
  const tone = status === "Speaking..." ? "bg-green-500" : status === "Thinking..." ? "bg-amber-500" : "bg-accent";

  return (
    <main className="min-h-screen bg-gradient-to-b from-accent/10 via-background to-background text-foreground flex flex-col items-center px-4 py-6">
      <div className="w-full max-w-xl flex flex-col flex-1">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-accent-strong self-start">
          <ArrowLeft className="w-4 h-4" aria-hidden />Back to chat
        </Link>

        {!live && (
          <>
            <div className="text-center mt-8">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-accent/15 border border-accent/30 flex items-center justify-center">
                <Phone className="w-7 h-7 text-accent-strong" aria-hidden />
              </div>
              <h1 className="text-3xl font-semibold text-heading mt-4">Call DocuChat AI</h1>
              <p className="text-sm text-muted mt-2">Choose up to {MAX_DOCS} documents, then just talk. Headphones recommended.</p>
            </div>

            <div className="mt-8 rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="px-4 py-2.5 text-xs font-medium text-muted border-b border-border flex justify-between">
                <span>Your documents</span>
                <span>{picked.length}/{MAX_DOCS} selected</span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-border">
                {docs === null ? (
                  <div className="p-5 text-sm text-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading documents...</div>
                ) : docs.length === 0 ? (
                  <div className="p-5 text-sm text-muted">No documents yet. Upload one in the chat first, or call without a document for general questions.</div>
                ) : (
                  docs.map((d) => {
                    const on = picked.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => toggle(d.id)}
                        aria-pressed={on}
                        className={`w-full flex items-center gap-3 px-4 py-3 text-sm text-left cursor-pointer transition-colors ${on ? "bg-accent/10" : "hover:bg-surface"}`}
                      >
                        <FileText className={`w-4 h-4 shrink-0 ${on ? "text-accent-strong" : "text-muted"}`} aria-hidden />
                        <span className="truncate flex-1">{d.name}</span>
                        {on && <Check className="w-4 h-4 text-accent-strong shrink-0" aria-hidden />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <button
              onClick={start}
              disabled={docs === null}
              className="mt-6 w-full flex items-center justify-center gap-2 rounded-full bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white py-3.5 font-medium shadow-lg shadow-green-600/20 cursor-pointer transition-colors"
            >
              <Phone className="w-5 h-5" aria-hidden />Start call{picked.length ? ` · ${picked.length} doc${picked.length > 1 ? "s" : ""}` : ""}
            </button>
          </>
        )}

        {live && (
          <div className="mt-10 flex flex-col items-center">
            <div className="relative w-36 h-36 flex items-center justify-center">
              <span className={`absolute inset-0 rounded-full ${tone} opacity-20 ${status === "Thinking..." ? "animate-ping" : "animate-pulse"}`} />
              <span className={`absolute inset-4 rounded-full ${tone} opacity-30`} />
              <span className={`relative w-20 h-20 rounded-full ${tone} flex items-center justify-center text-white shadow-lg`}>
                <Phone className="w-9 h-9" aria-hidden />
              </span>
            </div>
            <p className="mt-5 text-lg font-medium text-heading" aria-live="polite">{status}</p>
            <p className="text-xs text-muted mt-1">{docs?.filter((d) => picked.includes(d.id)).map((d) => d.name).join(", ") || "General chat"}</p>
            <button onClick={hangUp} className="mt-6 flex items-center gap-2 rounded-full bg-red-600 hover:bg-red-700 text-white px-7 py-3 font-medium shadow-lg shadow-red-600/20 cursor-pointer transition-colors">
              <PhoneOff className="w-5 h-5" aria-hidden />End call
            </button>
          </div>
        )}

        {lines.length > 0 && (
          <div className="mt-8 space-y-3 pb-6">
            {lines.map((l, i) => (
              <div key={i} className={`flex ${l.who === "you" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[85%] text-sm rounded-2xl px-4 py-2.5 ${l.who === "you" ? "bg-accent text-white rounded-br-sm" : "bg-card border border-border rounded-bl-sm"}`}>
                  <span className="whitespace-pre-wrap">{l.text}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
