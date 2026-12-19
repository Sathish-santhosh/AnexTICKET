'use client';

import React, { useEffect, useState } from 'react';
import { Check, Copy, MessageSquareCode, X } from 'lucide-react';

export interface OtpToastPayload {
  id: number;
  otp: string;
  maskedPhone: string;
}

interface OtpToastProps {
  toast: OtpToastPayload | null;
  onDismiss: () => void;
  durationMs?: number;
}

export function OtpToast({ toast, onDismiss, durationMs = 20_000 }: OtpToastProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss, durationMs]);

  if (!toast) return null;

  async function handleCopy() {
    if (!toast) return;
    try {
      await navigator.clipboard.writeText(toast.otp);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable on non-HTTPS contexts
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 top-4 z-[100] w-[calc(100vw-2rem)] max-w-sm animate-fade-up overflow-hidden rounded-2xl border border-signalGreen-600/25 bg-canvas-card shadow-panel"
    >
      <div className="flex items-start gap-3 p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-signalGreen-600 to-tealBrand-600 text-white shadow-soft">
          <MessageSquareCode className="h-5 w-5" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink-950">
              Your OTP Code
              <span className="rounded-full bg-signalGreen-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-signalGreen-700">
                Dev Mode
              </span>
            </span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss OTP notification"
              className="rounded-lg p-1 text-ink-400 transition hover:bg-canvas-well hover:text-ink-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="mt-0.5 text-[11px] text-ink-500">
            Generated for <span className="font-mono font-medium text-ink-700">{toast.maskedPhone}</span>
          </p>

          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-line-soft bg-canvas-well px-3 py-2">
            <span className="select-all font-mono text-xl font-bold tracking-[0.28em] text-navy-900">
              {toast.otp}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-canvas-card px-2.5 py-1 text-[11px] font-semibold text-ink-900 transition hover:border-navy-900/30 hover:text-navy-900"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-signalGreen-600" /> Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" /> Copy
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="h-1 w-full bg-canvas-well">
        <div
          key={toast.id}
          className="h-full origin-left bg-gradient-to-r from-signalGreen-600 to-tealBrand-500"
          style={{
            animation: `otp-toast-shrink ${durationMs}ms linear forwards`,
          }}
        />
      </div>
    </div>
  );
}
