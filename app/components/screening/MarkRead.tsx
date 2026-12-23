"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { asAppError, postJson } from "@/lib/client";

export function MarkRead({ id, texts }: { id: string; texts: Array<{ id: string; text: string }> }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function mark() {
    setBusy(true);
    setError("");
    try {
      await postJson(`/api/screenings/${id}/read`, { texts });
      router.refresh();
    } catch (err) {
      setError(asAppError(err).message);
      setBusy(false);
      router.refresh();
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" size="sm" disabled={busy} onClick={mark}>
        I have read all of this
      </Button>
      <span className="text-[14px] text-graphite">Also the earlier words under each text. Needed before you can sign. It does not close a flag.</span>
      {error ? <span role="alert" className="font-medium">{error}</span> : null}
    </div>
  );
}
