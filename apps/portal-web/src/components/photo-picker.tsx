'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { TICKET_PHOTO_MAX_BYTES, TICKET_PHOTO_MAX_COUNT, TICKET_PHOTO_MIME_TYPES } from '@anexticket/shared';

const ACCEPT = TICKET_PHOTO_MIME_TYPES.join(',');

/** Validates files against the request photo rules; returns the accepted files and a message for the rest. */
export function filterPhotos(files: File[], alreadyCount: number): { accepted: File[]; problem: string | null } {
  const room = Math.max(0, TICKET_PHOTO_MAX_COUNT - alreadyCount);
  const accepted: File[] = [];
  let problem: string | null = null;
  for (const f of files) {
    if (!(TICKET_PHOTO_MIME_TYPES as readonly string[]).includes(f.type)) {
      problem = `${f.name}: only JPG, PNG or WebP photos`;
      continue;
    }
    if (f.size > TICKET_PHOTO_MAX_BYTES) {
      problem = `${f.name}: photos must be 10 MB or smaller`;
      continue;
    }
    if (accepted.length >= room) {
      problem = `Up to ${TICKET_PHOTO_MAX_COUNT} photos per request`;
      break;
    }
    accepted.push(f);
  }
  return { accepted, problem };
}

/** Choose up to 5 photos with previews (files are uploaded by the caller). */
export function PhotoPicker({
  files,
  onChange,
  existingCount = 0,
  disabled = false,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  existingCount?: number;
  disabled?: boolean;
}) {
  const inputId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const previews = useMemo(() => files.map((f) => ({ file: f, url: URL.createObjectURL(f) })), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  const canAdd = existingCount + files.length < TICKET_PHOTO_MAX_COUNT;

  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        {previews.map((p, i) => (
          <div key={`${p.file.name}-${i}`} className="relative h-20 w-20 overflow-hidden rounded-xl border border-line bg-canvas-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt={p.file.name} className="h-full w-full object-cover" />
            {!disabled && (
              <button
                type="button"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-ink-950/70 text-white"
                aria-label={`Remove ${p.file.name}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {canAdd && !disabled && (
          <label
            htmlFor={inputId}
            className="flex h-20 w-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-navy-100 bg-navy-50/60 text-[11px] font-semibold text-navy-900 transition hover:bg-navy-50 focus-within:ring-2 focus-within:ring-navy-500"
          >
            <ImagePlus className="h-5 w-5" />
            Add photo
            <input
              id={inputId}
              type="file"
              accept={ACCEPT}
              multiple
              className="sr-only"
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? []);
                e.target.value = '';
                const { accepted, problem: p } = filterPhotos(picked, existingCount + files.length);
                setProblem(p);
                if (accepted.length) onChange([...files, ...accepted]);
              }}
            />
          </label>
        )}
      </div>
      <p className={`mt-2 text-[11px] ${problem ? 'font-semibold text-signalRed-700' : 'text-ink-500'}`}>
        {problem ?? `JPG, PNG or WebP · up to ${TICKET_PHOTO_MAX_COUNT} photos · 10 MB each`}
      </p>
    </div>
  );
}
