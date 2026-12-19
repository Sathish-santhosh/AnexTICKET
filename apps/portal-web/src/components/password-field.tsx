'use client';

import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  id: string;
  label: string;
  error?: string;
  showStrength?: boolean;
  strengthValue?: string;
  rightSlot?: React.ReactNode;
}

function getPasswordStrength(value: string): { score: number; label: string; color: string } {
  let score = 0;
  if (value.length >= 8) score++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  if (score <= 1) return { score, label: 'Weak', color: 'bg-signalRed-500' };
  if (score === 2) return { score, label: 'Fair', color: 'bg-coral-500' };
  if (score === 3) return { score, label: 'Good', color: 'bg-tealBrand-500' };
  return { score, label: 'Strong', color: 'bg-signalGreen-600' };
}

export const PasswordField = React.forwardRef<HTMLInputElement, PasswordFieldProps>(
  function PasswordField(
    { id, label, error, showStrength, strengthValue = '', rightSlot, className = '', ...props },
    ref,
  ) {
    const [visible, setVisible] = useState(false);
    const strength = showStrength ? getPasswordStrength(strengthValue) : null;

    return (
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor={id} className="text-xs font-semibold text-ink-900">
            {label}
          </label>
          {rightSlot}
        </div>
        <div className="relative">
          <input
            ref={ref}
            id={id}
            type={visible ? 'text' : 'password'}
            className={`input-light pr-10 ${className}`}
            {...props}
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-500 transition hover:bg-canvas-muted hover:text-navy-900"
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {strength && strengthValue.length > 0 && (
          <div className="mt-2 space-y-1">
            <div className="grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((lvl) => (
                <div
                  key={lvl}
                  className={`h-1 rounded-full transition-colors ${
                    lvl <= strength.score ? strength.color : 'bg-line-soft'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-500">
              <span>Use upper, lower, digit &amp; symbol</span>
              <span className="font-semibold text-ink-700">{strength.label}</span>
            </div>
          </div>
        )}
        {error && <p className="mt-1 text-[11px] font-medium text-signalRed-600">{error}</p>}
      </div>
    );
  },
);
