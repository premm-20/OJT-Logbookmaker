"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, Loader2, LockKeyhole } from "lucide-react";
import BrandMark from "@/components/brand-mark";

export default function PinPage() {
  return (
    <Suspense fallback={null}>
      <PinForm />
    </Suspense>
  );
}

/** Only same-site paths, so the PIN screen can't send anyone elsewhere. */
function safeNext(next: string | null): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

function PinForm() {
  const searchParams = useSearchParams();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pin) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(result.error || "Wrong PIN.");
        setPin("");
        return;
      }
      // Full page load, so the server sees the new cookie.
      window.location.replace(safeNext(searchParams.get("next")));
    } catch {
      setError("Couldn't check the PIN. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-surface-50 px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-6 rounded-3xl bg-white p-8 shadow-sm ring-1 ring-surface-200">
        <div className="flex justify-center">
          <BrandMark />
        </div>
        <div className="space-y-1.5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-50 text-primary-700">
            <LockKeyhole className="h-6 w-6" aria-hidden />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-surface-950">Enter PIN</h1>
          <p className="text-sm text-surface-600">This site is private. Enter the PIN to continue.</p>
        </div>

        <div>
          <label htmlFor="site-pin" className="sr-only">PIN</label>
          <input
            id="site-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={12}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
            className="w-full rounded-xl border border-surface-300 bg-white px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] text-surface-900 placeholder:text-surface-300 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
          />
        </div>

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 px-3.5 py-3 text-sm font-medium text-[oklch(0.45_0.16_25)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !pin}
          className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary-700 text-sm font-semibold text-white hover:bg-primary-800 disabled:cursor-default disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          Unlock
        </button>
      </form>
    </main>
  );
}
