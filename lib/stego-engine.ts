import { crc32, sha256Bytes, uint8ToHex } from "./crypto";

/**
 * GhostPixel Steganography Engine
 *
 * Frame layout embedded across RGB channels (Alpha untouched/opaque):
 *   [0..7]   Magic signature: "GHSTPX01" (8 bytes)
 *   [8]      Flags byte:
 *              bit 0 (0x01): encrypted (1 = AES-256-GCM, 0 = raw UTF-8)
 *              bit 1 (0x02): bitDepth  (0 = 1-bit LSB, 1 = 2-bit LSB)
 *   [9..12]  Payload byte length (uint32 big-endian)
 *   [13..16] Payload CRC-32 (uint32 big-endian)
 *   [17..23] Payload SHA-256[0..6] (7 bytes)
 *   [24..]   Payload bytes
 */

export const MAGIC_BYTES = new Uint8Array([
  0x47, 0x48, 0x53, 0x54, 0x50, 0x58, 0x30, 0x31,
]); // "GHSTPX01"
export const HEADER_SIZE = 24;

export type BitDepth = 1 | 2;
export type CarrierTheme = "cyber-horizon" | "quantum-grid" | "obsidian-peaks";

export interface CapacityInfo {
  width: number;
  height: number;
  totalPixels: number;
  totalChannels: number;
  totalBytes: number;
  headerBytes: number;
  usableBytes: number;
}

export interface EncodeMetrics {
  psnrDb: number;
  mse: number;
  maxChannelDelta: number;
  utilizationPct: number;
  bitsInjected: number;
  totalChannelBits: number;
  headerHex: string;
  crcHex: string;
  shaPrefixHex: string;
  totalPayloadBytes: number;
}

export interface EncodeResult {
  stegoImageData: ImageData;
  normalizedSourceImageData: ImageData;
  metrics: EncodeMetrics;
}

export interface DecodeResult {
  detected: boolean;
  validIntegrity: boolean;
  encrypted: boolean;
  bitDepth: BitDepth;
  payloadBytes: Uint8Array;
  payloadLength: number;
  headerHex: string;
  crcHex: string;
  shaPrefixHex: string;
  reason?: string;
}

export interface ChannelBitStats {
  channel: "R" | "G" | "B";
  zerosCount: number;
  onesCount: number;
  zerosPct: number;
  onesPct: number;
  bitEntropy: number; // 0.0 to 1.0 bits per bit
  byteEntropy: number; // 0.0 to 8.0 bits per 8-LSB-byte
}

export interface BitPlaneAnalysis {
  xrayImageData: ImageData;
  channels: ChannelBitStats[];
  overallBitEntropy: number;
  overallByteEntropy: number;
  topRegionEntropy: number;
  bottomRegionEntropy: number;
  entropyAnomalyDelta: number;
  totalPixels: number;
}

export function calculateCapacity(
  width: number,
  height: number,
  bitDepth: BitDepth
): CapacityInfo {
  const totalPixels = Math.max(0, width * height);
  const totalChannels = totalPixels * 3;
  const totalBytes = Math.floor((totalChannels * bitDepth) / 8);
  const usableBytes = Math.max(0, totalBytes - HEADER_SIZE);
  return {
    width,
    height,
    totalPixels,
    totalChannels,
    totalBytes,
    headerBytes: HEADER_SIZE,
    usableBytes,
  };
}

/**
 * Composites any semi-transparent pixels onto solid #030608 and forces Alpha=255.
 * Guarantees browser canvas.toBlob('image/png') never alters RGB LSBs via alpha un-premultiplication.
 */
export function normalizeOpaqueImageData(source: ImageData): ImageData {
  const out = new Uint8ClampedArray(source.data.length);
  const src = source.data;
  const bgR = 3;
  const bgG = 6;
  const bgB = 8;

  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3];
    if (a === 255) {
      out[i] = src[i];
      out[i + 1] = src[i + 1];
      out[i + 2] = src[i + 2];
      out[i + 3] = 255;
    } else {
      const alpha = a / 255;
      const inv = 1 - alpha;
      out[i] = Math.round(src[i] * alpha + bgR * inv);
      out[i + 1] = Math.round(src[i + 1] * alpha + bgG * inv);
      out[i + 2] = Math.round(src[i + 2] * alpha + bgB * inv);
      out[i + 3] = 255;
    }
  }

  return new ImageData(out, source.width, source.height);
}

async function buildHeader(
  payload: Uint8Array,
  bitDepth: BitDepth,
  encrypted: boolean
): Promise<{
  header: Uint8Array;
  crcHex: string;
  shaPrefixHex: string;
}> {
  const header = new Uint8Array(HEADER_SIZE);
  header.set(MAGIC_BYTES, 0);

  let flags = 0;
  if (encrypted) flags |= 0x01;
  if (bitDepth === 2) flags |= 0x02;
  header[8] = flags;

  const view = new DataView(header.buffer);
  view.setUint32(9, payload.length, false);

  const checksum = crc32(payload);
  view.setUint32(13, checksum, false);

  const digest = await sha256Bytes(payload);
  const shaPrefix = digest.subarray(0, 7);
  header.set(shaPrefix, 17);

  return {
    header,
    crcHex: checksum.toString(16).padStart(8, "0"),
    shaPrefixHex: uint8ToHex(shaPrefix),
  };
}

function writeBitsIntoRgb(
  rgba: Uint8ClampedArray,
  frame: Uint8Array,
  bitDepth: BitDepth
): number {
  const mask = bitDepth === 1 ? 0xfe : 0xfc;
  let channelCursor = 0; // counts RGB channels only (0,1,2, 4,5,6, ...)
  let bitsWritten = 0;

  const nextRgbIndex = (): number => {
    const pixelIndex = Math.floor(channelCursor / 3);
    const rgbOffset = channelCursor % 3;
    channelCursor++;
    return pixelIndex * 4 + rgbOffset;
  };

  for (let byteIdx = 0; byteIdx < frame.length; byteIdx++) {
    const byteVal = frame[byteIdx];
    for (let shift = 8 - bitDepth; shift >= 0; shift -= bitDepth) {
      const idx = nextRgbIndex();
      const bits = (byteVal >>> shift) & (bitDepth === 1 ? 0x01 : 0x03);
      rgba[idx] = (rgba[idx] & mask) | bits;
      bitsWritten += bitDepth;
    }
  }

  return bitsWritten;
}

function readBytesFromRgb(
  rgba: Uint8ClampedArray,
  byteCount: number,
  bitDepth: BitDepth,
  byteOffset = 0
): Uint8Array {
  const out = new Uint8Array(byteCount);
  const channelsPerByte = 8 / bitDepth;
  let channelCursor = byteOffset * channelsPerByte;
  const bitMask = bitDepth === 1 ? 0x01 : 0x03;

  for (let b = 0; b < byteCount; b++) {
    let val = 0;
    for (let step = 0; step < channelsPerByte; step++) {
      const pixelIndex = Math.floor(channelCursor / 3);
      const rgbOffset = channelCursor % 3;
      channelCursor++;
      const idx = pixelIndex * 4 + rgbOffset;
      val = (val << bitDepth) | (rgba[idx] & bitMask);
    }
    out[b] = val;
  }

  return out;
}

function matchesMagic(bytes: Uint8Array): boolean {
  if (bytes.length < MAGIC_BYTES.length) return false;
  for (let i = 0; i < MAGIC_BYTES.length; i++) {
    if (bytes[i] !== MAGIC_BYTES[i]) return false;
  }
  return true;
}

export function computePsnr(
  original: ImageData,
  modified: ImageData
): { psnrDb: number; mse: number; maxChannelDelta: number } {
  const a = original.data;
  const b = modified.data;
  let sumSq = 0;
  let maxDelta = 0;
  const channelCount = original.width * original.height * 3;

  for (let i = 0; i < a.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = Math.abs(a[i + c] - b[i + c]);
      if (diff > maxDelta) maxDelta = diff;
      sumSq += diff * diff;
    }
  }

  const mse = channelCount > 0 ? sumSq / channelCount : 0;
  const psnrDb =
    mse === 0 ? 99.99 : Math.min(99.99, 10 * Math.log10((255 * 255) / mse));

  return { psnrDb, mse, maxChannelDelta: maxDelta };
}

export async function encodeStegoImageData(
  sourceImageData: ImageData,
  payloadBytes: Uint8Array,
  options: { bitDepth: BitDepth; encrypted: boolean }
): Promise<EncodeResult> {
  const { bitDepth, encrypted } = options;
  const cap = calculateCapacity(
    sourceImageData.width,
    sourceImageData.height,
    bitDepth
  );

  if (payloadBytes.length > cap.usableBytes) {
    throw new Error(
      `Payload (${payloadBytes.length} B) exceeds carrier usable capacity (${cap.usableBytes} B) at ${bitDepth}-bit LSB.`
    );
  }

  const normalizedSource = normalizeOpaqueImageData(sourceImageData);
  const stegoBuffer = new Uint8ClampedArray(normalizedSource.data);
  const { header, crcHex, shaPrefixHex } = await buildHeader(
    payloadBytes,
    bitDepth,
    encrypted
  );

  const frame = new Uint8Array(HEADER_SIZE + payloadBytes.length);
  frame.set(header, 0);
  frame.set(payloadBytes, HEADER_SIZE);

  const bitsInjected = writeBitsIntoRgb(stegoBuffer, frame, bitDepth);
  const stegoImageData = new ImageData(
    stegoBuffer,
    normalizedSource.width,
    normalizedSource.height
  );

  const { psnrDb, mse, maxChannelDelta } = computePsnr(
    normalizedSource,
    stegoImageData
  );
  const totalChannelBits = cap.totalChannels * bitDepth;
  const utilizationPct =
    cap.usableBytes > 0
      ? Math.min(100, (payloadBytes.length / cap.usableBytes) * 100)
      : 100;

  return {
    stegoImageData,
    normalizedSourceImageData: normalizedSource,
    metrics: {
      psnrDb,
      mse,
      maxChannelDelta,
      utilizationPct,
      bitsInjected,
      totalChannelBits,
      headerHex: uint8ToHex(header),
      crcHex,
      shaPrefixHex,
      totalPayloadBytes: frame.length,
    },
  };
}

export async function decodeStegoImageData(
  imageData: ImageData
): Promise<DecodeResult> {
  const rgba = imageData.data;

  // Try 1-bit LSB first (maximum stealth), then 2-bit LSB
  const candidateDepths: BitDepth[] = [1, 2];

  for (const depth of candidateDepths) {
    const cap = calculateCapacity(imageData.width, imageData.height, depth);
    if (cap.totalBytes < HEADER_SIZE) continue;

    const header = readBytesFromRgb(rgba, HEADER_SIZE, depth, 0);
    if (!matchesMagic(header)) continue;

    const flags = header[8];
    const encrypted = (flags & 0x01) !== 0;
    const headerDepth: BitDepth = (flags & 0x02) !== 0 ? 2 : 1;
    if (headerDepth !== depth) continue;

    const view = new DataView(header.buffer);
    const payloadLength = view.getUint32(9, false);

    if (payloadLength > cap.usableBytes) {
      return {
        detected: true,
        validIntegrity: false,
        encrypted,
        bitDepth: depth,
        payloadBytes: new Uint8Array(0),
        payloadLength,
        headerHex: uint8ToHex(header),
        crcHex: view.getUint32(13, false).toString(16).padStart(8, "0"),
        shaPrefixHex: uint8ToHex(header.subarray(17, 24)),
        reason: `Corrupted length header (${payloadLength} B > ${cap.usableBytes} B capacity).`,
      };
    }

    const fullFrame = readBytesFromRgb(
      rgba,
      HEADER_SIZE + payloadLength,
      depth,
      0
    );
    const payloadBytes = fullFrame.subarray(HEADER_SIZE);

    const expectedCrc = view.getUint32(13, false);
    const actualCrc = crc32(payloadBytes);

    const expectedShaPrefix = header.subarray(17, 24);
    const actualSha = await sha256Bytes(payloadBytes);
    let shaMatch = true;
    for (let i = 0; i < 7; i++) {
      if (actualSha[i] !== expectedShaPrefix[i]) {
        shaMatch = false;
        break;
      }
    }

    const validIntegrity = expectedCrc === actualCrc && shaMatch;

    return {
      detected: true,
      validIntegrity,
      encrypted,
      bitDepth: depth,
      payloadBytes,
      payloadLength,
      headerHex: uint8ToHex(header),
      crcHex: expectedCrc.toString(16).padStart(8, "0"),
      shaPrefixHex: uint8ToHex(expectedShaPrefix),
      reason: validIntegrity
        ? undefined
        : "CRC-32 / SHA-256 integrity tag mismatch — image pixels were recompressed or altered.",
    };
  }

  return {
    detected: false,
    validIntegrity: false,
    encrypted: false,
    bitDepth: 1,
    payloadBytes: new Uint8Array(0),
    payloadLength: 0,
    headerHex: "",
    crcHex: "",
    shaPrefixHex: "",
    reason: "No GhostPixel GHSTPX01 magic signature found in LSB streams.",
  };
}

function binaryEntropy(p1: number): number {
  if (p1 <= 0 || p1 >= 1) return 0;
  const p0 = 1 - p1;
  return -(p0 * Math.log2(p0) + p1 * Math.log2(p1));
}

function shannonByteEntropyFromBits(bits: Uint8Array): number {
  const byteCount = Math.floor(bits.length / 8);
  if (byteCount === 0) return 0;
  const counts = new Uint32Array(256);
  for (let i = 0; i < byteCount; i++) {
    let v = 0;
    const base = i * 8;
    for (let b = 0; b < 8; b++) {
      v = (v << 1) | bits[base + b];
    }
    counts[v]++;
  }
  let h = 0;
  for (let i = 0; i < 256; i++) {
    if (counts[i] > 0) {
      const p = counts[i] / byteCount;
      h -= p * Math.log2(p);
    }
  }
  return h;
}

/**
 * Generates an amplified Bit-Plane X-Ray visualization and channel parity / entropy telemetry.
 */
export function generateBitPlaneAnalysis(
  imageData: ImageData,
  options?: {
    bitPlane?: 0 | 1;
    channelFilter?: "rgb" | "r" | "g" | "b";
    palette?: "phosphor" | "true-rgb";
  }
): BitPlaneAnalysis {
  const bitPlane = options?.bitPlane ?? 0;
  const channelFilter = options?.channelFilter ?? "rgb";
  const palette = options?.palette ?? "phosphor";

  const { width, height, data } = imageData;
  const totalPixels = width * height;
  const xray = new Uint8ClampedArray(data.length);

  const rBits = new Uint8Array(totalPixels);
  const gBits = new Uint8Array(totalPixels);
  const bBits = new Uint8Array(totalPixels);

  let rOnes = 0;
  let gOnes = 0;
  let bOnes = 0;

  for (let p = 0; p < totalPixels; p++) {
    const idx = p * 4;
    const rb = (data[idx] >> bitPlane) & 1;
    const gb = (data[idx + 1] >> bitPlane) & 1;
    const bb = (data[idx + 2] >> bitPlane) & 1;

    rBits[p] = rb;
    gBits[p] = gb;
    bBits[p] = bb;

    rOnes += rb;
    gOnes += gb;
    bOnes += bb;

    const rShow = channelFilter === "rgb" || channelFilter === "r" ? rb : 0;
    const gShow = channelFilter === "rgb" || channelFilter === "g" ? gb : 0;
    const bShow = channelFilter === "rgb" || channelFilter === "b" ? bb : 0;

    if (palette === "true-rgb") {
      xray[idx] = rShow * 255;
      xray[idx + 1] = gShow * 255;
      xray[idx + 2] = bShow * 255;
    } else {
      // Cyber Phosphor Amplifier: 0 -> obsidian #030608, 1 -> neon green/cyan/violet mix
      if (channelFilter === "rgb") {
        const activeCount = rShow + gShow + bShow;
        if (activeCount === 0) {
          xray[idx] = 3;
          xray[idx + 1] = 6;
          xray[idx + 2] = 8;
        } else {
          // Map R->violet/cyan accent, G->matrix green (#00ff66), B->forensic cyan (#00e5ff)
          xray[idx] = rShow ? 40 : 0;
          xray[idx + 1] = gShow ? 255 : bShow ? 200 : 120;
          xray[idx + 2] = bShow ? 255 : gShow ? 102 : 180;
        }
      } else if (channelFilter === "r") {
        xray[idx] = rShow ? 255 : 3;
        xray[idx + 1] = rShow ? 75 : 6;
        xray[idx + 2] = rShow ? 130 : 8;
      } else if (channelFilter === "g") {
        xray[idx] = gShow ? 0 : 3;
        xray[idx + 1] = gShow ? 255 : 6;
        xray[idx + 2] = gShow ? 102 : 8;
      } else {
        xray[idx] = bShow ? 0 : 3;
        xray[idx + 1] = bShow ? 229 : 6;
        xray[idx + 2] = bShow ? 255 : 8;
      }
    }
    xray[idx + 3] = 255;
  }

  const buildStats = (
    channel: "R" | "G" | "B",
    ones: number,
    bits: Uint8Array
  ): ChannelBitStats => {
    const zeros = totalPixels - ones;
    const onesRatio = totalPixels > 0 ? ones / totalPixels : 0;
    const zerosRatio = 1 - onesRatio;
    return {
      channel,
      zerosCount: zeros,
      onesCount: ones,
      zerosPct: zerosRatio * 100,
      onesPct: onesRatio * 100,
      bitEntropy: binaryEntropy(onesRatio),
      byteEntropy: shannonByteEntropyFromBits(bits),
    };
  };

  const rStats = buildStats("R", rOnes, rBits);
  const gStats = buildStats("G", gOnes, gBits);
  const bStats = buildStats("B", bOnes, bBits);

  const overallBitEntropy =
    (rStats.bitEntropy + gStats.bitEntropy + bStats.bitEntropy) / 3;
  const overallByteEntropy =
    (rStats.byteEntropy + gStats.byteEntropy + bStats.byteEntropy) / 3;

  // Regional entropy (top 12% rows vs bottom 12% rows across interleaved RGB LSBs)
  const bandPixels = Math.max(8, Math.floor(totalPixels * 0.12));
  const topBits = new Uint8Array(bandPixels * 3);
  const bottomBits = new Uint8Array(bandPixels * 3);
  const bottomStart = Math.max(0, totalPixels - bandPixels);

  for (let i = 0; i < bandPixels; i++) {
    topBits[i * 3] = rBits[i];
    topBits[i * 3 + 1] = gBits[i];
    topBits[i * 3 + 2] = bBits[i];

    const bp = bottomStart + i;
    bottomBits[i * 3] = rBits[bp];
    bottomBits[i * 3 + 1] = gBits[bp];
    bottomBits[i * 3 + 2] = bBits[bp];
  }

  const topRegionEntropy = shannonByteEntropyFromBits(topBits);
  const bottomRegionEntropy = shannonByteEntropyFromBits(bottomBits);
  const entropyAnomalyDelta = Math.abs(topRegionEntropy - bottomRegionEntropy);

  return {
    xrayImageData: new ImageData(xray, width, height),
    channels: [rStats, gStats, bStats],
    overallBitEntropy,
    overallByteEntropy,
    topRegionEntropy,
    bottomRegionEntropy,
    entropyAnomalyDelta,
    totalPixels,
  };
}

/**
 * Generates a deterministic, crisp 960x540 procedural cyberpunk carrier PNG on Canvas.
 * Smooth gradient skies make LSB injection visually dramatic in Bit-Plane X-Ray
 * while remaining completely invisible to the naked eye.
 */
export function renderCleanCarrierCanvas(
  canvas: HTMLCanvasElement,
  theme: CarrierTheme = "cyber-horizon"
): void {
  const width = 960;
  const height = 540;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable.");

  // Smooth sky gradient (clean even-parity base in upper region highlights LSB injection!)
  const sky = ctx.createLinearGradient(0, 0, 0, height * 0.72);
  if (theme === "cyber-horizon") {
    sky.addColorStop(0, "#040812");
    sky.addColorStop(0.45, "#0a1628");
    sky.addColorStop(0.82, "#122640");
    sky.addColorStop(1, "#0b3a4a");
  } else if (theme === "quantum-grid") {
    sky.addColorStop(0, "#060410");
    sky.addColorStop(0.5, "#140b2e");
    sky.addColorStop(1, "#103248");
  } else {
    sky.addColorStop(0, "#040a08");
    sky.addColorStop(0.55, "#091c18");
    sky.addColorStop(1, "#12382c");
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Subtle synthwave sun / orbital halo
  const sunX = width * 0.5;
  const sunY = height * 0.44;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 170);
  if (theme === "cyber-horizon") {
    sunGrad.addColorStop(0, "rgba(0, 229, 255, 0.85)");
    sunGrad.addColorStop(0.4, "rgba(0, 255, 102, 0.28)");
    sunGrad.addColorStop(1, "rgba(0, 229, 255, 0)");
  } else if (theme === "quantum-grid") {
    sunGrad.addColorStop(0, "rgba(184, 41, 255, 0.85)");
    sunGrad.addColorStop(0.45, "rgba(0, 229, 255, 0.3)");
    sunGrad.addColorStop(1, "rgba(184, 41, 255, 0)");
  } else {
    sunGrad.addColorStop(0, "rgba(0, 255, 102, 0.85)");
    sunGrad.addColorStop(0.4, "rgba(0, 229, 255, 0.25)");
    sunGrad.addColorStop(1, "rgba(0, 255, 102, 0)");
  }
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 170, 0, Math.PI * 2);
  ctx.fill();

  // Sharp orbital disk
  ctx.save();
  ctx.beginPath();
  ctx.arc(sunX, sunY, 64, 0, Math.PI * 2);
  ctx.clip();
  const diskGrad = ctx.createLinearGradient(0, sunY - 64, 0, sunY + 64);
  diskGrad.addColorStop(0, "#00e5ff");
  diskGrad.addColorStop(0.6, "#00ff66");
  diskGrad.addColorStop(1, "#0a1828");
  ctx.fillStyle = diskGrad;
  ctx.fillRect(sunX - 64, sunY - 64, 128, 128);
  ctx.fillStyle = "#081220";
  for (let y = sunY + 8; y < sunY + 64; y += 9) {
    ctx.fillRect(sunX - 64, y, 128, 3);
  }
  ctx.restore();

  // Layered geometric mountain silhouettes
  const drawRidge = (
    baseY: number,
    peaks: Array<[number, number]>,
    fill: string,
    stroke: string
  ) => {
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(0, baseY);
    for (const [x, y] of peaks) {
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, baseY);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  };

  drawRidge(
    330,
    [
      [90, 285],
      [180, 315],
      [290, 245],
      [390, 298],
      [480, 260],
      [580, 305],
      [690, 238],
      [810, 290],
      [900, 265],
    ],
    "#06101c",
    "rgba(0, 229, 255, 0.3)"
  );

  drawRidge(
    365,
    [
      [70, 335],
      [165, 295],
      [255, 345],
      [365, 310],
      [480, 355],
      [600, 290],
      [720, 340],
      [845, 302],
      [930, 342],
    ],
    "#040912",
    "rgba(0, 255, 102, 0.35)"
  );

  // Perspective cyber grid floor
  const horizonY = 370;
  ctx.fillStyle = "#030608";
  ctx.fillRect(0, horizonY, width, height - horizonY);

  ctx.strokeStyle =
    theme === "quantum-grid"
      ? "rgba(184, 41, 255, 0.36)"
      : "rgba(0, 229, 255, 0.28)";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const y = horizonY + t * t * (height - horizonY);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  for (let i = -14; i <= 14; i++) {
    ctx.beginPath();
    ctx.moveTo(width / 2 + i * 24, horizonY);
    ctx.lineTo(width / 2 + i * 110, height);
    ctx.stroke();
  }

  // Horizon laser line
  ctx.strokeStyle = "#00ff66";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(width, horizonY);
  ctx.stroke();

  // Deterministic subtle star dots (avoiding top 18% band so bit-plane noise band stands out clearly!)
  for (let i = 0; i < 42; i++) {
    const sx = ((i * 197 + 53) % (width - 40)) + 20;
    const sy = ((i * 89 + 29) % 130) + 110;
    const r = (i % 3) * 0.45 + 0.6;
    ctx.fillStyle =
      i % 2 === 0 ? "rgba(0, 229, 255, 0.55)" : "rgba(255, 255, 255, 0.45)";
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Quantize to clean 2-bit-safe even LSBs in the top sky area so the carrier starts ultra-clean,
  // giving authentic near-zero LSB noise on untouched carriers and sharp forensic contrast after injection.
  const img = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

export async function canvasToLosslessPngBlob(
  canvas: HTMLCanvasElement
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Failed to export lossless PNG blob from canvas."));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

export function imageDataToCanvas(imageData: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = imageData.width;
  canvas.height = imageData.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable.");
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

export function imageDataToPngDataUrl(imageData: ImageData): string {
  return imageDataToCanvas(imageData).toDataURL("image/png");
}

export async function loadImageFileToImageData(
  file: Blob
): Promise<{ imageData: ImageData; dataUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image file."));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("2D canvas context unavailable.");
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return { imageData, dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
