import { NextResponse } from "next/server";
import { consumeVaultRecord, peekVaultMetadata } from "@/lib/vault-store";

export async function HEAD(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const meta = await peekVaultMetadata(id);
  if (!meta.exists) {
    return new NextResponse(null, { status: 410 });
  }
  return new NextResponse(null, {
    status: 200,
    headers: {
      "X-Vault-Status": "ARMED",
      "X-Vault-Passphrase-Mode": meta.hasUserPassphrase ? "user" : "fragment",
    },
  });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!id || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
    return NextResponse.json(
      { error: "[410 GONE — PAYLOAD INCINERATED FROM MEMORY]" },
      { status: 410 }
    );
  }

  const record = await consumeVaultRecord(id);
  if (!record) {
    return NextResponse.json(
      {
        incinerated: true,
        error: "[410 GONE — PAYLOAD INCINERATED FROM MEMORY]",
      },
      { status: 410 }
    );
  }

  return NextResponse.json(
    {
      id: record.id,
      ciphertext: record.ciphertext,
      createdAt: record.createdAt,
      sizeBytes: record.sizeBytes,
      hasUserPassphrase: record.hasUserPassphrase,
      incinerated: true,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
