import { Suspense } from "react";
import { connection } from "next/server";
import VaultViewer from "@/components/VaultViewer";
import { peekVaultMetadata } from "@/lib/vault-store";

async function VaultLoader({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;
  const meta = await peekVaultMetadata(id);

  return (
    <VaultViewer
      id={id}
      initialExists={meta.exists}
      createdAt={meta.createdAt}
      sizeBytes={meta.sizeBytes}
      hasUserPassphrase={meta.hasUserPassphrase}
    />
  );
}

export default function VaultPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#030608] flex items-center justify-center font-mono text-xs text-cyan-300">
          VERIFYING DEAD-DROP VAULT STATUS...
        </div>
      }
    >
      <VaultLoader params={params} />
    </Suspense>
  );
}
