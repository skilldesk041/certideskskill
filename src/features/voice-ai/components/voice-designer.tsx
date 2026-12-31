"use client";

import * as React from "react";
import { Download, Play, RotateCcw, Square, Volume2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

interface SynthesisMetrics {
  provider: string;
  voiceId: string | null;
  language: string | null;
  normalizedText: string | null;
  characters: number;
  durationMs: number | null;
  processingMs: number | null;
  ttfaMs: number | null;
  rtf: number | null;
  cacheHit: boolean;
  estimatedCostUsd: number;
  contentType: string;
}

export function VoiceDesigner() {
  const [text, setText] = React.useState(
    "Namaste, main CertiDesk ka automated AI assistant bol raha hoon. Aapki ₹500 pending fees hai."
  );
  const [provider, setProvider] = React.useState("piper");
  const [language, setLanguage] = React.useState<"hinglish" | "hi" | "en">("hinglish");
  const [speed, setSpeed] = React.useState(1.0);
  const [pitch, setPitch] = React.useState(0);
  const [volume, setVolume] = React.useState(1.0);
  const [loading, setLoading] = React.useState(false);
  const [audioUrl, setAudioUrl] = React.useState<string | null>(null);
  const [metrics, setMetrics] = React.useState<SynthesisMetrics | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  React.useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  async function handleGenerate() {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/voice-ai/tts/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          provider,
          allow_cache: true,
          voice_config: {
            language,
            speed,
            pitch,
            volume,
            output_format: "wav",
            sample_rate_hz: 16000,
          },
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          audio_base64: string;
          content_type: string;
          provider: string;
          voice_id: string | null;
          language: string | null;
          normalized_text: string | null;
          characters: number;
          duration_ms: number | null;
          processing_duration_ms: number | null;
          time_to_first_audio_ms: number | null;
          real_time_factor: number | null;
          cache_hit: boolean;
          estimated_cost_usd: number;
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error?.message || "Speech synthesis failed.");
        return;
      }

      const bin = atob(json.data.audio_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      const blob = new Blob([bytes], { type: json.data.content_type || "audio/wav" });
      const nextUrl = URL.createObjectURL(blob);
      setAudioUrl(nextUrl);
      setMetrics({
        provider: json.data.provider,
        voiceId: json.data.voice_id,
        language: json.data.language,
        normalizedText: json.data.normalized_text,
        characters: json.data.characters,
        durationMs: json.data.duration_ms,
        processingMs: json.data.processing_duration_ms,
        ttfaMs: json.data.time_to_first_audio_ms,
        rtf: json.data.real_time_factor,
        cacheHit: json.data.cache_hit,
        estimatedCostUsd: json.data.estimated_cost_usd,
        contentType: json.data.content_type,
      });
    } catch {
      setErrorMsg("Network error while requesting voice synthesis.");
    } finally {
      setLoading(false);
    }
  }

  function handlePlay() {
    void audioRef.current?.play();
  }

  function handleStop() {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
  }

  function handleDownload() {
    if (!audioUrl) return;
    const a = document.createElement("a");
    a.href = audioUrl;
    a.download = "certidesk-tts-preview.wav";
    a.click();
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Volume2 className="text-primary h-4 w-4" aria-hidden="true" />
              Voice Designer — Multilingual TTS Playground
            </CardTitle>
            <CardDescription>
              Synthesize Hindi, English, and Hinglish previews with deterministic
              currency/date normalization and safe static-phrase caching. Zero fake audio.
            </CardDescription>
          </div>
          <Badge variant="outline">Phase 4 — Outbound Disabled</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">TTS Provider</span>
            <select
              className="border-border bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-xs"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
            >
              <option value="piper">Piper (Local CPU)</option>
              <option value="sarvam">Sarvam AI (hi-IN / en-IN, Paid)</option>
              <option value="openai_tts">OpenAI TTS (Paid)</option>
              <option value="elevenlabs">ElevenLabs Multilingual (Paid)</option>
              <option value="azure_speech">Azure Neural Speech (Paid)</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">Language</span>
            <select
              className="border-border bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-xs"
              value={language}
              onChange={(e) =>
                setLanguage(e.target.value as "hinglish" | "hi" | "en")
              }
            >
              <option value="hinglish">Hinglish (Code-switched)</option>
              <option value="hi">Hindi (hi-IN)</option>
              <option value="en">English (en-IN)</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">Speed: {speed.toFixed(2)}x</span>
            <input
              type="range"
              min="0.5"
              max="2.0"
              step="0.05"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              className="w-full"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">Pitch: {pitch}</span>
            <input
              type="range"
              min="-10"
              max="10"
              step="1"
              value={pitch}
              onChange={(e) => setPitch(Number(e.target.value))}
              className="w-full"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">Volume: {volume.toFixed(2)}</span>
            <input
              type="range"
              min="0.1"
              max="2.0"
              step="0.1"
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              className="w-full"
            />
          </label>
        </div>

        <label className="block space-y-1 text-xs">
          <span className="text-muted font-medium">
            Speech Text (use synthetic fee examples only)
          </span>
          <textarea
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="border-border bg-background text-foreground w-full rounded-md border p-2 text-xs"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={handleGenerate} disabled={loading || !text.trim()}>
            {loading ? <Spinner className="mr-1.5 h-3.5 w-3.5" /> : null}
            Generate Voice
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handlePlay}
            disabled={!audioUrl}
          >
            <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Play
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleStop}
            disabled={!audioUrl}
          >
            <Square className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Stop
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              handleStop();
              handlePlay();
            }}
            disabled={!audioUrl}
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Replay
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleDownload}
            disabled={!audioUrl}
          >
            <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Download
          </Button>
        </div>

        {audioUrl ? (
          <audio ref={audioRef} src={audioUrl} controls className="w-full" />
        ) : null}

        {errorMsg ? (
          <div className="border-danger/40 text-danger rounded-md border p-2.5 font-mono text-xs">
            {errorMsg}
          </div>
        ) : null}

        {metrics ? (
          <div className="border-border bg-surface/50 space-y-2 rounded-lg border p-3 text-xs">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <div>
                TTFA:{" "}
                <span className="text-foreground font-mono">
                  {metrics.ttfaMs ?? "—"}ms
                </span>
              </div>
              <div>
                Duration:{" "}
                <span className="text-foreground font-mono">
                  {metrics.durationMs ?? "—"}ms
                </span>
              </div>
              <div>
                RTF:{" "}
                <span className="text-foreground font-mono">
                  {metrics.rtf ?? "—"}
                </span>
              </div>
              <div>
                Cache:{" "}
                <span className="text-foreground font-mono">
                  {metrics.cacheHit ? "HIT" : "MISS"}
                </span>
              </div>
              <div>
                Chars:{" "}
                <span className="text-foreground font-mono">{metrics.characters}</span>
              </div>
              <div>
                Est. Cost:{" "}
                <span className="text-foreground font-mono">
                  ${metrics.estimatedCostUsd.toFixed(6)}
                </span>
              </div>
            </div>
            {metrics.normalizedText ? (
              <p className="text-muted">
                Normalized: <span className="text-foreground">{metrics.normalizedText}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
