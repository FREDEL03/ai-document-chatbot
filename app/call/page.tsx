"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Phone, PhoneOff, ArrowLeft, FileText, Loader2, Check, Square, Mic } from "lucide-react";
import { authFetch } from "@/src/lib/auth-fetch";
import { getSupabaseClient } from "@/src/lib/supabase-client";
import { startRecorder } from "@/src/lib/record-audio";
import { MAX_DOCS } from "@/app/components/chat/types";

type Doc = { id: string; name: string };
type Line = { id: number; who: "you" | "ai"; text: string };

// Voice-only call with the AI about chosen documents. The mic stays open the whole call:
// speak while the AI is answering and it cuts itself off (or press "Stop answer"). Replies are
// streamed and spoken sentence by sentence so the AI starts talking before the full answer exists.
// shortcut: speech is transcribed on the server (slower than Web Speech); on speakers, echo can cut the AI off, so headphones are best.
export default function CallPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null); // null = not on a call
  const [lines, setLines] = useState<Line[]>([]);
  const onCall = useRef(false);
  const busy = useRef(false); // AI is thinking or speaking
  const turn = useRef(0); // bumped on every new question / interruption; stale work checks it
  const abortRef = useRef<AbortController | null>(null);
  const recorder = useRef<Awaited<ReturnType<typeof startRecorder>> | null>(null);
  const silent = useRef(0);
  const [ptt, setPtt] = useState(false); // push-to-talk: the mic is only on while the button is held
  const pttRef = useRef(false);
  const held = useRef(false);
  const holdRec = useRef<Awaited<ReturnType<typeof startRecorder>> | null>(null);
  const idle = () => (pttRef.current ? "Hold the button to talk" : "Listening...");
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

  // Stop whatever the AI is doing (answer request, voice) but stay on the call
  const interrupt = () => {
    turn.current++;
    abortRef.current?.abort();
    audioRef.current?.pause();
    audioRef.current = null;
    window.speechSynthesis.cancel();
    busy.current = false;
    if (onCall.current) setStatus(idle());
  };

  const hangUp = () => {
    onCall.current = false;
    interrupt();
    setStatus(null);
    recorder.current?.cancel();
    recorder.current = null;
    holdRec.current?.cancel();
    holdRec.current = null;
    held.current = false;
  };
  useEffect(() => hangUp, []); // eslint-disable-line react-hooks/exhaustive-deps

  const quiet = () => {
    if (++silent.current >= 3) {
      hangUp();
      toast.info("Call ended: I didn't hear anything.");
    } else listen();
  };

  // Transcribe a finished recording and ask the AI
  const send = async (rec: NonNullable<typeof recorder.current>) => {
    try {
      const form = new FormData();
      form.append("audio", await rec.stop(), "voice.wav");
      form.append("language", localStorage.getItem("docuchat_lang") || "auto");
      const res = await authFetch("/api/transcribe", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Transcription failed");
      if (!onCall.current) return;
      if (!data.text) {
        if (pttRef.current) {
          toast.info("I didn't catch that. Hold the button and try again.");
          setStatus(idle());
        }
        return;
      }
      silent.current = 0;
      ask(data.text);
    } catch (err) {
      hangUp();
      toast.error((err as Error).message || "Call ended: voice input failed.");
    }
  };

  const pressStart = async () => {
    if (!onCall.current || held.current) return;
    held.current = true;
    interrupt();
    try {
      const rec = await startRecorder();
      if (!held.current || !onCall.current) return rec.cancel(); // released before the mic opened
      holdRec.current = rec;
      setStatus("Listening...");
    } catch {
      held.current = false;
      toast.error("Couldn't access the microphone. Allow it in your browser's site settings.");
    }
  };

  const pressEnd = () => {
    if (!held.current) return;
    held.current = false;
    const rec = holdRec.current;
    holdRec.current = null;
    if (!rec) return;
    setStatus("Thinking...");
    send(rec);
  };

  const switchMode = () => {
    const next = !pttRef.current;
    pttRef.current = next;
    setPtt(next);
    if (next) {
      recorder.current?.cancel();
      recorder.current = null;
      if (!busy.current) setStatus(idle());
    } else listen();
  };

  const listen = async () => {
    if (!onCall.current || pttRef.current) return;
    try {
      const rec = await startRecorder({
        quietMs: 900,
        level: () => (busy.current ? 40 : 8), // louder bar while the AI talks, so its own echo rarely counts
        onSpeech: () => busy.current && interrupt(),
        onSilence: async (heard) => {
          recorder.current = null;
          if (!onCall.current) return rec.cancel();
          if (!heard) {
            rec.cancel();
            return busy.current ? listen() : quiet();
          }
          listen(); // keep the mic open for the next question while this one is processed
          send(rec);
        },
      });
      recorder.current = rec;
    } catch {
      hangUp();
      toast.error("Couldn't access the microphone. Allow it in your browser's site settings.");
    }
  };

  const clean = (t: string) =>
    t
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/[*_#`>|]/g, "")
      .trim();

  // Natural Gemini voice for one sentence; null if it failed (the browser voice covers for it)
  const tts = async (text: string, signal: AbortSignal): Promise<string | null> => {
    try {
      const res = await authFetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal,
      });
      return res.ok ? URL.createObjectURL(await res.blob()) : null;
    } catch {
      return null;
    }
  };

  const play = (url: string | null, text: string) =>
    new Promise<void>((resolve) => {
      if (url) {
        const audio = new Audio(url);
        audio.playbackRate = 1.15; // the voice is a bit slow; pitch is preserved
        audioRef.current = audio;
        audio.onended = audio.onerror = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.play().catch(() => resolve());
      } else {
        const u = new SpeechSynthesisUtterance(text);
        u.onend = u.onerror = () => resolve();
        window.speechSynthesis.speak(u);
      }
    });

  const ask = async (text: string) => {
    interrupt();
    const me = turn.current;
    const alive = () => onCall.current && turn.current === me;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    busy.current = true;
    setStatus("Thinking...");
    const aiId = Date.now();
    setLines((l) => [...l, { id: aiId - 1, who: "you", text }]);

    // Sentences are voiced in order; each voice request starts as soon as its sentence is complete
    const queue: Promise<{ url: string | null; text: string }>[] = [];
    let streamDone = false;
    let playing = false;
    const pump = async () => {
      if (playing) return;
      playing = true;
      while (queue.length && alive()) {
        const next = await queue.shift()!;
        if (!alive()) break;
        setStatus("Speaking...");
        await play(next.url, next.text);
      }
      playing = false;
      if (streamDone && !queue.length && alive()) {
        busy.current = false;
        setStatus(idle());
      }
    };
    const enqueue = (sentence: string) => {
      const s = clean(sentence);
      if (!s) return;
      queue.push(tts(s, ctrl.signal).then((url) => ({ url, text: s })));
      pump();
    };

    try {
      const ids = pickedRef.current;
      const res = await authFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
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
      let shown = "";
      let pending = "";
      let sent = 0;
      const add = (chunk: string) => {
        if (!alive()) return;
        shown += chunk;
        setLines((l) =>
          l.some((x) => x.id === aiId)
            ? l.map((x) => (x.id === aiId ? { ...x, text: shown.trimStart() } : x))
            : [...l, { id: aiId, who: "ai", text: shown.trimStart() }]
        );
        pending += chunk;
        // The first voice request goes out at the first comma/sentence end (~20+ chars) so the AI starts talking sooner
        for (;;) {
          const m = pending.match(sent ? /^([\s\S]*?[.!?\n])\s+/ : /^([\s\S]{20,}?[.!?,;:\n])\s+/);
          if (!m) break;
          enqueue(m[1]);
          sent++;
          pending = pending.slice(m[0].length);
        }
      };
      if (res.headers.get("content-type")?.includes("application/json") || !res.body) {
        // Errors, cached and mock answers come back as JSON
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Failed to get response");
        add(`${d.answer ?? ""} `);
      } else {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          add(dec.decode(value, { stream: true }));
        }
      }
      if (!alive()) return;
      enqueue(pending);
      streamDone = true;
      if (!queue.length && !playing) interrupt(); // nothing to say: back to listening
      else pump();
    } catch (err) {
      if ((err as Error).name === "AbortError" || !alive()) return;
      hangUp();
      toast.error((err as Error).message || "Call ended: the AI could not answer.");
    }
  };

  const start = () => {
    onCall.current = true;
    silent.current = 0;
    setLines([]);
    setStatus(idle());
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
            {ptt && (
              <button
                onPointerDown={pressStart}
                onPointerUp={pressEnd}
                onPointerLeave={pressEnd}
                onPointerCancel={pressEnd}
                onContextMenu={(e) => e.preventDefault()}
                className="mt-6 w-40 h-40 rounded-full bg-accent hover:bg-accent-hover active:scale-95 text-white font-medium shadow-lg select-none touch-none cursor-pointer transition-transform flex flex-col items-center justify-center gap-1"
              >
                <Mic className="w-8 h-8" aria-hidden />
                <span className="text-sm">{status === "Listening..." ? "Release to send" : "Hold to talk"}</span>
              </button>
            )}
            {(status === "Speaking..." || status === "Thinking...") && (
              <button onClick={interrupt} className="mt-6 flex items-center gap-2 rounded-full bg-foreground hover:bg-heading text-background px-6 py-2.5 text-sm font-medium cursor-pointer transition-colors">
                <Square className="w-4 h-4 fill-current" aria-hidden />Stop answer
              </button>
            )}
            <button onClick={switchMode} className="mt-4 text-xs text-muted hover:text-accent-strong underline cursor-pointer">
              {ptt ? "Switch to hands-free" : "Switch to push-to-talk"}
            </button>
            <button onClick={hangUp} className="mt-4 flex items-center gap-2 rounded-full bg-red-600 hover:bg-red-700 text-white px-7 py-3 font-medium shadow-lg shadow-red-600/20 cursor-pointer transition-colors">
              <PhoneOff className="w-5 h-5" aria-hidden />End call
            </button>
          </div>
        )}

        {lines.length > 0 && (
          <div className="mt-8 space-y-3 pb-6">
            {lines.map((l) => (
              <div key={l.id} className={`flex ${l.who === "you" ? "justify-end" : "justify-start"}`}>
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
