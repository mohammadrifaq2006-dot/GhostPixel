"use client";

import React, { useState } from "react";
import {
  Binary,
  FileSearch,
  Ghost,
  Lock,
  Microscope,
  ShieldCheck,
} from "lucide-react";
import DecodeTab from "./DecodeTab";
import EncodeTab, { SharedStegoArtifact } from "./EncodeTab";
import SteganalysisTab from "./SteganalysisTab";

type WorkspaceTab = "encode" | "decode" | "xray";

export default function GhostPixelWorkspace() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("encode");
  const [activeArtifact, setActiveArtifact] =
    useState<SharedStegoArtifact | null>(null);
  const [incomingDecode, setIncomingDecode] = useState<{
    blob: Blob;
    url: string;
    nonce: number;
  } | null>(null);
  const [incomingXray, setIncomingXray] = useState<{
    imageData: ImageData;
    label: string;
    nonce: number;
  } | null>(null);

  function handleSendToDecode(blob: Blob, url: string) {
    setIncomingDecode({ blob, url, nonce: Date.now() });
    setActiveTab("decode");
  }

  function handleSendToXray(imageData: ImageData, label: string) {
    setIncomingXray({ imageData, label, nonce: Date.now() });
    setActiveTab("xray");
  }

  return (
    <div className="min-h-screen bg-[#030608] text-slate-100 relative overflow-x-hidden">
      {/* Cyber-stealth subtle grid and radial glow */}
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(0,229,255,0.08),transparent_50%),radial-gradient(ellipse_at_bottom_left,rgba(0,255,102,0.06),transparent_45%),radial-gradient(ellipse_at_bottom_right,rgba(184,41,255,0.07),transparent_45%)]" />
      <div className="pointer-events-none fixed inset-0 opacity-20 bg-[linear-gradient(to_right,#0c1824_1px,transparent_1px),linear-gradient(to_bottom,#0c1824_1px,transparent_1px)] bg-[size:36px_36px]" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Top Masthead */}
        <header className="mb-6 flex flex-col gap-4 rounded-xl border border-slate-800/90 bg-[#050a0f]/95 p-5 shadow-[0_0_40px_rgba(0,229,255,0.06)] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#00ff66]/45 bg-[#00ff66]/10 text-[#00ff66] shadow-[0_0_20px_rgba(0,255,102,0.2)]">
              <Ghost className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-mono text-xl font-bold tracking-tight text-white sm:text-2xl">
                  GHOST<span className="text-[#00ff66]">PIXEL</span>
                </h1>
                <span className="rounded border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-cyan-300">
                  v1.0 // COVERT OPS
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                Steganography & Self-Destructing Media Vault — Client-Side{" "}
                <span className="font-mono text-purple-300">AES-256-GCM</span>{" "}
                + Lossless{" "}
                <span className="font-mono text-[#00ff66]">RGB LSB</span>{" "}
                Injection
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#00ff66]/35 bg-[#00ff66]/10 px-2.5 py-1.5 text-[#00ff66]">
              <ShieldCheck className="h-3.5 w-3.5" />
              100% LOCAL CANVAS LSB
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-purple-500/35 bg-purple-500/10 px-2.5 py-1.5 text-purple-300">
              <Lock className="h-3.5 w-3.5" />
              PBKDF2 250K + AES-GCM
            </span>
          </div>
        </header>

        {/* Three-Tab Operations Navigation */}
        <nav
          aria-label="Covert Operations Workspace Tabs"
          className="mb-6 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-800/90 bg-[#050a0f]/95 p-2 md:grid-cols-3"
        >
          <button
            type="button"
            onClick={() => setActiveTab("encode")}
            className={`flex items-center justify-center gap-2.5 rounded-lg border px-4 py-3 font-mono text-xs font-semibold transition ${
              activeTab === "encode"
                ? "border-[#00ff66]/60 bg-[#00ff66]/15 text-[#00ff66] shadow-[0_0_24px_rgba(0,255,102,0.12)]"
                : "border-transparent bg-transparent text-slate-400 hover:border-slate-800 hover:bg-slate-900/60 hover:text-slate-200"
            }`}
          >
            <Binary className="h-4 w-4" />
            <span>01 // ENCODE // PIXEL INJECTION</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("decode")}
            className={`flex items-center justify-center gap-2.5 rounded-lg border px-4 py-3 font-mono text-xs font-semibold transition ${
              activeTab === "decode"
                ? "border-[#00e5ff]/60 bg-[#00e5ff]/15 text-[#00e5ff] shadow-[0_0_24px_rgba(0,229,255,0.12)]"
                : "border-transparent bg-transparent text-slate-400 hover:border-slate-800 hover:bg-slate-900/60 hover:text-slate-200"
            }`}
          >
            <FileSearch className="h-4 w-4" />
            <span>02 // DECODE // FORENSIC EXTRACTION</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("xray")}
            className={`flex items-center justify-center gap-2.5 rounded-lg border px-4 py-3 font-mono text-xs font-semibold transition ${
              activeTab === "xray"
                ? "border-[#b829ff]/60 bg-[#b829ff]/15 text-purple-300 shadow-[0_0_24px_rgba(184,41,255,0.15)]"
                : "border-transparent bg-transparent text-slate-400 hover:border-slate-800 hover:bg-slate-900/60 hover:text-slate-200"
            }`}
          >
            <Microscope className="h-4 w-4" />
            <span>03 // STEGANALYSIS LAB // BIT-PLANE X-RAY</span>
          </button>
        </nav>

        {/* Keep tabs mounted so user state & encoded artifacts persist across tab switches */}
        <section className={activeTab === "encode" ? "block" : "hidden"}>
          <EncodeTab
            onStegoGenerated={setActiveArtifact}
            onSendToDecode={handleSendToDecode}
            onSendToXray={handleSendToXray}
          />
        </section>

        <section className={activeTab === "decode" ? "block" : "hidden"}>
          <DecodeTab
            incomingStego={incomingDecode}
            onSendToXray={handleSendToXray}
          />
        </section>

        <section className={activeTab === "xray" ? "block" : "hidden"}>
          <SteganalysisTab
            activeArtifact={activeArtifact}
            incomingImage={incomingXray}
          />
        </section>

        <footer className="mt-10 border-t border-slate-800/80 pt-5 text-center font-mono text-[11px] text-slate-500">
          GHOSTPIXEL{" // "}ZERO-KNOWLEDGE BROWSER CRYPTOGRAPHY & LSB STEGANOGRAPHY
          {" // "}LOSSLESS PNG EXPORT ONLY
        </footer>
      </div>
    </div>
  );
}
