# GhostPixel — Steganography & Self-Destructing Media Vault

**GhostPixel** is a dual-layer covert communication and digital forensics web application built with **Next.js (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS**, the native **Web Crypto API**, and an **HTML5 Canvas `ImageData` Bitwise LSB Engine**.

It combines:
1. **Client-Side AES-256-GCM Authenticated Encryption** (`PBKDF2-HMAC-SHA256`, 250,000 iterations)
2. **Lossless PNG Least-Significant-Bit (LSB) RGB Pixel Injection** (`1-Bit` & `2-Bit` modes)
3. **Bit-Plane X-Ray Steganalysis Lab** (LSB amplifier + R/G/B parity & Shannon entropy telemetry)
4. **Burn-After-Reading Ephemeral Dead-Drop Vault** (`1-view` self-destructing ciphertext links)

---

## 1. LSB Steganography Math & Frame Layout

Every pixel in an HTML5 Canvas `ImageData` buffer consists of 4 bytes: `[R, G, B, A]`. GhostPixel injects bits **exclusively into the R, G, and B channels** and normalizes Alpha to `255` (compositing any transparent pixels onto `#030608`) prior to encoding so browser `canvas.toBlob(..., 'image/png')` never alters RGB values via premultiplied-alpha rounding.

### Carrier Capacity Formula
For an image of dimensions $W \times H$ and bit-depth $b \in \{1, 2\}$ bits per RGB channel:

$$\text{Total Usable Bytes} = \left\lfloor \frac{W \times H \times 3 \times b}{8} \right\rfloor - 24$$

For example, a `960 × 540` carrier (`518,400` pixels = `1,555,200` RGB channels):
- **1-Bit LSB ($b=1$):** `194,400 - 24 = 194,376` usable bytes (~190 KB) with a maximum channel delta of `±1 / 255` (`0.39%`).
- **2-Bit LSB ($b=2$):** `388,800 - 24 = 388,776` usable bytes (~380 KB) with a maximum channel delta of `±3 / 255` (`1.18%`).

### 24-Byte Deterministic Frame Header (`GHSTPX01`)
```
Offset   Length   Field
0..7     8 B      Magic signature: "GHSTPX01" (0x47 48 53 54 50 58 30 31)
8        1 B      Flags: bit 0 = AES-256-GCM encrypted (0|1), bit 1 = bitDepth (0=1-bit, 1=2-bit)
9..12    4 B      Payload byte length (uint32 big-endian)
13..16   4 B      Payload CRC-32 checksum (uint32 big-endian)
17..23   7 B      Truncated SHA-256 digest of payload (SHA-256(payload)[0..6])
24..     N B      Payload bytes (raw UTF-8 or packed AES-256-GCM ciphertext)
```

---

## 2. Client-Side Cryptography (`lib/crypto.ts`)

All encryption and decryption execute **100% locally in the browser** via `window.crypto.subtle`:
- **Key Derivation:** `PBKDF2` using `HMAC-SHA-256`, `250,000` iterations, and a fresh `128-bit` (`16-byte`) random salt per message.
- **Cipher:** `AES-256-GCM` with a fresh `96-bit` (`12-byte`) random IV and `128-bit` authentication tag.
- **Packed Ciphertext Format:** `[1B version=0x01][16B salt][12B IV][ciphertext + 16B GCM auth tag]`.

---

## 3. Distortion Verification (PSNR & MSE)

After injecting bits into `ImageData`, GhostPixel computes the exact **Mean Squared Error (MSE)** and **Peak Signal-to-Noise Ratio (PSNR)** across all RGB channels between the normalized original carrier $I$ and the stego image $K$:

$$\text{MSE} = \frac{1}{3WH} \sum_{i=1}^{W \cdot H} \sum_{c \in \{R,G,B\}} \left(I_{i,c} - K_{i,c}\right)^2$$

$$\text{PSNR} = 10 \cdot \log_{10}\left(\frac{255^2}{\text{MSE}}\right) \text{ dB}$$

For 1-bit LSB encoding on a `960 × 540` carrier, typical PSNR values exceed **51–65+ dB**, well above the human visual perception threshold (~38–40 dB).

---

## 4. Steganalysis Bit-Plane X-Ray (`lib/stego-engine.ts`)

The **Steganalysis Lab** inspects any carrier or stego image at the binary plane level:
- **Bit-Plane Amplification:** Extracts Bit `0` (LSB) or Bit `1` (2nd LSB) from `R`, `G`, and `B` channels and amplifies `0 → 0` (black) and `1 → 255` (Cyber Phosphor neon green/cyan or Raw RGB).
- **Channel Parity & Shannon Entropy:** Measures `0s vs 1s %`, binary bit entropy $H_1 = -p_0 \log_2 p_0 - p_1 \log_2 p_1$, and 8-bit LSB byte entropy $H_8 \in [0, 8]$ bits/byte.
- **Regional Anomaly Detection:** Compares top 12% row entropy against bottom 12% row entropy to expose sequential encrypted LSB bands (`Δ Entropy`).

---

## 5. Burn-After-Reading Dead-Drop Vault (`/vault/[id]`)

- **Endpoints:** `POST /api/vault/create` and `GET / HEAD /api/vault/[id]`.
- **Storage:** In-memory `Map` + local JSON persistence (`data/vault.json`). Stores **only** the AES-256-GCM ciphertext blob—never the passphrase or `#key=...` URL fragment.
- **1-View Incineration:** `GET /api/vault/[id]` atomically returns the ciphertext and deletes the entry from memory and `data/vault.json`. Any subsequent request or page refresh returns HTTP `410 Gone` (`[410 GONE — PAYLOAD INCINERATED FROM MEMORY]`).

---

## Running Locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.
