"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Binary,
  Check,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  ImagePlus,
  Layers,
  Lock,
  ScanEye,
  ShieldCheck,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  encryptPayload,
  generateEphemeralKey,
  IV_BYTES,
  SALT_BYTES,
} from "@/lib/crypto";
import {
  BitDepth,
  calculateCapacity,
  canvasToLosslessPngBlob,
  CarrierTheme,
  encodeStegoImageData,
  EncodeMetrics,
  imageDataToCanvas,
  imageDataToPngDataUrl,
  loadImageFileToImageData,
  renderCleanCarrierCanvas,
} from "@/lib/stego-engine";

export interface SharedStegoArtifact {
  carrierImageData: ImageData;
  carrierUrl: string;
  stegoImageData: ImageData;
  stegoUrl: string;
  stegoBlob: Blob;
  bitDepth: BitDepth;
  encrypted: boolean;
  metrics: EncodeMetrics;
}

interface EncodeTabProps {
  onStegoGenerated: (artifact: SharedStegoArtifact) => void;
  onSendToDecode: (blob: Blob, url: string) => void;
  onSendToXray: (imageData: ImageData, label: string) => void;
}

export default function EncodeTab({
  onStegoGenerated,
  onSendToDecode,
  onSendToXray,
}: EncodeTabProps) {
  const [carrierImageData, setCarrierImageData] = useState<ImageData | null>(
    null
  );
  const [carrierPreviewUrl, setCarrierPreviewUrl] = useState<string | null>(
    null
  );
  const [carrierName, setCarrierName] = useState<string>("carrier.png");
  const [carrierTheme, setCarrierTheme] =
    useState<CarrierTheme>("cyber-horizon");
  const [isDragging, setIsDragging] = useState(false);

  const [secretText, setSecretText] = useState<string>(
    "AGENT BRIEFING // DROP-74\nAPI_KEY=ghpx_live_98f2a4c7d1e04b3391a8\nRENDEZVOUS: 35.6895° N, 139.6917° E @ 02:30 UTC\nDISPOSE CARRIER AFTER EXTRACTION."
  );
  const [passphrase, setPassphrase] = useState<string>("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [bitDepth, setBitDepth] = useState<BitDepth>(1);

  const [stegoResult, setStegoResult] = useState<SharedStegoArtifact | null>(
    null
  );
  const [compareMode, setCompareMode] = useState<"side-by-side" | "slider">(
    "side-by-side"
  );
  const [sliderPos, setSliderPos] = useState<number>(50);

  const [vaultUrl, setVaultUrl] = useState<string | null>(null);
  const [vaultHasUserPass, setVaultHasUserPass] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [copiedVault, setCopiedVault] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const generateCarrier = useCallback((theme: CarrierTheme) => {
    setError(null);
    setStegoResult(null);
    const canvas = document.createElement("canvas");
    renderCleanCarrierCanvas(canvas, theme);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/png");
    setCarrierImageData(imgData);
    setCarrierPreviewUrl(url);
    setCarrierName(`ghostpixel-${theme}-960x540.png`);
  }, []);

  // Auto-generate a clean carrier on initial mount so workspace is immediately interactive
  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      generateCarrier("cyber-horizon");
    });
    return () => cancelAnimationFrame(rafId);
  }, [generateCarrier]);

  async function handleFileSelect(file: File) {
    setError(null);
    setStegoResult(null);
    if (!file.type.startsWith("image/")) {
      setError("Please provide a valid PNG, JPG, or WebP image file.");
      return;
    }
    try {
      const { imageData, dataUrl } = await loadImageFileToImageData(file);
      setCarrierImageData(imageData);
      setCarrierPreviewUrl(dataUrl);
      setCarrierName(file.name);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Unable to load carrier image."
      );
    }
  }

  const capacity = useMemo(() => {
    if (!carrierImageData) return null;
    return calculateCapacity(
      carrierImageData.width,
      carrierImageData.height,
      bitDepth
    );
  }, [carrierImageData, bitDepth]);

  const estimatedPayloadBytes = useMemo(() => {
    const rawBytes = new TextEncoder().encode(secretText).length;
    if (!passphrase) return rawBytes;
    // 1B version + 16B salt + 12B IV + 16B GCM auth tag + ciphertext (== rawBytes)
    return 1 + SALT_BYTES + IV_BYTES + 16 + rawBytes;
  }, [secretText, passphrase]);

  const utilizationPct = useMemo(() => {
    if (!capacity || capacity.usableBytes <= 0) return 100;
    return Math.min(100, (estimatedPayloadBytes / capacity.usableBytes) * 100);
  }, [capacity, estimatedPayloadBytes]);

  const exceedsCapacity =
    capacity !== null && estimatedPayloadBytes > capacity.usableBytes;

  async function handleInject() {
    setError(null);
    if (!carrierImageData) {
      setError("Load or generate a carrier image first.");
      return;
    }
    if (!secretText.length) {
      setError("Enter a secret payload to inject.");
      return;
    }
    if (exceedsCapacity) {
      setError(
        `Payload (${estimatedPayloadBytes} B) exceeds ${bitDepth}-bit capacity (${capacity?.usableBytes} B). Switch to 2-Bit LSB or use a larger carrier.`
      );
      return;
    }

    setBusy(true);
    try {
      const encrypted = passphrase.length > 0;
      let payloadBytes: Uint8Array;
      if (encrypted) {
        const bundle = await encryptPayload(secretText, passphrase);
        payloadBytes = bundle.packed;
      } else {
        payloadBytes = new TextEncoder().encode(secretText);
      }

      const encoded = await encodeStegoImageData(
        carrierImageData,
        payloadBytes,
        {
          bitDepth,
          encrypted,
        }
      );

      // Strictly lossless PNG export via canvas.toBlob(..., "image/png")
      const stegoCanvas = imageDataToCanvas(encoded.stegoImageData);
      const stegoBlob = await canvasToLosslessPngBlob(stegoCanvas);
      const stegoUrl = imageDataToPngDataUrl(encoded.stegoImageData);
      const normalizedUrl = imageDataToPngDataUrl(
        encoded.normalizedSourceImageData
      );

      const artifact: SharedStegoArtifact = {
        carrierImageData: encoded.normalizedSourceImageData,
        carrierUrl: normalizedUrl,
        stegoImageData: encoded.stegoImageData,
        stegoUrl,
        stegoBlob,
        bitDepth,
        encrypted,
        metrics: encoded.metrics,
      };

      setStegoResult(artifact);
      onStegoGenerated(artifact);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Stego pixel injection failed."
      );
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadStego() {
    if (!stegoResult) return;
    const url = URL.createObjectURL(stegoResult.stegoBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ghostpixel-stego-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCreateVaultLink() {
    setError(null);
    setVaultUrl(null);
    if (!secretText.trim()) {
      setError("Enter a secret payload before creating a 1-view vault link.");
      return;
    }

    setVaultBusy(true);
    try {
      const hasUserPass = passphrase.length > 0;
      const keyForVault = hasUserPass ? passphrase : generateEphemeralKey(24);
      const bundle = await encryptPayload(secretText, keyForVault);

      const res = await fetch("/api/vault/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ciphertext: bundle.base64Url,
          hasUserPassphrase: hasUserPass,
        }),
      });

      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error || "Failed to create dead-drop vault.");
      }

      const origin = window.location.origin;
      const link = hasUserPass
        ? `${origin}/vault/${data.id}`
        : `${origin}/vault/${data.id}#key=${encodeURIComponent(keyForVault)}`;

      setVaultHasUserPass(hasUserPass);
      setVaultUrl(link);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not create dead-drop vault link."
      );
    } finally {
      setVaultBusy(false);
    }
  }

  async function handleCopyVaultUrl() {
    if (!vaultUrl) return;
    await navigator.clipboard.writeText(vaultUrl);
    setCopiedVault(true);
    setTimeout(() => setCopiedVault(false), 1800);
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Carrier Image + Capacity Telemetry */}
        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5 shadow-[0_0_30px_rgba(0,229,255,0.04)]">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ImagePlus className="h-4 w-4 text-[#00e5ff]" />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  1. Carrier Media Source
                </h2>
              </div>
              {carrierImageData && (
                <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                  {carrierImageData.width} × {carrierImageData.height} px
                </span>
              )}
            </div>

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
              onClick={() => fileInputRef.current?.click()}
              className={`group cursor-pointer rounded-lg border border-dashed p-4 text-center transition ${
                isDragging
                  ? "border-[#00ff66] bg-[#00ff66]/10"
                  : "border-slate-700 bg-[#030608] hover:border-cyan-400/70 hover:bg-[#071019]"
              }`}
            >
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
              {carrierPreviewUrl ? (
                <div className="space-y-2.5">
                  <div className="relative overflow-hidden rounded-md border border-slate-800 bg-black">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={carrierPreviewUrl}
                      alt="Carrier preview"
                      className="h-44 w-full object-cover"
                    />
                    <div className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 font-mono text-[10px] text-slate-300 backdrop-blur">
                      {carrierName}
                    </div>
                  </div>
                  <p className="flex items-center justify-center gap-1.5 font-mono text-[11px] text-slate-400 group-hover:text-cyan-300">
                    <Upload className="h-3.5 w-3.5" />
                    Drop PNG/JPG/WebP or click to replace carrier
                  </p>
                </div>
              ) : (
                <div className="py-8">
                  <Upload className="mx-auto mb-2 h-7 w-7 text-slate-500 group-hover:text-cyan-400" />
                  <p className="font-mono text-xs text-slate-300">
                    Drag & drop carrier image here
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    PNG, JPG, or WebP — exported losslessly as PNG
                  </p>
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => generateCarrier(carrierTheme)}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-[#00ff66]/45 bg-[#00ff66]/10 px-3 py-2 font-mono text-xs font-medium text-[#00ff66] transition hover:bg-[#00ff66]/20"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Generate Clean Carrier Image
              </button>
              <select
                value={carrierTheme}
                onChange={(e) => {
                  const next = e.target.value as CarrierTheme;
                  setCarrierTheme(next);
                  generateCarrier(next);
                }}
                aria-label="Procedural carrier theme"
                className="rounded-lg border border-slate-700 bg-[#030608] px-2.5 py-2 font-mono text-xs text-slate-300 focus:border-cyan-400 focus:outline-none"
              >
                <option value="cyber-horizon">Cyber Horizon</option>
                <option value="quantum-grid">Quantum Grid</option>
                <option value="obsidian-peaks">Obsidian Peaks</option>
              </select>
            </div>
          </div>

          {/* Live Capacity Meter */}
          <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#00ff66]" />
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#00ff66]">
                  Live Capacity Telemetry
                </h2>
              </div>
              <span
                className={`font-mono text-xs font-semibold ${
                  exceedsCapacity
                    ? "text-rose-400"
                    : utilizationPct > 80
                    ? "text-amber-300"
                    : "text-[#00ff66]"
                }`}
              >
                {utilizationPct.toFixed(2)}% USED
              </span>
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 border border-slate-800">
              <div
                className={`h-full transition-all duration-300 ${
                  exceedsCapacity
                    ? "bg-rose-500"
                    : utilizationPct > 80
                    ? "bg-amber-400"
                    : "bg-gradient-to-r from-[#00ff66] to-[#00e5ff]"
                }`}
                style={{ width: `${Math.max(2, Math.min(100, utilizationPct))}%` }}
              />
            </div>

            {capacity && (
              <div className="mt-4 grid grid-cols-2 gap-2.5 font-mono text-[11px]">
                <div className="rounded-lg border border-slate-800/90 bg-[#030608] p-2.5">
                  <div className="text-slate-500">USABLE CAPACITY</div>
                  <div className="mt-0.5 text-sm text-slate-100">
                    {capacity.usableBytes.toLocaleString()} B
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800/90 bg-[#030608] p-2.5">
                  <div className="text-slate-500">PAYLOAD SIZE</div>
                  <div
                    className={`mt-0.5 text-sm ${
                      exceedsCapacity ? "text-rose-400" : "text-cyan-300"
                    }`}
                  >
                    {estimatedPayloadBytes.toLocaleString()} B
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800/90 bg-[#030608] p-2.5">
                  <div className="text-slate-500">RGB CHANNELS</div>
                  <div className="mt-0.5 text-slate-300">
                    {capacity.totalChannels.toLocaleString()} ch
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800/90 bg-[#030608] p-2.5">
                  <div className="text-slate-500">MAGIC + CHECKSUM</div>
                  <div className="mt-0.5 text-purple-300">
                    {capacity.headerBytes} B (GHSTPX01)
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Secret Payload, Crypto & Bit-Depth */}
        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5 space-y-5">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                  <Binary className="h-4 w-4 text-[#00e5ff]" />
                  2. Covert Payload (Secret Message / Keys / Instructions)
                </label>
                <span className="font-mono text-[11px] text-slate-400">
                  {new TextEncoder().encode(secretText).length} UTF-8 bytes
                </span>
              </div>
              <textarea
                rows={6}
                value={secretText}
                onChange={(e) => setSecretText(e.target.value)}
                placeholder="Enter confidential message, API keys, coordinates, or covert instructions..."
                className="w-full rounded-lg border border-slate-700 bg-[#030608] p-3.5 font-mono text-xs leading-relaxed text-[#00ff66] placeholder:text-slate-600 focus:border-[#00e5ff] focus:outline-none"
              />
            </div>

            {/* Passphrase & Encryption */}
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-purple-300">
                  <Lock className="h-4 w-4 text-[#b829ff]" />
                  3. AES-256-GCM Passphrase (Optional for Stego)
                </label>
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] ${
                    passphrase
                      ? "border-[#00ff66]/40 bg-[#00ff66]/10 text-[#00ff66]"
                      : "border-amber-400/30 bg-amber-500/10 text-amber-300"
                  }`}
                >
                  {passphrase
                    ? "AES-256-GCM + PBKDF2 ARMED"
                    : "RAW UTF-8 + SHA-256 TAG"}
                </span>
              </div>
              <div className="relative">
                <input
                  type={showPassphrase ? "text" : "password"}
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="Leave blank for unencrypted LSB, or enter passphrase for AES-256-GCM..."
                  className="w-full rounded-lg border border-slate-700 bg-[#030608] py-2.5 pl-3.5 pr-10 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#b829ff] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassphrase((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                  aria-label="Toggle passphrase visibility"
                >
                  {showPassphrase ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Bit-Depth Selector */}
            <div>
              <div className="mb-2 flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                <Layers className="h-4 w-4 text-[#00e5ff]" />
                4. LSB Bit-Depth Mode
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setBitDepth(1)}
                  className={`rounded-lg border p-3.5 text-left transition ${
                    bitDepth === 1
                      ? "border-[#00ff66] bg-[#00ff66]/10 shadow-[0_0_20px_rgba(0,255,102,0.12)]"
                      : "border-slate-800 bg-[#030608] hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-white">
                      1-Bit LSB
                    </span>
                    <span className="rounded bg-[#00ff66]/20 px-1.5 py-0.5 font-mono text-[10px] text-[#00ff66]">
                      MAX STEALTH
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                    0.39% max channel delta (±1/255). Visually indistinguishable
                    from untouched media.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setBitDepth(2)}
                  className={`rounded-lg border p-3.5 text-left transition ${
                    bitDepth === 2
                      ? "border-[#00e5ff] bg-[#00e5ff]/10 shadow-[0_0_20px_rgba(0,229,255,0.12)]"
                      : "border-slate-800 bg-[#030608] hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-white">
                      2-Bit LSB
                    </span>
                    <span className="rounded bg-[#00e5ff]/20 px-1.5 py-0.5 font-mono text-[10px] text-[#00e5ff]">
                      HIGH CAPACITY (2×)
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                    Doubles storage capacity (±3/255 max delta) for large keys,
                    JSON blobs, or manifests.
                  </p>
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-300">
                {error}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-col gap-3 pt-1 sm:flex-row">
              <button
                type="button"
                disabled={busy || exceedsCapacity}
                onClick={handleInject}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-[#00ff66]/60 bg-[#00ff66]/20 px-4 py-3 font-mono text-xs font-bold uppercase tracking-wider text-[#00ff66] transition hover:bg-[#00ff66]/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                {busy ? "Injecting Bits..." : "Inject Payload & Build Stego PNG"}
              </button>

              <button
                type="button"
                disabled={vaultBusy}
                onClick={handleCreateVaultLink}
                className="flex items-center justify-center gap-2 rounded-lg border border-purple-500/50 bg-purple-500/15 px-4 py-3 font-mono text-xs font-semibold text-purple-200 transition hover:bg-purple-500/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Flame className="h-4 w-4 text-[#b829ff]" />
                {vaultBusy
                  ? "Arming Dead-Drop..."
                  : "Create 1-View Self-Destruct Link"}
              </button>
            </div>

            {vaultUrl && (
              <div className="rounded-lg border border-purple-500/50 bg-[#0b0614] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-purple-300">
                    1-VIEW BURN-AFTER-READING DEAD-DROP ARMED
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {vaultHasUserPass
                      ? "Key: Sender Passphrase (not in URL)"
                      : "Key: Ephemeral #key Fragment (never sent to server)"}
                  </span>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    readOnly
                    value={vaultUrl}
                    className="flex-1 rounded border border-slate-700 bg-[#030608] px-3 py-2 font-mono text-xs text-cyan-300"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleCopyVaultUrl}
                      className="inline-flex items-center gap-1.5 rounded border border-purple-400/50 bg-purple-500/20 px-3 py-2 font-mono text-xs text-purple-100 hover:bg-purple-500/30"
                    >
                      {copiedVault ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copy
                        </>
                      )}
                    </button>
                    <a
                      href={vaultUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 font-mono text-xs text-cyan-200 hover:bg-cyan-500/25"
                    >
                      Open <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Output & Before vs After Diff */}
      {stegoResult && (
        <section className="rounded-xl border border-[#00ff66]/40 bg-[#050c0b]/95 p-6 shadow-[0_0_40px_rgba(0,255,102,0.08)] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-widest text-[#00ff66]">
                LOSSLESS STEGO PNG GENERATED // ZERO COMPRESSION LOSS
              </p>
              <h3 className="mt-1 text-lg font-bold text-white">
                Before vs. After Visual Verification & Distortion Telemetry
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadStego}
                className="inline-flex items-center gap-2 rounded-lg border border-[#00ff66]/60 bg-[#00ff66]/20 px-4 py-2 font-mono text-xs font-semibold text-[#00ff66] transition hover:bg-[#00ff66]/30"
              >
                <Download className="h-4 w-4" />
                Download Lossless .PNG
              </button>
              <button
                type="button"
                onClick={() =>
                  onSendToXray(
                    stegoResult.stegoImageData,
                    "Encoded Stego PNG (Active)"
                  )
                }
                className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/50 bg-cyan-500/15 px-3.5 py-2 font-mono text-xs text-cyan-200 transition hover:bg-cyan-500/25"
              >
                <ScanEye className="h-4 w-4" />
                Inspect in Bit-Plane X-Ray
              </button>
              <button
                type="button"
                onClick={() =>
                  onSendToDecode(stegoResult.stegoBlob, stegoResult.stegoUrl)
                }
                className="inline-flex items-center gap-2 rounded-lg border border-purple-400/50 bg-purple-500/15 px-3.5 py-2 font-mono text-xs text-purple-200 transition hover:bg-purple-500/25"
              >
                Test in Decoder <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Key Quality Metrics */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 font-mono">
            <div className="rounded-lg border border-[#00ff66]/35 bg-[#030608] p-3">
              <div className="text-[11px] text-slate-400">PSNR QUALITY</div>
              <div className="mt-1 text-lg font-bold text-[#00ff66]">
                {stegoResult.metrics.psnrDb.toFixed(2)} dB
              </div>
              <div className="text-[10px] text-slate-500">
                {stegoResult.metrics.psnrDb >= 48
                  ? "Zero visible distortion"
                  : "High fidelity"}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="text-[11px] text-slate-400">MSE</div>
              <div className="mt-1 text-lg font-bold text-cyan-300">
                {stegoResult.metrics.mse.toFixed(5)}
              </div>
              <div className="text-[10px] text-slate-500">Mean squared err</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="text-[11px] text-slate-400">MAX DELTA</div>
              <div className="mt-1 text-lg font-bold text-slate-100">
                ±{stegoResult.metrics.maxChannelDelta} / 255
              </div>
              <div className="text-[10px] text-slate-500">
                {stegoResult.bitDepth}-bit RGB LSB
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="text-[11px] text-slate-400">BITS INJECTED</div>
              <div className="mt-1 text-lg font-bold text-purple-300">
                {stegoResult.metrics.bitsInjected.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500">
                {stegoResult.metrics.totalPayloadBytes} B frame
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
              <div className="text-[11px] text-slate-400">CRC-32 TAG</div>
              <div className="mt-1 text-sm font-bold text-amber-300">
                0x{stegoResult.metrics.crcHex}
              </div>
              <div className="text-[10px] text-slate-500">
                + 56-bit SHA-256
              </div>
            </div>
          </div>

          {/* Comparison Controls */}
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono text-xs text-slate-400">
              VISUAL DIFF MODE
            </span>
            <div className="inline-flex rounded-lg border border-slate-800 bg-[#030608] p-1 font-mono text-xs">
              <button
                type="button"
                onClick={() => setCompareMode("side-by-side")}
                className={`rounded px-3 py-1 transition ${
                  compareMode === "side-by-side"
                    ? "bg-cyan-500/20 text-cyan-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Side-by-Side
              </button>
              <button
                type="button"
                onClick={() => setCompareMode("slider")}
                className={`rounded px-3 py-1 transition ${
                  compareMode === "slider"
                    ? "bg-cyan-500/20 text-cyan-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Split Wipe Slider
              </button>
            </div>
          </div>

          {compareMode === "side-by-side" ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
                <div className="mb-2 flex items-center justify-between font-mono text-xs">
                  <span className="text-slate-300">ORIGINAL CARRIER</span>
                  <span className="text-slate-500">CLEAN</span>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={stegoResult.carrierUrl}
                  alt="Original Carrier"
                  className="w-full rounded border border-slate-800 object-contain"
                />
              </div>
              <div className="rounded-lg border border-[#00ff66]/35 bg-[#030608] p-3">
                <div className="mb-2 flex items-center justify-between font-mono text-xs">
                  <span className="text-[#00ff66]">STEGO OUTPUT (.PNG)</span>
                  <span className="text-[#00ff66]">
                    {stegoResult.encrypted ? "AES-256-GCM" : "RAW LSB"}
                  </span>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={stegoResult.stegoUrl}
                  alt="Stego PNG Output"
                  className="w-full rounded border border-slate-800 object-contain"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative mx-auto max-w-3xl overflow-hidden rounded-lg border border-slate-700 bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={stegoResult.stegoUrl}
                  alt="Stego Layer"
                  className="block w-full select-none"
                />
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={stegoResult.carrierUrl}
                    alt="Original Layer"
                    className="block w-full select-none"
                  />
                </div>
                <div
                  className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#00ff66] shadow-[0_0_12px_#00ff66]"
                  style={{ left: `${sliderPos}%` }}
                />
                <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/75 px-2 py-0.5 font-mono text-[10px] text-slate-200">
                  ORIGINAL
                </span>
                <span className="pointer-events-none absolute right-3 top-3 rounded bg-black/75 px-2 py-0.5 font-mono text-[10px] text-[#00ff66]">
                  STEGO PNG
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={sliderPos}
                onChange={(e) => setSliderPos(Number(e.target.value))}
                className="mx-auto block w-full max-w-3xl accent-[#00ff66]"
                aria-label="Before and after split comparison slider"
              />
            </div>
          )}

          {/* Header Hex Dump */}
          <div className="rounded-lg border border-slate-800 bg-[#030608] p-3.5 font-mono text-xs">
            <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
              <span>EMBEDDED 24-BYTE HEADER HEX DUMP (MAGIC + FLAGS + LEN + CRC32 + SHA256[0..6])</span>
              <span className="text-cyan-300">SHA256: {stegoResult.metrics.shaPrefixHex}</span>
            </div>
            <div className="overflow-x-auto text-[#00e5ff]">
              {stegoResult.metrics.headerHex}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
