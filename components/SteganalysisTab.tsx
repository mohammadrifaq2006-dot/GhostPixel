"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Cpu,
  Layers,
  Microscope,
  ScanEye,
  Sparkles,
  Upload,
} from "lucide-react";
import { encryptPayload } from "@/lib/crypto";
import {
  encodeStegoImageData,
  generateBitPlaneAnalysis,
  imageDataToPngDataUrl,
  loadImageFileToImageData,
  renderCleanCarrierCanvas,
} from "@/lib/stego-engine";
import type { SharedStegoArtifact } from "./EncodeTab";

interface SteganalysisTabProps {
  activeArtifact: SharedStegoArtifact | null;
  incomingImage: { imageData: ImageData; label: string; nonce: number } | null;
}

export default function SteganalysisTab({
  activeArtifact,
  incomingImage,
}: SteganalysisTabProps) {
  const [targetImageData, setTargetImageData] = useState<ImageData | null>(
    null
  );
  const [targetUrl, setTargetUrl] = useState<string | null>(null);
  const [targetLabel, setTargetLabel] = useState<string>("");
  const [isDemoComparison, setIsDemoComparison] = useState(false);

  const [bitPlane, setBitPlane] = useState<0 | 1>(0);
  const [channelFilter, setChannelFilter] = useState<"rgb" | "r" | "g" | "b">(
    "rgb"
  );
  const [palette, setPalette] = useState<"phosphor" | "true-rgb">("phosphor");
  const [isDragging, setIsDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadImage = useCallback(
    (imgData: ImageData, label: string, clearComparison = true) => {
      setTargetImageData(imgData);
      setTargetUrl(imageDataToPngDataUrl(imgData));
      setTargetLabel(label);
      if (clearComparison) {
        setIsDemoComparison(false);
      }
    },
    []
  );

  const runDemoSideBySide = useCallback(async () => {
    setBusy(true);
    try {
      const canvas = document.createElement("canvas");
      renderCleanCarrierCanvas(canvas, "cyber-horizon");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      const clean = ctx.getImageData(0, 0, canvas.width, canvas.height);

      // Inject a ~14 KB encrypted payload (~5-6% of pixels at top) so the top encrypted noise band is unmistakably visible
      const demoManifest = JSON.stringify(
        {
          operation: "GHOSTPIXEL_XRAY_DEMO",
          cipher: "AES-256-GCM",
          kdf: "PBKDF2-SHA256-250000",
          telemetryBlob: "0x9F2A_COVERT_CHANNEL_STREAM_".repeat(380),
        },
        null,
        2
      );
      const bundle = await encryptPayload(demoManifest, "xray-forensic-key");
      const encoded = await encodeStegoImageData(clean, bundle.packed, {
        bitDepth: 1,
        encrypted: true,
      });

      setIsDemoComparison(true);
      loadImage(
        encoded.stegoImageData,
        "Demo Stego PNG (14 KB Encrypted Payload in Top Rows)",
        false
      );
    } finally {
      setBusy(false);
    }
  }, [loadImage]);

  useEffect(() => {
    let cancelled = false;
    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      if (incomingImage) {
        loadImage(incomingImage.imageData, incomingImage.label, true);
      } else if (!targetImageData) {
        void runDemoSideBySide();
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [incomingImage, loadImage, runDemoSideBySide, targetImageData]);

  const comparisonCleanXrayUrl = useMemo(() => {
    if (!isDemoComparison || typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    renderCleanCarrierCanvas(canvas, "cyber-horizon");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    const clean = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const updated = generateBitPlaneAnalysis(clean, {
      bitPlane,
      channelFilter,
      palette,
    });
    return imageDataToPngDataUrl(updated.xrayImageData);
  }, [isDemoComparison, bitPlane, channelFilter, palette]);

  const analysis = useMemo(() => {
    if (!targetImageData) return null;
    return generateBitPlaneAnalysis(targetImageData, {
      bitPlane,
      channelFilter,
      palette,
    });
  }, [targetImageData, bitPlane, channelFilter, palette]);

  const xrayUrl = useMemo(() => {
    if (!analysis) return null;
    return imageDataToPngDataUrl(analysis.xrayImageData);
  }, [analysis]);

  async function handleFileSelect(file: File) {
    if (!file.type.startsWith("image/")) return;
    const { imageData } = await loadImageFileToImageData(file);
    loadImage(imageData, file.name, true);
  }

  const anomalyDetected =
    analysis !== null && analysis.entropyAnomalyDelta > 1.25;

  return (
    <div className="space-y-6">
      {/* Control Bar */}
      <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Microscope className="h-4 w-4 text-[#00ff66]" />
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#00ff66]">
                Bit-Plane X-Ray & Entropy Steganalysis
              </h2>
            </div>
            <p className="mt-1 font-mono text-xs text-slate-400">
              Amplifies LSB bits (0 → black, 1 → 255 neon) to expose hidden
              high-entropy cryptographic bands invisible to human vision.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runDemoSideBySide()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#00ff66]/50 bg-[#00ff66]/15 px-3 py-2 font-mono text-xs font-semibold text-[#00ff66] transition hover:bg-[#00ff66]/25"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Run Clean vs. Stego Demo
            </button>

            {activeArtifact && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    loadImage(
                      activeArtifact.carrierImageData,
                      "Active Clean Carrier (Tab 1)",
                      true
                    )
                  }
                  className="rounded-lg border border-slate-700 bg-[#030608] px-3 py-2 font-mono text-xs text-slate-200 hover:border-cyan-400"
                >
                  Load Clean Carrier
                </button>
                <button
                  type="button"
                  onClick={() =>
                    loadImage(
                      activeArtifact.stegoImageData,
                      "Active Stego PNG (Tab 1)",
                      true
                    )
                  }
                  className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 font-mono text-xs text-cyan-200 hover:bg-cyan-500/25"
                >
                  Load Active Stego
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/50 bg-purple-500/15 px-3 py-2 font-mono text-xs text-purple-200 hover:bg-purple-500/25"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Image
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileSelect(file);
              }}
            />
          </div>
        </div>

        {/* Bit-Plane / Channel / Palette Toggles */}
        <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-slate-800/80 pt-4 font-mono text-xs">
          <div className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 text-cyan-300" />
            <span className="text-slate-400">PLANE:</span>
            <div className="inline-flex rounded border border-slate-800 bg-[#030608] p-0.5">
              <button
                type="button"
                onClick={() => setBitPlane(0)}
                className={`rounded px-2.5 py-1 ${
                  bitPlane === 0
                    ? "bg-[#00ff66]/20 text-[#00ff66]"
                    : "text-slate-400"
                }`}
              >
                Bit 0 (LSB)
              </button>
              <button
                type="button"
                onClick={() => setBitPlane(1)}
                className={`rounded px-2.5 py-1 ${
                  bitPlane === 1
                    ? "bg-[#00e5ff]/20 text-[#00e5ff]"
                    : "text-slate-400"
                }`}
              >
                Bit 1 (2-Bit LSB)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400">CHANNEL:</span>
            <div className="inline-flex rounded border border-slate-800 bg-[#030608] p-0.5">
              {(["rgb", "r", "g", "b"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannelFilter(ch)}
                  className={`rounded px-2.5 py-1 uppercase ${
                    channelFilter === ch
                      ? "bg-cyan-500/20 text-cyan-200"
                      : "text-slate-400"
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400">AMPLIFIER:</span>
            <div className="inline-flex rounded border border-slate-800 bg-[#030608] p-0.5">
              <button
                type="button"
                onClick={() => setPalette("phosphor")}
                className={`rounded px-2.5 py-1 ${
                  palette === "phosphor"
                    ? "bg-[#00ff66]/20 text-[#00ff66]"
                    : "text-slate-400"
                }`}
              >
                Cyber Phosphor
              </button>
              <button
                type="button"
                onClick={() => setPalette("true-rgb")}
                className={`rounded px-2.5 py-1 ${
                  palette === "true-rgb"
                    ? "bg-purple-500/25 text-purple-200"
                    : "text-slate-400"
                }`}
              >
                Raw 0/255 RGB
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Visual X-Ray Stage */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFileSelect(file);
        }}
        className={`grid grid-cols-1 gap-5 lg:grid-cols-2 rounded-xl transition ${
          isDragging ? "ring-2 ring-[#00ff66]" : ""
        }`}
      >
        {/* Left: Standard Visual OR Clean Reference X-Ray */}
        <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-4 space-y-3">
          <div className="flex items-center justify-between font-mono text-xs">
            <span className="flex items-center gap-2 text-slate-200">
              <ScanEye className="h-4 w-4 text-cyan-400" />
              {comparisonCleanXrayUrl
                ? "CLEAN CARRIER BIT-PLANE X-RAY (BASELINE)"
                : "CARRIER VISUAL LAYER (HUMAN EYE)"}
            </span>
            <span className="text-[11px] text-slate-400">
              {targetImageData
                ? `${targetImageData.width} × ${targetImageData.height}`
                : ""}
            </span>
          </div>
          {(comparisonCleanXrayUrl || targetUrl) && (
            <div className="overflow-hidden rounded-lg border border-slate-800 bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={comparisonCleanXrayUrl ?? targetUrl ?? ""}
                alt="Baseline visual"
                className="w-full object-contain"
              />
            </div>
          )}
          <p className="font-mono text-[11px] text-slate-400">
            {comparisonCleanXrayUrl
              ? "Clean procedural carrier exhibits structured, predictable LSB contours in the upper gradient sky."
              : `Inspecting: ${targetLabel}`}
          </p>
        </div>

        {/* Right: Amplified LSB X-Ray */}
        <div className="rounded-xl border border-[#00ff66]/45 bg-[#050d0b]/95 p-4 space-y-3 shadow-[0_0_30px_rgba(0,255,102,0.08)]">
          <div className="flex items-center justify-between font-mono text-xs">
            <span className="flex items-center gap-2 text-[#00ff66]">
              <Cpu className="h-4 w-4" />
              AMPLIFIED BIT-{bitPlane} X-RAY ({channelFilter.toUpperCase()})
            </span>
            {anomalyDetected ? (
              <span className="rounded border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-300">
                TOP-BAND NOISE ANOMALY
              </span>
            ) : (
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-300">
                UNIFORM PARITY
              </span>
            )}
          </div>
          {xrayUrl && (
            <div className="overflow-hidden rounded-lg border border-slate-800 bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={xrayUrl}
                alt="Amplified Bit-Plane X-Ray"
                className="w-full object-contain"
              />
            </div>
          )}
          <p className="font-mono text-[11px] text-slate-300">
            {comparisonCleanXrayUrl
              ? "Notice the dense static noise band across the top rows — AES-256-GCM ciphertext exhibits near-maximum Shannon entropy (~8.0 bits/byte)."
              : `Target: ${targetLabel} — LSB bit ${bitPlane} amplified to 255.`}
          </p>
        </div>
      </div>

      {/* Channel Histogram & Shannon Entropy Readout */}
      {analysis && (
        <section className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#00e5ff]" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                Channel Bit Parity Histogram & Shannon Entropy Readout
              </h3>
            </div>
            <div className="flex items-center gap-3 font-mono text-xs">
              <span className="text-slate-400">
                AVG BIT ENTROPY:{" "}
                <strong className="text-[#00ff66]">
                  {analysis.overallBitEntropy.toFixed(4)}
                </strong>{" "}
                / 1.0000
              </span>
              <span className="text-slate-400">
                AVG LSB BYTE ENTROPY:{" "}
                <strong className="text-cyan-300">
                  {analysis.overallByteEntropy.toFixed(2)}
                </strong>{" "}
                / 8.00
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {analysis.channels.map((ch) => {
              const colorMap = {
                R: {
                  title: "text-rose-400",
                  bar0: "bg-rose-950",
                  bar1: "bg-rose-500",
                  border: "border-rose-500/30",
                },
                G: {
                  title: "text-[#00ff66]",
                  bar0: "bg-emerald-950",
                  bar1: "bg-[#00ff66]",
                  border: "border-[#00ff66]/30",
                },
                B: {
                  title: "text-[#00e5ff]",
                  bar0: "bg-cyan-950",
                  bar1: "bg-[#00e5ff]",
                  border: "border-[#00e5ff]/30",
                },
              }[ch.channel];

              return (
                <div
                  key={ch.channel}
                  className={`rounded-lg border ${colorMap.border} bg-[#030608] p-4 font-mono space-y-3`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-bold ${colorMap.title}`}>
                      {ch.channel} CHANNEL (BIT-{bitPlane})
                    </span>
                    <span className="text-[11px] text-slate-400">
                      H = {ch.bitEntropy.toFixed(4)}
                    </span>
                  </div>

                  {/* 0s vs 1s Parity Bar */}
                  <div>
                    <div className="mb-1 flex justify-between text-[11px]">
                      <span className="text-slate-400">
                        0s: {ch.zerosPct.toFixed(2)}%
                      </span>
                      <span className="text-slate-200">
                        1s: {ch.onesPct.toFixed(2)}%
                      </span>
                    </div>
                    <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-900">
                      <div
                        className="bg-slate-700"
                        style={{ width: `${ch.zerosPct}%` }}
                      />
                      <div
                        className={colorMap.bar1}
                        style={{ width: `${ch.onesPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>8-bit LSB Entropy</span>
                    <span className="text-slate-200">
                      {ch.byteEntropy.toFixed(3)} / 8.000
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Regional Entropy Anomaly Telemetry */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 font-mono text-xs">
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="text-[10px] text-slate-400">
                TOP 12% ROWS ENTROPY
              </div>
              <div className="mt-1 text-base font-bold text-[#00ff66]">
                {analysis.topRegionEntropy.toFixed(3)} bits/byte
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="text-[10px] text-slate-400">
                BOTTOM 12% ROWS ENTROPY
              </div>
              <div className="mt-1 text-base font-bold text-cyan-300">
                {analysis.bottomRegionEntropy.toFixed(3)} bits/byte
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>REGIONAL Δ ENTROPY</span>
                <Activity className="h-3.5 w-3.5 text-purple-400" />
              </div>
              <div
                className={`mt-1 text-base font-bold ${
                  anomalyDetected ? "text-amber-300" : "text-slate-200"
                }`}
              >
                {analysis.entropyAnomalyDelta.toFixed(3)} bits/byte
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
