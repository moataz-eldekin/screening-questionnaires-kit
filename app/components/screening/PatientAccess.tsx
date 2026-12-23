"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { asAppError, postJson } from "@/lib/client";

/** Opens the patient screen, here or on another device in the clinic. */
export function PatientAccess({ id, path, canWrite, started }: { id: string; path: string; canWrite: boolean; started: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);

  async function handOver() {
    try {
      // Log out first, so the patient cannot reach the staff pages on this device.
      await fetch("/api/auth/logout", { method: "POST", redirect: "manual" });
      window.location.assign(path);
    } catch (err) {
      setError(asAppError(err).message);
    }
  }
  async function end() {
    try {
      await postJson(`/api/screenings/${id}/stop`, {});
      router.refresh();
    } catch (err) {
      setError(asAppError(err).message);
    }
  }
  if (!canWrite) return null;
  return (
    <section className="flex flex-col gap-4 rounded-[16px] bg-cream p-6 md:p-8">
      <h2 className="text-[20px] font-medium">{started ? "The patient is answering" : "Hand over the patient screen"}</h2>
      <p className="max-w-3xl">
        Stay close to the patient while they answer. This app alerts nobody by itself and must not be used unattended. The address works for 24 hours, on any device that can reach this app, and closes when the questions end. If the patient stops halfway, open it again and it goes on from the same question.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={handOver}>Log me out and open it here</Button>
        <a href={path} target="_blank" rel="noreferrer" className="rounded-full border border-fog bg-paper px-5 py-[11px] font-medium">
          Open in a new tab
        </a>
        <CopyButton text={typeof window === "undefined" ? path : `${window.location.origin}${path}`} label="Copy the address" />
        <span className="flex-1" />
        {sure ? (
          <>
            <span className="text-[14px]">End it now? Open questions stay unanswered.</span>
            <Button variant="secondary" size="sm" onClick={end}>
              End it
            </Button>
          </>
        ) : (
          <Button variant="ghost" onClick={() => setSure(true)}>
            End the questions
          </Button>
        )}
      </div>
      {error ? <p role="alert" className="font-medium">{error}</p> : null}
    </section>
  );
}
