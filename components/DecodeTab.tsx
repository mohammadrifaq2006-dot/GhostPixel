"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileSearch,
  KeyRound,
  Lock,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Unlock,
  Upload,
} from "lucide-react";
import { decryptPayload, encryptPayload } from "@/lib/crypto";
import {
  canvasToLosslessPngBlob,
  decodeStegoImageData,
  DecodeResult,
  encodeStegoImageData,
  imageDataToCanvas,
  loadImageFileToImageData,
  renderCleanCarrierCanvas,
} from "@/lib/stego-engine";

interface DecodeTabProps {
  incomingStego?: { blob: Blob; url: string; nonce: number } | null;
  onSendToXray: (imageData: ImageData, label: string) => void;
}

const SAMPLE_PASSPHRASE = "ghost-protocol-9";
const SAMPLE_SECRET =
  "OPERATION GHOSTPIXEL // SAMPLE EXTRACTION\nSTATUS: AES-256-GCM AUTHENTICATED\nENDPOINT: wss://relay.zero-trace.internal/node-04\nACCESS_TOKEN: gpx_demo_7719c0a8e4b2f109\nNOTE: Any HTML like <script>alert(1)</script> is safely escaped by React.";

export default function DecodeTab({
  incomingStego,
  onSendToXray,
}: DecodeTabProps) {
  const [imageData, setImageData] = useState<ImageData | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);

  const [scanResult, setScanResult] = useState<DecodeResult | null>(null);
  const [passphrase, setPassphrase] = useState<string>("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [isSampleLoaded, setIsSampleLoaded] = useState(false);

  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [decryptBusy, setDecryptBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const inspectImageData = useCallback(
    async (imgData: ImageData, url: string, label: string, sample = false) => {
      setScanBusy(true);
      setDecryptError(null);
      setPlaintext(null);
      setIsSampleLoaded(sample);
      setImageData(imgData);
      setPreviewUrl(url);
      setFileName(label);

      try {
        const result = await decodeStegoImageData(imgData);
        setScanResult(result);

        if (result.detected && !result.encrypted && result.validIntegrity) {
          const decoded = new TextDecoder("utf-8", { fatal: false }).decode(
            result.payloadBytes
          );
          setPlaintext(decoded);
        }
      } finally {
        setScanBusy(false);
      }
    },
    []
  );

  const loadBlobForDecode = useCallback(
    async (blob: Blob, label: string, sample = false) => {
      const { imageData: loaded, dataUrl } = await loadImageFileToImageData(
        blob
      );
      await inspectImageData(loaded, dataUrl, label, sample);
    },
    [inspectImageData]
  );

  useEffect(() => {
    if (!incomingStego) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadBlobForDecode(
          incomingStego.blob,
          "encoded-from-workspace.png",
          false
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [incomingStego, loadBlobForDecode]);

  async function handleFileSelect(file: File) {
    setPassphrase("");
    try {
      await loadBlobForDecode(file, file.name, false);
    } catch (err: unknown) {
      setDecryptError(
        err instanceof Error ? err.message : "Failed to inspect uploaded image."
      );
    }
  }

  async function handleLoadSampleStego() {
    setScanBusy(true);
    setDecryptError(null);
    setPlaintext(null);
    try {
      const canvas = document.createElement("canvas");
      renderCleanCarrierCanvas(canvas, "quantum-grid");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas context unavailable.");
      const carrier = ctx.getImageData(0, 0, canvas.width, canvas.height);

      const bundle = await encryptPayload(SAMPLE_SECRET, SAMPLE_PASSPHRASE);
      const encoded = await encodeStegoImageData(carrier, bundle.packed, {
        bitDepth: 1,
        encrypted: true,
      });

      const stegoCanvas = imageDataToCanvas(encoded.stegoImageData);
      const stegoBlob = await canvasToLosslessPngBlob(stegoCanvas);

      setPassphrase(SAMPLE_PASSPHRASE);
      await loadBlobForDecode(
        stegoBlob,
        "sample-encrypted-stego.png",
        true
      );
    } catch (err: unknown) {
      setDecryptError(
        err instanceof Error
          ? err.message
          : "Failed to synthesize sample stego PNG."
      );
      setScanBusy(false);
    }
  }

  async function handleDecrypt(e: React.FormEvent) {
    e.preventDefault();
    setDecryptError(null);
    if (!scanResult || !scanResult.detected) return;

    setDecryptBusy(true);
    try {
      const text = await decryptPayload(scanResult.payloadBytes, passphrase);
      setPlaintext(text);
    } catch (err: unknown) {
      setDecryptError(
        err instanceof Error
          ? err.message
          : "AES-256-GCM decryption failed. Check passphrase."
      );
    } finally {
      setDecryptBusy(false);
    }
  }

  async function handleCopy() {
    if (plaintext === null) return;
    await navigator.clipboard.writeText(plaintext);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Upload & Sample Generator */}
      <div className="space-y-5 lg:col-span-5">
        <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSearch className="h-4 w-4 text-[#00e5ff]" />
              <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
                Suspected Stego Media Input
              </h2>
            </div>
            {imageData && (
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                {imageData.width} × {imageData.height} px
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
                ? "border-[#00e5ff] bg-[#00e5ff]/10"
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

            {previewUrl ? (
              <div className="space-y-2.5">
                <div className="relative overflow-hidden rounded-md border border-slate-800 bg-black">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewUrl}
                    alt="Suspected Stego Image"
                    className="h-48 w-full object-cover"
                  />
                  <div className="absolute bottom-2 left-2 rounded bg-black/80 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                    {fileName}
                  </div>
                </div>
                <p className="flex items-center justify-center gap-1.5 font-mono text-[11px] text-slate-400 group-hover:text-cyan-300">
                  <Upload className="h-3.5 w-3.5" />
                  Drop another .png image or click to scan
                </p>
              </div>
            ) : (
              <div className="py-10">
                <Upload className="mx-auto mb-2.5 h-8 w-8 text-slate-500 group-hover:text-cyan-400" />
                <p className="font-mono text-xs text-slate-200">
                  Drag & drop suspected stego .PNG
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-500">
                  Scans 1-bit & 2-bit RGB LSB streams for GHSTPX01 header
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleLoadSampleStego}
            disabled={scanBusy}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-purple-400/50 bg-purple-500/15 px-4 py-2.5 font-mono text-xs font-semibold text-purple-200 transition hover:bg-purple-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4 text-[#b829ff]" />
            Load Sample Stego Image (AES-256-GCM Demo)
          </button>

          {isSampleLoaded && (
            <div className="rounded-lg border border-purple-500/40 bg-purple-500/10 p-3 font-mono text-[11px] text-purple-200">
              Demo carrier pre-filled with passphrase:{" "}
              <code className="rounded bg-black/60 px-1.5 py-0.5 text-[#00ff66]">
                {SAMPLE_PASSPHRASE}
              </code>
            </div>
          )}

          {imageData && (
            <button
              type="button"
              onClick={() =>
                onSendToXray(
                  imageData,
                  fileName || "Decoder Inspected Image"
                )
              }
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 font-mono text-xs text-cyan-200 transition hover:bg-cyan-500/20"
            >
              <ScanEye className="h-4 w-4" />
              Inspect Bit-Plane X-Ray in Lab
            </button>
          )}
        </div>
      </div>

      {/* Right: Forensic Scan & Extraction Panel */}
      <div className="space-y-5 lg:col-span-7">
        <div className="rounded-xl border border-slate-800/90 bg-[#060b10]/95 p-5 min-h-[420px] flex flex-col justify-between">
          {!scanResult && !scanBusy && (
            <div className="my-auto py-12 text-center">
              <FileSearch className="mx-auto mb-3 h-10 w-10 text-slate-600" />
              <p className="font-mono text-sm text-slate-300">
                Awaiting Carrier Image for Forensic LSB Scan
              </p>
              <p className="mt-1.5 font-mono text-xs text-slate-500">
                Upload any PNG or click{" "}
                <span className="text-purple-300">
                  Load Sample Stego Image
                </span>{" "}
                to test extraction.
              </p>
            </div>
          )}

          {scanBusy && (
            <div className="my-auto py-12 text-center font-mono text-xs text-cyan-300">
              SCANNING RGB LSB BIT-STREAMS FOR MAGIC SIGNATURE GHSTPX01...
            </div>
          )}

          {scanResult && !scanBusy && !scanResult.detected && (
            <div className="my-auto space-y-4">
              <div className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 p-5">
                <div className="flex items-center gap-3">
                  <ShieldCheck className="h-6 w-6 text-[#00e5ff]" />
                  <div>
                    <p className="font-mono text-xs uppercase tracking-wider text-cyan-300">
                      FORENSIC SCAN RESULT
                    </p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-white">
                      [CLEAN CARRIER — NO HIDDEN LSB PAYLOAD DETECTED]
                    </p>
                  </div>
                </div>
                <p className="mt-3 font-mono text-xs text-slate-300">
                  {scanResult.reason} If this image originally carried a
                  GhostPixel payload and was shared through a lossy messenger
                  (JPEG recompression or resizing), the LSB bits may have been
                  stripped.
                </p>
              </div>
            </div>
          )}

          {scanResult && !scanBusy && scanResult.detected && (
            <div className="space-y-5">
              {/* Header Status */}
              <div
                className={`rounded-lg border p-4 ${
                  scanResult.validIntegrity
                    ? "border-[#00ff66]/45 bg-[#00ff66]/10"
                    : "border-rose-500/50 bg-rose-500/10"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    {scanResult.validIntegrity ? (
                      <ShieldCheck className="h-5 w-5 text-[#00ff66]" />
                    ) : (
                      <ShieldAlert className="h-5 w-5 text-rose-400" />
                    )}
                    <span className="font-mono text-xs font-bold uppercase tracking-wider text-white">
                      {scanResult.validIntegrity
                        ? "GHSTPX01 SIGNATURE DETECTED // INTEGRITY VERIFIED"
                        : "GHSTPX01 SIGNATURE DETECTED // INTEGRITY MISMATCH"}
                    </span>
                  </div>
                  <span className="rounded border border-slate-700 bg-[#030608] px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                    {scanResult.bitDepth}-Bit LSB •{" "}
                    {scanResult.encrypted ? "AES-256-GCM" : "RAW UTF-8"}
                  </span>
                </div>
                {!scanResult.validIntegrity && scanResult.reason && (
                  <p className="mt-2 flex items-center gap-1.5 font-mono text-xs text-rose-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {scanResult.reason}
                  </p>
                )}
              </div>

              {/* Telemetry Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 font-mono text-xs">
                <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
                  <div className="text-[10px] text-slate-400">PAYLOAD SIZE</div>
                  <div className="mt-1 text-sm text-cyan-300">
                    {scanResult.payloadLength.toLocaleString()} bytes
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
                  <div className="text-[10px] text-slate-400">CRC-32 TAG</div>
                  <div className="mt-1 text-sm text-amber-300">
                    0x{scanResult.crcHex}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#030608] p-3 col-span-2 sm:col-span-1">
                  <div className="text-[10px] text-slate-400">SHA-256[0..6]</div>
                  <div className="mt-1 truncate text-xs text-purple-300">
                    {scanResult.shaPrefixHex}
                  </div>
                </div>
              </div>

              {/* Passphrase Prompt if encrypted */}
              {scanResult.encrypted &&
                scanResult.validIntegrity &&
                plaintext === null && (
                  <form
                    onSubmit={handleDecrypt}
                    className="rounded-lg border border-purple-500/40 bg-[#0b0614] p-4 space-y-3"
                  >
                    <div className="flex items-center gap-2 font-mono text-xs font-semibold text-purple-300">
                      <Lock className="h-4 w-4 text-[#b829ff]" />
                      ENCRYPTED AES-256-GCM PAYLOAD — PASSPHRASE REQUIRED
                    </div>
                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <div className="relative flex-1">
                        <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type={showPassphrase ? "text" : "password"}
                          value={passphrase}
                          onChange={(e) => setPassphrase(e.target.value)}
                          placeholder="Enter decryption passphrase..."
                          className="w-full rounded-lg border border-slate-700 bg-[#030608] py-2.5 pl-10 pr-10 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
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
                      <button
                        type="submit"
                        disabled={decryptBusy || !passphrase}
                        className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#00ff66]/55 bg-[#00ff66]/15 px-5 py-2.5 font-mono text-xs font-semibold text-[#00ff66] transition hover:bg-[#00ff66]/25 disabled:opacity-50"
                      >
                        <Unlock className="h-4 w-4" />
                        {decryptBusy ? "Decrypting..." : "Decrypt Payload"}
                      </button>
                    </div>
                    {decryptError && (
                      <p className="font-mono text-xs text-rose-300">
                        {decryptError}
                      </p>
                    )}
                  </form>
                )}

              {/* Revealed Sanitized Plaintext */}
              {plaintext !== null && (
                <div className="rounded-lg border border-[#00ff66]/45 bg-[#030608] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[#00ff66]">
                      <Terminal className="h-4 w-4" />
                      EXTRACTED SECRET PAYLOAD (XSS-SAFE TEXT)
                    </div>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1.5 rounded border border-[#00ff66]/40 bg-[#00ff66]/10 px-2.5 py-1 font-mono text-[11px] text-[#00ff66] hover:bg-[#00ff66]/20"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-[#00ff66]">
                    {plaintext}
                  </pre>
                </div>
              )}

              {/* Raw Header Hex */}
              <div className="rounded-lg border border-slate-800 bg-[#030608] p-3 font-mono text-[11px]">
                <div className="mb-1 text-slate-500">EXTRACTED HEADER HEX</div>
                <div className="overflow-x-auto text-cyan-300">
                  {scanResult.headerHex}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
