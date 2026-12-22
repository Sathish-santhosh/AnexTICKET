'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import {
  COUNTRIES,
  CountryDialOption,
  DEFAULT_COUNTRY,
  parseE164ToCountryAndNational,
} from '@anexticket/shared';

type FlagComponent = React.ComponentType<{ className?: string; title?: string }>;
type FlagMap = Record<string, FlagComponent | undefined>;

// ~250 SVG flag components: load them as a separate async chunk (once, shared by every
// phone input) so they do not block first paint of login / sites. The ISO box shows meanwhile.
let flagMapCache: FlagMap | null = null;
let flagMapPromise: Promise<FlagMap> | null = null;
function loadFlagMap(): Promise<FlagMap> {
  flagMapPromise ??= import('country-flag-icons/react/3x2').then((m) => {
    flagMapCache = m as unknown as FlagMap;
    return flagMapCache;
  });
  return flagMapPromise;
}

function useFlagMap(): FlagMap | null {
  const [map, setMap] = useState<FlagMap | null>(flagMapCache);
  useEffect(() => {
    if (map) return;
    let alive = true;
    void loadFlagMap().then((m) => {
      if (alive) setMap(m);
    });
    return () => {
      alive = false;
    };
  }, [map]);
  return map;
}

function CountryFlag({ iso2, name }: { iso2: string; name: string }) {
  const flags = useFlagMap();
  const Flag = flags?.[iso2];
  if (!Flag) {
    return (
      <span className="inline-flex h-[14px] w-5 shrink-0 items-center justify-center rounded-[2px] border border-line bg-canvas-well text-[8px] font-bold text-ink-700">
        {iso2}
      </span>
    );
  }
  return (
    <Flag
      title={name}
      className="h-[14px] w-5 shrink-0 rounded-[2px] shadow-[0_0_0_0.5px_rgba(15,23,42,0.18)]"
    />
  );
}

export interface PhoneInputProps {
  id: string;
  value: string;
  onChange: (e164: string) => void;
  onBlur?: () => void;
  label?: string;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  rightSlot?: React.ReactNode;
}

export function PhoneInput({
  id,
  value,
  onChange,
  onBlur,
  label,
  placeholder,
  error,
  disabled,
  rightSlot,
}: PhoneInputProps) {
  const [country, setCountry] = useState<CountryDialOption>(() =>
    value ? parseE164ToCountryAndNational(value).country : DEFAULT_COUNTRY,
  );
  const [national, setNational] = useState<string>(() =>
    value ? parseE164ToCountryAndNational(value).nationalNumber : '',
  );
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keep internal state synced when form resets or tab switches overwrite value externally
  useEffect(() => {
    const currentComposed = national ? `${country.dialCode}${national}` : '';
    if (value !== currentComposed) {
      if (!value) {
        setNational('');
      } else {
        const parsed = parseE164ToCountryAndNational(value);
        setCountry(parsed.country);
        setNational(parsed.nationalNumber);
      }
    }
    // Intentionally sync only when external `value` changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 10);

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COUNTRIES;
    const qDigits = q.replace(/\D/g, '');
    return COUNTRIES.filter((item) => {
      if (item.name.toLowerCase().includes(q)) return true;
      if (item.iso2.toLowerCase().includes(q)) return true;
      if (item.dialCode.toLowerCase().includes(q)) return true;
      if (qDigits && item.dialCode.replace('+', '').includes(qDigits)) return true;
      return false;
    });
  }, [query]);

  function selectCountry(next: CountryDialOption) {
    setCountry(next);
    setOpen(false);
    setQuery('');
    onChange(national ? `${next.dialCode}${national}` : '');
  }

  function handleNumberChange(rawInput: string) {
    const trimmed = rawInput.trim();
    if (trimmed.startsWith('+')) {
      const parsed = parseE164ToCountryAndNational(trimmed);
      setCountry(parsed.country);
      const maxLen = parsed.country.iso2 === 'IN' ? 10 : 15;
      const digits = parsed.nationalNumber.slice(0, maxLen);
      setNational(digits);
      onChange(digits ? `${parsed.country.dialCode}${digits}` : '');
      return;
    }

    const maxLen = country.iso2 === 'IN' ? 10 : 15;
    const digits = rawInput.replace(/\D/g, '').slice(0, maxLen);
    setNational(digits);
    onChange(digits ? `${country.dialCode}${digits}` : '');
  }

  const effectivePlaceholder = placeholder ?? (country.iso2 === 'IN' ? '9876543210' : 'Mobile number');

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-ink-900">
          {label}
        </label>
      )}

      <div className="flex items-stretch gap-2">
        <div
          className={`flex min-w-0 flex-1 items-center rounded-xl border bg-canvas-well transition ${
            error
              ? 'border-signalRed-500/60 focus-within:border-signalRed-600 focus-within:ring-2 focus-within:ring-signalRed-500/15'
              : 'border-line focus-within:border-navy-900 focus-within:bg-canvas-card focus-within:ring-2 focus-within:ring-navy-900/10'
          } ${disabled ? 'opacity-60' : ''}`}
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen((prev) => !prev)}
            aria-label={`Selected country ${country.name} ${country.dialCode}. Change country code`}
            aria-expanded={open}
            aria-haspopup="listbox"
            className="flex shrink-0 items-center gap-1.5 rounded-l-xl border-r border-line-soft px-2.5 py-2.5 text-xs font-semibold text-ink-900 transition hover:bg-canvas-card focus:outline-none"
          >
            <CountryFlag iso2={country.iso2} name={country.name} />
            <span className="font-mono text-xs text-ink-900">{country.dialCode}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-ink-500 transition-transform duration-200 ${
                open ? 'rotate-180 text-navy-900' : ''
              }`}
            />
          </button>

          <input
            id={id}
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            disabled={disabled}
            value={national}
            onChange={(e) => handleNumberChange(e.target.value)}
            onBlur={onBlur}
            placeholder={effectivePlaceholder}
            className="min-w-0 flex-1 bg-transparent px-3 py-2.5 font-mono text-sm text-ink-950 placeholder:text-ink-400 focus:outline-none"
          />
        </div>

        {rightSlot}
      </div>

      {open && (
        <div
          role="listbox"
          aria-label="Select country code"
          className="absolute left-0 right-0 z-50 mt-1.5 animate-fade-up overflow-hidden rounded-xl border border-line bg-canvas-card shadow-panel"
        >
          <div className="border-b border-line-soft bg-canvas-well/60 p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredCountries.length > 0) {
                    e.preventDefault();
                    selectCountry(filteredCountries[0]);
                  }
                }}
                placeholder="Search country, ISO, or code (e.g. India, +971)"
                className="w-full rounded-lg border border-line bg-canvas-card py-1.5 pl-8 pr-3 text-xs text-ink-950 placeholder:text-ink-400 focus:border-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-900/10"
              />
            </div>
          </div>

          <ul
            data-lenis-prevent
            className="max-h-60 overflow-y-auto overscroll-contain py-1"
          >
            {filteredCountries.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-ink-500">
                No matching countries found
              </li>
            ) : (
              filteredCountries.map((item) => {
                const isSelected = item.iso2 === country.iso2;
                return (
                  <li key={item.iso2}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => selectCountry(item)}
                      className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition ${
                        isSelected
                          ? 'bg-navy-50 font-semibold text-navy-900'
                          : 'text-ink-800 hover:bg-canvas-well'
                      }`}
                    >
                      <CountryFlag iso2={item.iso2} name={item.name} />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      <span className="rounded bg-canvas-well px-1.5 py-0.5 text-[10px] font-medium text-ink-500">
                        {item.iso2}
                      </span>
                      <span className="w-11 text-right font-mono text-[11px] font-semibold text-ink-700">
                        {item.dialCode}
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-navy-900" />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}

      {error && <p className="mt-1 text-[11px] font-medium text-signalRed-600">{error}</p>}
    </div>
  );
}
