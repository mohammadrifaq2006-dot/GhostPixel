import { NextResponse } from "next/server";
import { createVaultRecord } from "@/lib/vault-store";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      ciphertext?: unknown;
      hasUserPassphrase?: unknown;
    };

    if (
      typeof body?.ciphertext !== "string" ||
      body.ciphertext.trim().length < 16
    ) {
      return NextResponse.json(
        { error: "Valid AES-256-GCM ciphertext blob is required." },
        { status: 400 }
      );
    }

    const record = await createVaultRecord(
      body.ciphertext.trim(),
      Boolean(body.hasUserPassphrase)
    );

    return NextResponse.json(
      {
        id: record.id,
        createdAt: record.createdAt,
        sizeBytes: record.sizeBytes,
        hasUserPassphrase: record.hasUserPassphrase,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to create dead-drop vault.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
