"use client";

import * as React from "react";
import {
  Copy,
  Download,
  Mic,
  MicOff,
  Pause,
  Play,
  Trash2,
  Upload,
} from "lucide-react";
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

interface TranscriptEntry {
  id: string;
  text: string;
  rawText: string;
  language: string | null;
  provider: string;
  model: string | null;
  durationSec: number | null;
  processingMs: number | null;
  rtf: number | null;
  estimatedCostUsd: number;
  timestamp: string;
}

function float32ToPcm16Bytes(input: Float32Array): Uint8Array {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i += 1) {
    const s = Math.max(-1, Math.min(1, input[i] ?? 0));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function encodeWavFromPcm16(pcmChunks: Uint8Array[], sampleRate: number): Uint8Array {
  const dataLen = pcmChunks.reduce((acc, c) => acc + c.byteLength, 0);
  const wav = new ArrayBuffer(44 + dataLen);
  const view = new DataView(wav);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataLen, true);

  let offset = 44;
  const out = new Uint8Array(wav);
  for (const chunk of pcmChunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function VoiceStudioPlayground({
  backendReachable,
}: {
  backendReachable: boolean;
}) {
  const [devices, setDevices] = React.useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = React.useState<string>("");
  const [permissionState, setPermissionState] = React.useState<string>(() =>
    typeof navigator !== "undefined" && !navigator.mediaDevices
      ? "unsupported"
      : "prompt"
  );
  const [recording, setRecording] = React.useState(false);
  const [paused, setPaused] = React.useState(false);
  const [processing, setProcessing] = React.useState(false);
  const [durationSec, setDurationSec] = React.useState(0);
  const [volumeLevel, setVolumeLevel] = React.useState(0);
  const [language, setLanguage] = React.useState<"auto" | "en" | "hi" | "hinglish">(
    "auto"
  );
  const [provider, setProvider] = React.useState<string>("faster_whisper");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [entries, setEntries] = React.useState<TranscriptEntry[]>([]);
  const [lastDiag, setLastDiag] = React.useState<{
    audioDurationSec: number | null;
    processingMs: number | null;
    rtf: number | null;
    estimatedCostUsd: number;
  } | null>(null);

  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const processorRef = React.useRef<ScriptProcessorNode | null>(null);
  const analyserRef = React.useRef<AnalyserNode | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const pcmChunksRef = React.useRef<Uint8Array[]>([]);
  const pausedRef = React.useRef(false);
  const sampleRateRef = React.useRef(16000);

  React.useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const stopTracks = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    analyserRef.current = null;
    setVolumeLevel(0);
  }, []);

  React.useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) {
      return;
    }
    void navigator.mediaDevices.enumerateDevices().then((list) => {
      setDevices(list.filter((d) => d.kind === "audioinput"));
    });
    return () => stopTracks();
  }, [stopTracks]);

  const drawWaveform = React.useCallback(() => {
    const drawFrame = () => {
      const analyser = analyserRef.current;
      const canvas = canvasRef.current;
      if (!analyser || !canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const bufferLength = analyser.fftSize;
      const dataArray = new Uint8Array(bufferLength);
      analyser.getByteTimeDomainData(dataArray);

      let sumSq = 0;
      for (let i = 0; i < bufferLength; i += 1) {
        const normalized = ((dataArray[i] ?? 128) - 128) / 128;
        sumSq += normalized * normalized;
      }
      const rms = Math.sqrt(sumSq / bufferLength);
      setVolumeLevel(Math.min(100, Math.round(rms * 280)));

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#2563eb";
      ctx.beginPath();
      const sliceWidth = canvas.width / bufferLength;
      let x = 0;
      for (let i = 0; i < bufferLength; i += 1) {
        const v = (dataArray[i] ?? 128) / 128.0;
        const y = (v * canvas.height) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();

      rafRef.current = requestAnimationFrame(drawFrame);
    };
    drawFrame();
  }, []);

  async function submitAudioBytes(
    bytes: Uint8Array,
    filename: string,
    contentType: string
  ) {
    setProcessing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/su/voice-ai/stt/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audio_base64: bytesToBase64(bytes),
          filename,
          content_type: contentType,
          sample_rate_hz: sampleRateRef.current,
          language,
          provider,
          normalize_audio: true,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          transcription: {
            text: string;
            raw_text?: string;
            language: string | null;
            provider: string;
            model: string | null;
            audio_duration_seconds: number | null;
            processing_duration_ms: number | null;
            real_time_factor: number | null;
            estimated_cost_usd?: number;
          };
          audio: { duration_seconds: number };
        };
        error?: { message?: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        setErrorMsg(json.error?.message || "Transcription request failed.");
        return;
      }
      const tr = json.data.transcription;
      setEntries((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: tr.text,
          rawText: tr.raw_text ?? tr.text,
          language: tr.language,
          provider: tr.provider,
          model: tr.model,
          durationSec: json.data?.audio.duration_seconds ?? tr.audio_duration_seconds,
          processingMs: tr.processing_duration_ms,
          rtf: tr.real_time_factor,
          estimatedCostUsd: tr.estimated_cost_usd ?? 0,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
      setLastDiag({
        audioDurationSec:
          json.data.audio.duration_seconds ?? tr.audio_duration_seconds,
        processingMs: tr.processing_duration_ms,
        rtf: tr.real_time_factor,
        estimatedCostUsd: tr.estimated_cost_usd ?? 0,
      });
    } catch {
      setErrorMsg("Network error while sending audio for transcription.");
    } finally {
      setProcessing(false);
    }
  }

  async function handleStartMic() {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setPermissionState("unsupported");
      setErrorMsg("This browser does not support microphone capture.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId } }
          : true,
      });
      setPermissionState("granted");
      streamRef.current = stream;
      pcmChunksRef.current = [];
      setDurationSec(0);
      setPaused(false);

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      sampleRateRef.current = audioCtx.sampleRate;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyserRef.current = analyser;

      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (event) => {
        if (pausedRef.current) return;
        const channel = event.inputBuffer.getChannelData(0);
        pcmChunksRef.current.push(float32ToPcm16Bytes(channel));
      };

      source.connect(analyser);
      analyser.connect(processor);
      processor.connect(audioCtx.destination);

      setRecording(true);
      timerRef.current = window.setInterval(() => {
        if (!pausedRef.current) {
          setDurationSec((s) => s + 1);
        }
      }, 1000);
      rafRef.current = requestAnimationFrame(drawWaveform);

      const updatedDevices = await navigator.mediaDevices.enumerateDevices();
      setDevices(updatedDevices.filter((d) => d.kind === "audioinput"));
    } catch (err) {
      setPermissionState("denied");
      setErrorMsg(
        err instanceof Error
          ? `Microphone access failed: ${err.message}`
          : "Microphone permission was denied."
      );
    }
  }

  async function handleStopAndTranscribe() {
    const chunks = [...pcmChunksRef.current];
    const rate = sampleRateRef.current;
    stopTracks();
    setRecording(false);
    setPaused(false);

    if (chunks.length === 0) {
      setErrorMsg("No audio captured.");
      return;
    }
    const wavBytes = encodeWavFromPcm16(chunks, rate);
    await submitAudioBytes(wavBytes, "recording.wav", "audio/wav");
  }

  async function handleFileUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await submitAudioBytes(new Uint8Array(buffer), file.name, file.type || "audio/wav");
    event.target.value = "";
  }

  function handleCopyTranscript() {
    const combined = entries.map((e) => e.text).join("\n");
    if (!combined) return;
    void navigator.clipboard.writeText(combined);
  }

  function handleDownloadTranscript() {
    const content = entries
      .map(
        (e) =>
          `[${e.timestamp}] (${e.language ?? "unknown"}, ${e.provider}) ${e.text}`
      )
      .join("\n");
    if (!content) return;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "certidesk-voice-transcript.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">
              Voice Studio — Speech Recognition Playground
            </CardTitle>
            <CardDescription>
              Real Web Audio microphone capture, live waveform, and Hindi/English/Hinglish
              STT testing. No dummy transcripts or fake waveforms.
            </CardDescription>
          </div>
          <Badge variant="outline">Mic: {permissionState}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Controls */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">Microphone Device</span>
            <select
              className="border-border bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-xs"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              disabled={recording}
            >
              <option value="">Default Microphone</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Mic ${d.deviceId.slice(0, 6)}`}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">STT Provider</span>
            <select
              className="border-border bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-xs"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              disabled={recording}
            >
              <option value="faster_whisper">Faster Whisper (Local INT8)</option>
              <option value="openai_whisper_api">OpenAI Whisper API (Opt-In Paid)</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-muted font-medium">Language Mode</span>
            <select
              className="border-border bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-xs"
              value={language}
              onChange={(e) =>
                setLanguage(e.target.value as "auto" | "en" | "hi" | "hinglish")
              }
              disabled={recording}
            >
              <option value="auto">Auto Detect</option>
              <option value="en">English (en)</option>
              <option value="hi">Hindi (hi)</option>
              <option value="hinglish">Hinglish (code-switched)</option>
            </select>
          </label>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {!recording ? (
            <Button
              size="sm"
              onClick={handleStartMic}
              disabled={!backendReachable || processing}
            >
              <Mic className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Start Microphone
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? (
                  <Play className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Pause className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                )}
                {paused ? "Resume" : "Pause"}
              </Button>
              <Button size="sm" onClick={handleStopAndTranscribe}>
                <MicOff className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Stop &amp; Transcribe ({durationSec}s)
              </Button>
            </>
          )}

          <label className="border-border hover:bg-surface inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Upload WAV/PCM
            <input
              type="file"
              accept=".wav,.pcm,.raw,audio/wav"
              className="hidden"
              onChange={handleFileUpload}
              disabled={!backendReachable || processing || recording}
            />
          </label>

          {processing ? (
            <span className="text-muted inline-flex items-center gap-1.5 text-xs">
              <Spinner className="h-3.5 w-3.5" />
              Transcribing...
            </span>
          ) : null}
        </div>

        {/* Live Waveform & Volume */}
        <div className="border-border bg-surface/40 space-y-2 rounded-lg border p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted">Live Waveform</span>
            <span className="text-foreground font-mono">
              Input Level: {volumeLevel}%
            </span>
          </div>
          <canvas
            ref={canvasRef}
            width={640}
            height={72}
            className="bg-background h-16 w-full rounded border"
          />
        </div>

        {errorMsg ? (
          <div className="border-danger/40 text-danger rounded-md border p-2.5 font-mono text-xs">
            {errorMsg}
          </div>
        ) : null}

        {/* Diagnostics */}
        {lastDiag ? (
          <div className="text-muted grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
            <div>
              Audio:{" "}
              <span className="text-foreground font-mono">
                {lastDiag.audioDurationSec ?? "—"}s
              </span>
            </div>
            <div>
              Latency:{" "}
              <span className="text-foreground font-mono">
                {lastDiag.processingMs ?? "—"}ms
              </span>
            </div>
            <div>
              RTF:{" "}
              <span className="text-foreground font-mono">
                {lastDiag.rtf ?? "—"}
              </span>
            </div>
            <div>
              Est. Cost:{" "}
              <span className="text-foreground font-mono">
                ${lastDiag.estimatedCostUsd.toFixed(6)}
              </span>
            </div>
          </div>
        ) : null}

        {/* Transcript history */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-foreground text-xs font-semibold">
              Transcription Output ({entries.length})
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopyTranscript}
                disabled={entries.length === 0}
              >
                <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                Copy
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownloadTranscript}
                disabled={entries.length === 0}
              >
                <Download className="mr-1 h-3 w-3" aria-hidden="true" />
                Download
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEntries([])}
                disabled={entries.length === 0}
              >
                <Trash2 className="mr-1 h-3 w-3" aria-hidden="true" />
                Clear
              </Button>
            </div>
          </div>

          {entries.length === 0 ? (
            <p className="text-muted text-xs">
              Record audio or upload a WAV file to inspect real STT output.
            </p>
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="border-border bg-surface/50 rounded-md border p-2.5 text-xs"
                >
                  <div className="text-muted mb-1 flex flex-wrap gap-2 font-mono text-[11px]">
                    <span>{entry.timestamp.slice(11, 19)}</span>
                    <span>lang={entry.language ?? "unknown"}</span>
                    <span>{entry.provider}</span>
                    {entry.model ? <span>model={entry.model}</span> : null}
                    {entry.rtf !== null ? <span>rtf={entry.rtf}</span> : null}
                  </div>
                  <p className="text-foreground">{entry.text || "(empty transcript)"}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
