"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import type { Message, UploadedDoc, Lang } from "./types";
import { MAX_DOCS } from "./types";
import { Send, Paperclip, Square, Mic, Loader2, Phone, PhoneOff } from "lucide-react";
import { authFetch } from "@/src/lib/auth-fetch";
import { startRecorder } from "@/src/lib/record-audio";

// Minimal Web Speech API typings (not in lib.dom)
interface SpeechRec {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechWindow = { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
const speechCtor = () => {
  const w = window as unknown as SpeechWindow;
  return w.SpeechRecognition || w.webkitSpeechRecognition;
};
const savedVoice = () => {
  try {
    return localStorage.getItem("docuchat_voice");
  } catch {
    return null;
  }
};

// Speech recognition language for each answer-language setting ("auto" follows the browser's language)
const speechLang = (lang: Lang) => (lang === "fil" ? "fil-PH" : lang === "en" ? "en-US" : navigator.language || "en-US");

// Can this browser record audio (for the server-side transcription fallback)?
const canRecord = () => !!navigator.mediaDevices && "MediaRecorder" in window;

const MIC_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access was blocked. Allow it in your browser's site settings.",
  "service-not-allowed": "Microphone access was blocked. Allow it in your browser's site settings.",
  "no-speech": "I didn't hear anything. Try again.",
  "audio-capture": "No microphone found.",
  network: "Voice input isn't available right now. Please try again.",
  "language-not-supported": "Your browser doesn't support voice input in this language.",
};

type ComposerProps = {
  messages: Message[];
  documents: UploadedDoc[];
  generating: boolean;
  onStop: () => void;
  uploading: boolean;
  message: string;
  setMessage: (v: string) => void;
  currentDocument: string | null;
  openFileDialog: () => void;
  handleSend: (e?: React.SyntheticEvent, customText?: string) => void;
  language: Lang;
};

export function Composer({
  messages, documents, generating, onStop, uploading, message, setMessage, currentDocument, openFileDialog, handleSend, language,
}: ComposerProps) {
  // Voice input. Two modes:
  //  "native": the browser's Web Speech API (live text; Chrome/Edge/Safari)
  //  "record": record audio, transcribe on the server. Used when native is missing or its speech
  //            service fails (Brave, Firefox, blocked Google speech service => "network" error).
  const [micSupported] = useState(() => typeof window !== "undefined" && (!!speechCtor() || canRecord()));
  const [mode, setMode] = useState<"native" | "record">(() =>
    typeof window !== "undefined" && speechCtor() && savedVoice() !== "record" ? "native" : "record"
  );
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const recRef = useRef<SpeechRec | null>(null); // native SpeechRecognition
  const recorderRef = useRef<Awaited<ReturnType<typeof startRecorder>> | null>(null);
  const autoStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageRef = useRef(message);
  useEffect(() => {
    messageRef.current = message;
  });

  useEffect(() => {
    return () => {
      recRef.current?.abort();
      recorderRef.current?.cancel();
      if (autoStopRef.current) clearTimeout(autoStopRef.current);
    };
  }, []);

  // Append spoken words after whatever is already typed
  const appendSpoken = (spoken: string) => {
    const cur = messageRef.current;
    setMessage((cur && !cur.endsWith(" ") ? cur + " " : cur) + spoken);
  };

  const startRecording = async () => {
    try {
      recorderRef.current = await startRecorder();
      setListening(true);
      autoStopRef.current = setTimeout(stopRecording, 60_000); // keeps the upload small
    } catch {
      toast.error("Couldn't access the microphone. Allow it in your browser's site settings.");
    }
  };

  const stopRecording = async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    if (autoStopRef.current) clearTimeout(autoStopRef.current);
    setListening(false);
    setTranscribing(true);
    try {
      const wav = await recorder.stop();
      const form = new FormData();
      form.append("audio", wav, "voice.wav");
      form.append("language", language);
      const res = await authFetch("/api/transcribe", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Transcription failed");
      if (data.text) appendSpoken(data.text);
      else toast.info("I didn't hear anything. Try again.");
    } catch (err) {
      toast.error((err as Error)?.message || "Voice input failed. Please try again.");
    } finally {
      setTranscribing(false);
    }
  };

  // Stop listening once a message is on its way
  useEffect(() => {
    if (generating) {
      recRef.current?.stop();
      stopRecording();
    }
  }, [generating]); // eslint-disable-line react-hooks/exhaustive-deps

  const startNative = () => {
    const rec = new (speechCtor()!)();
    rec.lang = speechLang(language);
    rec.interimResults = true;
    rec.continuous = false;
    const base = messageRef.current && !messageRef.current.endsWith(" ") ? messageRef.current + " " : messageRef.current;
    let switchedToRecording = false;
    rec.onresult = (e) => {
      const spoken = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join("");
      setMessage(base + spoken);
    };
    rec.onerror = (e) => {
      if (e.error === "network" && canRecord()) {
        // The browser's speech service is unreachable: remember that and record + transcribe on the server instead
        switchedToRecording = true;
        setMode("record");
        try {
          localStorage.setItem("docuchat_voice", "record");
        } catch {}
        toast.info("Your browser's speech service isn't available, so I'll record and transcribe instead.");
        startRecording();
      } else {
        toast.error(MIC_ERRORS[e.error] || "Voice input failed. Please try again.");
      }
    };
    rec.onend = () => {
      if (!switchedToRecording) setListening(false);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const toggleMic = () => {
    if (transcribing) return;
    if (listening) {
      if (mode === "native") recRef.current?.stop();
      else stopRecording();
      return;
    }
    if (mode === "native") startNative();
    else startRecording();
  };

  // Call mode (hands-free): listen -> auto-send on silence -> speak the answer -> listen again.
  // shortcut: browser Web Speech + speechSynthesis only (Chrome/Edge/Safari), no barge-in; use headphones to avoid echo.
  const [canCall] = useState(() => typeof window !== "undefined" && (!!speechCtor() || canRecord()) && "speechSynthesis" in window);
  const [callStatus, setCallStatus] = useState<string | null>(null);
  const callRef = useRef(false);
  const silentRef = useRef(0);
  const recordCallRef = useRef(false); // browser speech service unavailable: record + transcribe instead
  const sendRef = useRef(handleSend);
  useEffect(() => {
    sendRef.current = handleSend;
  });

  const endCall = () => {
    callRef.current = false;
    setCallStatus(null);
    recRef.current?.abort();
    window.speechSynthesis.cancel();
    recorderRef.current?.cancel();
    recorderRef.current = null;
  };

  // No speech heard: try again, give up after 3 quiet rounds
  const nothingHeard = () => {
    if (++silentRef.current >= 3) {
      endCall();
      toast.info("Call ended: I didn't hear anything.");
    } else listenOnce();
  };

  // Fallback when the browser speech service is blocked: record until you stop talking, transcribe on the server
  const recordOnce = async () => {
    setCallStatus("Listening...");
    try {
      const rec = await startRecorder({
        onSilence: async (heard) => {
          recorderRef.current = null;
          if (!callRef.current) return rec.cancel();
          if (!heard) {
            rec.cancel();
            return nothingHeard();
          }
          setCallStatus("Thinking...");
          try {
            const form = new FormData();
            form.append("audio", await rec.stop(), "voice.wav");
            form.append("language", language);
            const res = await authFetch("/api/transcribe", { method: "POST", body: form });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || "Transcription failed");
            if (!callRef.current) return;
            if (data.text) {
              silentRef.current = 0;
              sendRef.current(undefined, data.text);
            } else nothingHeard();
          } catch (err) {
            endCall();
            toast.error((err as Error).message || "Call ended: voice input failed.");
          }
        },
      });
      recorderRef.current = rec;
    } catch {
      endCall();
      toast.error("Couldn't access the microphone. Allow it in your browser's site settings.");
    }
  };

  const listenOnce = () => {
    if (!callRef.current) return;
    if (recordCallRef.current) return void recordOnce();
    setCallStatus("Listening...");
    const rec = new (speechCtor()!)();
    rec.lang = speechLang(language);
    rec.interimResults = false;
    rec.continuous = false;
    let heard = false;
    rec.onresult = (e) => {
      const text = Array.from(e.results).map((r) => r[0].transcript).join("").trim();
      if (!text) return;
      heard = true;
      silentRef.current = 0;
      setCallStatus("Thinking...");
      sendRef.current(undefined, text);
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || !callRef.current) return;
      if (e.error === "network" && canRecord()) {
        recordCallRef.current = true;
        toast.info("Your browser's speech service isn't available, so I'll record and transcribe instead.");
        return void recordOnce();
      }
      endCall();
      toast.error(MIC_ERRORS[e.error] || "Call ended: voice input failed.");
    };
    rec.onend = () => {
      if (heard || !callRef.current) return;
      nothingHeard();
    };
    recRef.current = rec;
    try {
      rec.start();
    } catch {
      endCall();
    }
  };

  const speak = (text: string) => {
    // Read plain text: drop code and markdown symbols; short sentences avoid Chrome cutting long utterances
    const plain = text
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/^\s*[-*+]\s+/gm, "")
      .replace(/[*_#`>|]/g, "");
    const parts = (plain.match(/[^.!?\n]+[.!?]*/g) ?? []).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return listenOnce();
    setCallStatus("Speaking...");
    window.speechSynthesis.cancel();
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.lang = speechLang(language);
      if (i === parts.length - 1) u.onend = u.onerror = listenOnce;
      window.speechSynthesis.speak(u);
    });
  };

  const startCall = () => {
    callRef.current = true;
    silentRef.current = 0;
    recordCallRef.current = !speechCtor() || savedVoice() === "record";
    listenOnce();
  };

  // A reply finished (or was stopped): speak it, then listen again
  useEffect(() => {
    if (!callRef.current) return;
    if (generating) return;
    const last = messages[messages.length - 1];
    if (last?.sender === "ai") speak(last.text); // eslint-disable-line react-hooks/set-state-in-effect
    else listenOnce();
  }, [generating]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => endCall, []);

  // Prefer questions generated from the documents; fall back to generic ones
  const suggested = documents.flatMap((d) => d.questions ?? []).slice(0, 3);
  const quickPrompts = suggested.length
    ? suggested
    : [
        "Summarize this document briefly",
        "What are the main key points?",
        "Extract important action items or dates",
      ];

  return (
<>
        {documents.length > 0 && !messages.some((m) => m.sender === "user") && !generating && (
          <div className="px-4 sm:px-6 max-w-3xl mx-auto w-full pb-2">
            <div className="flex flex-wrap items-center gap-2 pb-1">
              <span className="text-xs text-muted shrink-0">Try asking:</span>
              {quickPrompts.map((prompt, index) => (
                <button
                  key={index}
                  onClick={() => handleSend(undefined, prompt)}
                  className="text-xs bg-card hover:bg-surface border border-border hover:border-accent/40 text-foreground py-1.5 px-3 rounded-full text-left transition-colors cursor-pointer"
                >
                  {prompt} →
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Input Bar */}
        <div className="p-4 sm:p-5 border-t border-border bg-card/80">
          {callStatus && (
            <div className="max-w-3xl mx-auto mb-3 flex items-center justify-between rounded-lg border border-accent/40 bg-accent/10 px-4 py-2 text-sm text-accent-strong">
              <span className="flex items-center gap-2"><Phone className="w-4 h-4" aria-hidden />On a call - {callStatus}</span>
              <button type="button" onClick={endCall} className="flex items-center gap-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white px-3 py-1 text-xs font-medium cursor-pointer">
                <PhoneOff className="w-3.5 h-3.5" aria-hidden />End
              </button>
            </div>
          )}
          <form onSubmit={handleSend} className="max-w-3xl mx-auto">
            <div className="relative flex items-center bg-background border border-border focus-within:border-accent rounded-lg p-1.5 transition-all">
              <button
                type="button"
                onClick={openFileDialog}
                disabled={uploading || documents.length >= MAX_DOCS}
                title={documents.length >= MAX_DOCS ? `Limit reached (${MAX_DOCS}/${MAX_DOCS})` : "Attach document"}
                className="p-2.5 text-muted hover:text-accent-strong hover:bg-card rounded-lg transition-colors cursor-pointer shrink-0 disabled:opacity-40"
              >
                <Paperclip className="w-5 h-5" />
              </button>

              <input
                type="text"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={
                  documents.length === 1
                    ? `Ask anything about "${documents[0].name}"...`
                    : documents.length > 1
                    ? `Ask across your ${documents.length} attached documents...`
                    : "Message DocuChat AI or upload a document to get started..."
                }
                disabled={generating}
                className="flex-1 bg-transparent px-3 py-2 text-sm sm:text-base text-foreground placeholder-muted focus:outline-none disabled:opacity-60"
              />

              {!callStatus && !generating && (
                <Link
                  href="/call"
                  title="Open the voice call page"
                  className="p-2.5 rounded-lg text-muted hover:text-accent-strong hover:bg-card transition-colors cursor-pointer shrink-0"
                >
                  <Phone className="w-5 h-5" />
                </Link>
              )}

              {canCall && !callStatus && !generating && (
                <button
                  type="button"
                  onClick={startCall}
                  title="Start a voice call"
                  className="p-2.5 rounded-lg text-muted hover:text-accent-strong hover:bg-card transition-colors cursor-pointer shrink-0"
                >
                  <Phone className="w-5 h-5" />
                </button>
              )}

              {micSupported && !generating && (
                <button
                  type="button"
                  onClick={toggleMic}
                  disabled={transcribing}
                  title={
                    transcribing ? "Transcribing..." : listening ? (mode === "record" ? "Tap to stop and transcribe" : "Stop listening") : "Speak your question"
                  }
                  className={`p-2.5 rounded-lg transition-colors cursor-pointer shrink-0 disabled:cursor-wait ${
                    listening ? "bg-red-600 text-white" : "text-muted hover:text-accent-strong hover:bg-card"
                  }`}
                >
                  {transcribing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Mic className="w-5 h-5" />}
                </button>
              )}

              {generating ? (
                <button
                  type="button"
                  onClick={onStop}
                  title="Stop generating"
                  className="p-2.5 bg-foreground hover:bg-heading text-background rounded-lg transition-colors cursor-pointer shrink-0"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!message.trim()}
                  className="p-2.5 bg-accent hover:bg-accent-hover disabled:bg-border text-white disabled:text-muted rounded-lg transition-all disabled:cursor-not-allowed cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted px-2 pt-2">
              <span>Press Enter to send • Drag & drop anywhere</span>
              {currentDocument && <span className="truncate max-w-[200px]">Active: {currentDocument}</span>}
            </div>
          </form>
        </div>
</>
  );
}
