"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flame,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { base64UrlToUint8, decryptPayload } from "@/lib/crypto";

interface VaultViewerProps {
  id: string;
  initialExists: boolean;
  createdAt?: string;
  sizeBytes?: number;
  hasUserPassphrase?: boolean;
}

type ViewerPhase = "armed" | "unlocked" | "incinerated";

export default function VaultViewer({
  id,
  initialExists,
  createdAt,
  sizeBytes,
  hasUserPassphrase,
}: VaultViewerProps) {
  const [phase, setPhase] = useState<ViewerPhase>(
    initialExists ? "armed" : "incinerated"
  );
  const [hashKey, setHashKey] = useState<string>("");
  const [passphrase, setPassphrase] = useState<string>("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [fetchedCiphertext, setFetchedCiphertext] = useState<string | null>(
    null
  );
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const rawHash = window.location.hash;
    if (rawHash && rawHash.includes("key=")) {
      const params = new URLSearchParams(rawHash.slice(1));
      const key = params.get("key") ?? "";
      if (key) {
        // Strip the key fragment from browser address bar for shoulder-surfing protection
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
        void Promise.resolve().then(() => {
          setHashKey(key);
        });
      }
    }
  }, []);

  const effectiveKey = hashKey || passphrase;

  async function handleUnlockAndIncinerate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!effectiveKey) {
      setError(
        "Passphrase is required to decrypt this dead-drop transmission."
      );
      return;
    }

    setBusy(true);
    try {
      let blob = fetchedCiphertext;

      // Retrieve & burn from server once
      if (!blob) {
        const res = await fetch(`/api/vault/${encodeURIComponent(id)}`, {
          method: "GET",
          cache: "no-store",
        });

        if (res.status === 410 || !res.ok) {
          setPhase("incinerated");
          setError("[410 GONE — PAYLOAD INCINERATED FROM MEMORY]");
          return;
        }

        const data = (await res.json()) as { ciphertext: string };
        blob = data.ciphertext;
        setFetchedCiphertext(blob);
      }

      const packed = base64UrlToUint8(blob);
      const decrypted = await decryptPayload(packed, effectiveKey);
      setPlaintext(decrypted);
      setPhase("unlocked");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Decryption failed. Verify passphrase."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!plaintext) return;
    await navigator.clipboard.writeText(plaintext);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="min-h-screen bg-[#030608] text-slate-100 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(184,41,255,0.12),transparent_45%),radial-gradient(circle_at_bottom_right,rgba(0,229,255,0.08),transparent_45%)]" />
      <div className="pointer-events-none absolute inset-0 opacity-20 bg-[linear-gradient(to_right,#0f1f2c_1px,transparent_1px),linear-gradient(to_bottom,#0f1f2c_1px,transparent_1px)] bg-[size:32px_32px]" />

      <main className="relative z-10 mx-auto max-w-3xl px-4 py-12 sm:py-16">
        <div className="mb-8 flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-md border border-cyan-500/30 bg-[#071018]/90 px-3 py-1.5 font-mono text-xs text-cyan-300 transition hover:border-cyan-400 hover:bg-cyan-950/40"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            RETURN TO GHOSTPIXEL WORKSPACE
          </Link>
          <span className="font-mono text-xs text-slate-400">
            DEAD-DROP ID:{" "}
            <span className="text-purple-300">{id}</span>
          </span>
        </div>

        {phase === "incinerated" && (
          <section className="rounded-xl border border-rose-500/50 bg-[#09050a]/95 p-8 shadow-[0_0_50px_rgba(244,63,94,0.18)]">
            <div className="mb-5 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-rose-500/50 bg-rose-500/10 text-rose-400">
                <Flame className="h-6 w-6" />
              </div>
              <div>
                <p className="font-mono text-xs uppercase tracking-widest text-rose-400">
                  HTTP 410 // ZERO-TRACE WIPE COMPLETE
                </p>
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  SELF-DESTRUCTING TRANSMISSION
                </h1>
              </div>
            </div>

            <div className="rounded-lg border border-rose-500/40 bg-black/70 p-4 font-mono text-sm text-rose-300">
              [410 GONE — PAYLOAD INCINERATED FROM MEMORY]
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-300">
              This 1-view dead-drop payload has already been retrieved and
              permanently purged from both server RAM and{" "}
              <code className="font-mono text-cyan-300">data/vault.json</code>.
              No recovery copy or decryption key ever existed on the server.
            </p>
          </section>
        )}

        {phase === "armed" && (
          <section className="rounded-xl border border-purple-500/40 bg-[#060b12]/95 p-6 sm:p-8 shadow-[0_0_50px_rgba(184,41,255,0.16)]">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/80 pb-5">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-purple-400/50 bg-purple-500/10 text-purple-300">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-xs uppercase tracking-widest text-[#00ff66]">
                    ARMED // 1-VIEW EPHEMERAL VAULT
                  </p>
                  <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                    SELF-DESTRUCTING TRANSMISSION
                  </h1>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/10 px-3 py-1 font-mono text-[11px] text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                BURNS ON FIRST READ
              </span>
            </div>

            <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3 font-mono text-xs">
              <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
                <div className="text-slate-400">CIPHERTEXT SIZE</div>
                <div className="mt-1 text-sm text-cyan-300">
                  {sizeBytes ?? "—"} bytes
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
                <div className="text-slate-400">CIPHER SUITE</div>
                <div className="mt-1 text-sm text-[#00ff66]">
                  AES-256-GCM / PBKDF2
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#030608] p-3">
                <div className="text-slate-400">KEY SOURCE</div>
                <div className="mt-1 text-sm text-purple-300">
                  {hashKey
                    ? "URL #key Fragment"
                    : hasUserPassphrase
                    ? "Sender Passphrase"
                    : "Passphrase / Fragment"}
                </div>
              </div>
            </div>

            {createdAt && (
              <p className="mb-5 font-mono text-xs text-slate-400">
                TIMESTAMP (UTC):{" "}
                <span className="text-slate-200">{createdAt}</span>
              </p>
            )}

            <form onSubmit={handleUnlockAndIncinerate} className="space-y-4">
              {hashKey ? (
                <div className="flex items-center gap-3 rounded-lg border border-[#00ff66]/40 bg-[#00ff66]/5 p-4 text-sm text-[#00ff66]">
                  <KeyRound className="h-5 w-5 shrink-0" />
                  <div>
                    <p className="font-mono text-xs font-semibold uppercase">
                      Decryption Key Loaded from URL Fragment
                    </p>
                    <p className="mt-0.5 text-xs text-slate-300">
                      The key never leaves your browser and has been cleared from
                      the address bar.
                    </p>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-2 block font-mono text-xs uppercase tracking-wider text-cyan-300">
                    Enter Decryption Passphrase
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPassphrase ? "text" : "password"}
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="Passphrase required to unlock payload..."
                      className="w-full rounded-lg border border-slate-700 bg-[#030608] py-2.5 pl-10 pr-10 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-purple-400 focus:outline-none"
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
              )}

              {fetchedCiphertext && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 font-mono text-xs text-amber-200">
                  Server copy is already incinerated. Re-enter the correct
                  passphrase to decrypt the locally cached ciphertext before
                  closing or refreshing this tab.
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-purple-400/60 bg-purple-600/25 px-5 py-3 font-mono text-sm font-semibold text-purple-100 transition hover:bg-purple-600/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Flame className="h-4 w-4 text-purple-300" />
                {busy
                  ? "RETRIEVING & INCINERATING..."
                  : "UNLOCK & INCINERATE TRANSMISSION"}
              </button>
            </form>
          </section>
        )}

        {phase === "unlocked" && plaintext !== null && (
          <section className="rounded-xl border border-[#00ff66]/45 bg-[#050d0b]/95 p-6 sm:p-8 shadow-[0_0_50px_rgba(0,255,102,0.14)]">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#00ff66]/50 bg-[#00ff66]/10 text-[#00ff66]">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-xs uppercase tracking-widest text-[#00ff66]">
                    DECRYPTED // SERVER COPY INCINERATED
                  </p>
                  <h1 className="text-xl font-bold text-white">
                    RECOVERED COVERT PAYLOAD
                  </h1>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#00ff66]/40 bg-[#00ff66]/10 px-3 py-1.5 font-mono text-xs text-[#00ff66] transition hover:bg-[#00ff66]/20"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> COPIED
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> COPY SECRET
                  </>
                )}
              </button>
            </div>

            <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 font-mono text-xs text-rose-200">
              <Flame className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                Record permanently deleted from server storage. Refreshing this
                page will return{" "}
                <strong className="text-rose-300">
                  [410 GONE — PAYLOAD INCINERATED FROM MEMORY]
                </strong>
                .
              </span>
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#030608] p-4">
              <div className="mb-2 flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                <Terminal className="h-3.5 w-3.5 text-[#00ff66]" />
                Sanitized Plaintext Output (AES-256-GCM Verified)
              </div>
              <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words font-mono text-sm leading-relaxed text-[#00ff66]">
                {plaintext}
              </pre>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
