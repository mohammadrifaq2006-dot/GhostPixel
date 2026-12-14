import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export interface VaultRecord {
  id: string;
  ciphertext: string;
  createdAt: string;
  sizeBytes: number;
  hasUserPassphrase: boolean;
}

const VAULT_FILE = path.join(process.cwd(), "data", "vault.json");
const MAX_CIPHERTEXT_BYTES = 512 * 1024; // 512 KB cap

declare global {
  var __ghostpixelVaultMap: Map<string, VaultRecord> | undefined;
  var __ghostpixelVaultLoaded: boolean | undefined;
  var __ghostpixelVaultWriteQueue: Promise<void> | undefined;
}

function getStore(): Map<string, VaultRecord> {
  if (!globalThis.__ghostpixelVaultMap) {
    globalThis.__ghostpixelVaultMap = new Map<string, VaultRecord>();
  }
  return globalThis.__ghostpixelVaultMap;
}

async function ensureLoaded(): Promise<Map<string, VaultRecord>> {
  const store = getStore();
  if (globalThis.__ghostpixelVaultLoaded) {
    return store;
  }

  try {
    const raw = await fs.readFile(VAULT_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Record<string, VaultRecord>;
    if (parsed && typeof parsed === "object") {
      for (const [id, rec] of Object.entries(parsed)) {
        if (rec && typeof rec.ciphertext === "string") {
          store.set(id, rec);
        }
      }
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") {
      console.error("Failed to load vault.json:", err);
    }
  }

  globalThis.__ghostpixelVaultLoaded = true;
  return store;
}

async function persistStore(store: Map<string, VaultRecord>): Promise<void> {
  const writeOp = async () => {
    await fs.mkdir(path.dirname(VAULT_FILE), { recursive: true });
    const obj: Record<string, VaultRecord> = {};
    for (const [key, val] of store.entries()) {
      obj[key] = val;
    }
    await fs.writeFile(VAULT_FILE, JSON.stringify(obj, null, 2), "utf-8");
  };

  const prev = globalThis.__ghostpixelVaultWriteQueue ?? Promise.resolve();
  const next = prev.then(writeOp, writeOp);
  globalThis.__ghostpixelVaultWriteQueue = next;
  await next;
}

export async function createVaultRecord(
  ciphertext: string,
  hasUserPassphrase: boolean
): Promise<VaultRecord> {
  if (!ciphertext || typeof ciphertext !== "string") {
    throw new Error("Ciphertext payload is required.");
  }
  const sizeBytes = Buffer.byteLength(ciphertext, "utf8");
  if (sizeBytes > MAX_CIPHERTEXT_BYTES) {
    throw new Error("Ciphertext exceeds maximum allowed vault size (512 KB).");
  }

  const store = await ensureLoaded();
  const id = randomBytes(12).toString("base64url");
  const record: VaultRecord = {
    id,
    ciphertext,
    createdAt: new Date().toISOString(),
    sizeBytes,
    hasUserPassphrase: Boolean(hasUserPassphrase),
  };

  store.set(id, record);
  await persistStore(store);
  return record;
}

export async function peekVaultMetadata(id: string): Promise<{
  exists: boolean;
  createdAt?: string;
  sizeBytes?: number;
  hasUserPassphrase?: boolean;
}> {
  const store = await ensureLoaded();
  const rec = store.get(id);
  if (!rec) {
    return { exists: false };
  }
  return {
    exists: true,
    createdAt: rec.createdAt,
    sizeBytes: rec.sizeBytes,
    hasUserPassphrase: rec.hasUserPassphrase,
  };
}

/**
 * Atomically retrieves and permanently destroys a vault record (1-view self-destruct).
 */
export async function consumeVaultRecord(
  id: string
): Promise<VaultRecord | null> {
  const store = await ensureLoaded();
  const rec = store.get(id);
  if (!rec) {
    return null;
  }

  store.delete(id);
  await persistStore(store);
  return rec;
}
