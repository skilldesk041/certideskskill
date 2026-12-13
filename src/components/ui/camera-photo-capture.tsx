"use client";

import * as React from "react";
import NextImage from "next/image";
import { Camera, RotateCw, Upload, X, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CameraPhotoCapture({
  label = "Institute Photo (Max 99 KB)",
  value,
  onChange,
}: {
  label?: string;
  value: string;
  onChange: (dataUrl: string, sizeKb: number) => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = React.useState<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [sizeKb, setSizeKb] = React.useState<number | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [rotation, setRotation] = React.useState(0);

  React.useEffect(() => {
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [stream]);

  const compressImageToUnder99Kb = (
    source: HTMLImageElement | HTMLVideoElement,
    srcW: number,
    srcH: number,
    rotDeg: number
  ) => {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let maxDim = 960;
    let quality = 0.85;
    let dataUrl = "";
    let kb = 999;

    for (let attempt = 0; attempt < 8; attempt++) {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const w = Math.round(srcW * scale);
      const h = Math.round(srcH * scale);
      const isRightAngle = rotDeg % 180 !== 0;
      canvas.width = isRightAngle ? h : w;
      canvas.height = isRightAngle ? w : h;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((rotDeg * Math.PI) / 180);
      ctx.drawImage(source, -w / 2, -h / 2, w, h);
      ctx.restore();

      dataUrl = canvas.toDataURL("image/jpeg", quality);
      const base64Len = dataUrl.length - "data:image/jpeg;base64,".length;
      kb = Math.round((base64Len * 3) / 4 / 1024);

      if (kb <= 99) break;
      quality = Math.max(0.35, quality - 0.12);
      maxDim = Math.round(maxDim * 0.8);
    }

    if (kb > 99) {
      setError(`Compressed size (${kb} KB) still exceeds 99 KB. Try a simpler photo.`);
      return;
    }

    setError(null);
    setSizeKb(kb);
    onChange(dataUrl, kb);
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera not supported on this browser. Please use gallery upload.");
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      setStream(media);
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = media;
        }
      }, 50);
    } catch {
      setError("Camera permission denied or unavailable. Use gallery upload.");
    }
  };

  const stopCamera = () => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    setCameraOpen(false);
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    compressImageToUnder99Kb(
      video,
      video.videoWidth || 640,
      video.videoHeight || 480,
      rotation
    );
    stopCamera();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file (JPEG, PNG, WebP).");
      return;
    }
    const img = new Image();
    img.onload = () => {
      compressImageToUnder99Kb(img, img.width, img.height, rotation);
    };
    img.src = URL.createObjectURL(file);
  };

  return (
    <div className="space-y-2">
      <label className="text-foreground block text-sm font-medium">{label}</label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={startCamera}>
          <Camera className="mr-1.5 h-4 w-4" />
          Capture Photo
        </Button>
        <label className="border-border bg-background text-foreground hover:bg-surface inline-flex cursor-pointer items-center rounded-lg border px-3 py-1.5 text-xs font-medium">
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          Upload from Gallery
          <input
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            className="hidden"
          />
        </label>
        {value ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw className="mr-1 h-3.5 w-3.5" />
              Rotate
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                onChange("", 0);
                setSizeKb(null);
              }}
            >
              <X className="mr-1 h-3.5 w-3.5" />
              Retake
            </Button>
          </>
        ) : null}
      </div>

      {cameraOpen ? (
        <div className="border-border bg-surface space-y-2 rounded-xl border p-3">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="max-h-56 w-full rounded-lg bg-black object-cover"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={stopCamera}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={captureFromCamera}>
              Take Photo
            </Button>
          </div>
        </div>
      ) : null}

      {value ? (
        <div className="border-border bg-surface flex items-center gap-3 rounded-xl border p-2.5">
          <NextImage
            src={value}
            alt="Institute preview"
            width={56}
            height={56}
            unoptimized
            style={{ transform: `rotate(${rotation}deg)` }}
            className="h-14 w-14 rounded-lg object-cover"
          />
          <div className="text-xs">
            <p className="flex items-center gap-1 font-semibold text-emerald-600">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Institute Photo: {sizeKb ?? "< 99"} KB • Ready to Upload
            </p>
            <p className="text-muted">Auto-compressed below 100 KB</p>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="text-danger flex items-center gap-1 text-xs">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
