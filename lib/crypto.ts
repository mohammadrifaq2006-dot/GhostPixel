/**
 * GhostPixel Client-Side Cryptography Module
 * Uses native Web Crypto API: PBKDF2-HMAC-SHA256 (250,000 iterations) + AES-256-GCM.
 * All operations execute 100% locally in the browser.
 */

export const PBKDF2_ITERATIONS = 250_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const AES_FORMAT_VERSION = 0x01;

export interface EncryptedBundle {
  version: number;
  salt: Uint8Array;
  iv: Uint8Array;
  ciphertext: Uint8Array;
  packed: Uint8Array;
  base64Url: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

function ensureWebCrypto(): SubtleCrypto {
  if (typeof globalThis === "undefined" || !globalThis.crypto?.subtle) {
    throw new Error(
      "Web Crypto API (crypto.subtle) is unavailable in this environment."
    );
  }
  return globalThis.crypto.subtle;
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

export function generateEphemeralKey(byteLength = 32): string {
  return uint8ToBase64Url(randomBytes(byteLength));
}

export function uint8ToHex(bytes: Uint8Array, limit?: number): string {
  const slice = limit !== undefined ? bytes.subarray(0, limit) : bytes;
  return Array.from(slice, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

export function uint8ToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToUint8(str: string): Uint8Array {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4;
  const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = ensureWebCrypto();
  const keyMaterial = await subtle.importKey(
    "raw",
    textEncoder.encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt.buffer.slice(
        salt.byteOffset,
        salt.byteOffset + salt.byteLength
      ) as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usage
  );
}

/**
 * Encrypts UTF-8 plaintext using PBKDF2 (SHA-256, 250k rounds) + AES-256-GCM.
 * Packed format: [1B version=0x01][16B salt][12B IV][NB ciphertext+tag]
 */
export async function encryptPayload(
  plaintext: string,
  passphrase: string
): Promise<EncryptedBundle> {
  if (!passphrase) {
    throw new Error("Passphrase is required for AES-256-GCM encryption.");
  }
  const subtle = ensureWebCrypto();
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveAesGcmKey(passphrase, salt, ["encrypt"]);
  const plainBytes = textEncoder.encode(plaintext);

  const encryptedBuf = await subtle.encrypt(
    {
      name: "AES-GCM",
      iv: iv.buffer.slice(
        iv.byteOffset,
        iv.byteOffset + iv.byteLength
      ) as ArrayBuffer,
      tagLength: 128,
    },
    key,
    plainBytes
  );

  const ciphertext = new Uint8Array(encryptedBuf);
  const packed = new Uint8Array(1 + SALT_BYTES + IV_BYTES + ciphertext.length);
  packed[0] = AES_FORMAT_VERSION;
  packed.set(salt, 1);
  packed.set(iv, 1 + SALT_BYTES);
  packed.set(ciphertext, 1 + SALT_BYTES + IV_BYTES);

  return {
    version: AES_FORMAT_VERSION,
    salt,
    iv,
    ciphertext,
    packed,
    base64Url: uint8ToBase64Url(packed),
  };
}

/**
 * Decrypts a packed AES-256-GCM payload created by encryptPayload().
 */
export async function decryptPayload(
  packed: Uint8Array,
  passphrase: string
): Promise<string> {
  if (!passphrase) {
    throw new Error("Passphrase is required to decrypt this payload.");
  }
  const minLen = 1 + SALT_BYTES + IV_BYTES + 16; // 16-byte GCM auth tag minimum
  if (packed.length < minLen) {
    throw new Error("Encrypted payload is truncated or malformed.");
  }
  if (packed[0] !== AES_FORMAT_VERSION) {
    throw new Error(`Unsupported cipher version: 0x${packed[0].toString(16)}`);
  }

  const subtle = ensureWebCrypto();
  const salt = packed.subarray(1, 1 + SALT_BYTES);
  const iv = packed.subarray(1 + SALT_BYTES, 1 + SALT_BYTES + IV_BYTES);
  const ciphertext = packed.subarray(1 + SALT_BYTES + IV_BYTES);

  const key = await deriveAesGcmKey(passphrase, salt, ["decrypt"]);

  try {
    const plainBuf = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: iv.buffer.slice(
          iv.byteOffset,
          iv.byteOffset + iv.byteLength
        ) as ArrayBuffer,
        tagLength: 128,
      },
      key,
      ciphertext.buffer.slice(
        ciphertext.byteOffset,
        ciphertext.byteOffset + ciphertext.byteLength
      ) as ArrayBuffer
    );
    return textDecoder.decode(new Uint8Array(plainBuf));
  } catch {
    throw new Error(
      "AES-256-GCM authentication failed — invalid passphrase or corrupted ciphertext."
    );
  }
}

export async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const subtle = ensureWebCrypto();
  const digest = await subtle.digest(
    "SHA-256",
    data.buffer.slice(
      data.byteOffset,
      data.byteOffset + data.byteLength
    ) as ArrayBuffer
  );
  return new Uint8Array(digest);
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
