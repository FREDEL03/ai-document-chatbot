import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { guard } from "@/src/lib/api-guard";

export const maxDuration = 30;

const MAX_CHARS = 600; // call replies are short; caps cost
const RATE = 24000; // Gemini TTS returns 24 kHz, 16-bit, mono PCM

// Wrap raw PCM in a WAV header so the browser can play it with <audio>
function wav(pcm: Buffer) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Natural-sounding voice for the call page (replaces the robotic browser speech)
export async function POST(request: NextRequest) {
  try {
    const auth = await guard(request, "tts", 60);
    if (auth instanceof NextResponse) return auth;

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "Missing API key" }, { status: 500 });

    const { text } = await request.json().catch(() => ({}));
    if (typeof text !== "string" || !text.trim()) {
      return NextResponse.json({ error: "No text" }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: `Say this in a warm, upbeat, casual tone like a young Filipino friend chatting on the phone: ${text.trim().slice(0, MAX_CHARS)}`,
      config: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Leda" } } },
      },
    });
    const b64 = res.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!b64) throw new Error("No audio returned");
    return new NextResponse(new Uint8Array(wav(Buffer.from(b64, "base64"))), { headers: { "Content-Type": "audio/wav" } });
  } catch (error) {
    console.error("TTS error:", error);
    return NextResponse.json({ error: "Could not generate voice" }, { status: 502 });
  }
}
