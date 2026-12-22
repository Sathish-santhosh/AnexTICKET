'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Dock, Monitor, Moon, PanelLeft, Save, Settings, SlidersHorizontal, Sun } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { PolicyCardsSkeleton } from '@/components/skeleton';
import { ThemePreference, useTheme } from '@/components/theme-provider';
import { useMasterDataQuery, useUpdateSettingMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { useAdminUiStore } from '@/lib/ui-store';

const THEME_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  previewBg: string;
  previewCard: string;
  previewBar: string;
}> = [
  {
    id: 'system',
    label: 'System (Auto)',
    desc: 'Automatically matches your browser / OS light or dark preference.',
    icon: Monitor,
    previewBg: 'linear-gradient(135deg, #F4F5FA 50%, #1A2035 50%)',
    previewCard: 'linear-gradient(135deg, #FFFFFF 50%, #232A42 50%)',
    previewBar: '#000066',
  },
  {
    id: 'light',
    label: 'Light Mode',
    desc: 'Crisp high-contrast daylight canvas (#F4F5FA) with Navy & Red accents.',
    icon: Sun,
    previewBg: '#F4F5FA',
    previewCard: '#FFFFFF',
    previewBar: '#000066',
  },
  {
    id: 'dark',
    label: 'Dark Mode',
    desc: 'Dim navy canvas (#1A2035) with soft blue accents for low-light operations desks.',
    icon: Moon,
    previewBg: '#1A2035',
    previewCard: '#232A42',
    previewBar: '#4A5BA8',
  },
];

export default function SettingsPage() {
  const { user, hasPermission } = useAuth();
  const { preference, resolved, setPreference } = useTheme();
  const { navLayout, setNavLayout } = useAdminUiStore();
  const masterQuery = useMasterDataQuery(Boolean(user));
  const updateSetting = useUpdateSettingMutation();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Keys edited but not saved yet: a refetch after saving one policy must not wipe the others.
  const dirtyRef = useRef(new Set<string>());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const canEdit = hasPermission('settings:write');

  useEffect(() => {
    if (!masterQuery.data?.settings) return;
    const map: Record<string, string> = {};
    for (const s of masterQuery.data.settings) {
      map[s.key] = JSON.stringify(s.value, null, 2);
    }
    setDrafts((prev) => {
      for (const key of dirtyRef.current) if (key in prev) map[key] = prev[key];
      return map;
    });
  }, [masterQuery.data]);

  async function saveSetting(key: string) {
    setStatusMsg(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(drafts[key]) as Record<string, unknown>;
    } catch {
      setStatusMsg('Invalid JSON payload — please fix syntax before saving.');
      return;
    }

    try {
      dirtyRef.current.delete(key);
      await updateSetting.mutateAsync({ key, value: parsed });
      setStatusMsg(`Saved '${key}' and recorded an immutable audit log entry.`);
    } catch (err) {
      dirtyRef.current.add(key);
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save policy');
    }
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight text-ink-950">
            <Settings className="h-6 w-6 text-navy-900 dark:text-royal-500" />
            Settings &amp; Appearance
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Customize your theme &amp; workspace layout, and manage configurable platform policies.
          </p>
        </div>

        {hasPermission('dashboard:admin_read') && user?.userType === 'ADMIN' && (
          <Link
            href="/settings/operations"
            className="at-card flex items-center gap-3 rounded-2xl p-4 transition hover:bg-navy-50"
          >
            <SlidersHorizontal className="h-5 w-5 text-navy-700" aria-hidden="true" />
            <span>
              <span className="block text-sm font-bold text-ink-950">Operations settings</span>
              <span className="block text-xs text-ink-500">SLA clocks, holidays, partner tiers, message templates, complaint and scorecard rules</span>
            </span>
          </Link>
        )}

        {/* Appearance Section — available to all authenticated users */}
        <section className="at-card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
            <div>
              <h2 className="text-base font-bold text-ink-950">Appearance</h2>
              <p className="mt-0.5 text-xs text-ink-500">
                Follows your browser theme by default. Choose Light, Dark, or Auto — saved for this
                device.
              </p>
            </div>
            <span className="chip-teal rounded-full px-3 py-1 text-xs font-bold capitalize">
              Active: {resolved} {preference === 'system' ? '(browser)' : ''}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = preference === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPreference(opt.id)}
                  className={`group flex flex-col rounded-2xl border p-3.5 text-left transition-all duration-200 active:scale-[0.98] ${
                    active
                      ? 'border-royal-700 bg-navy-50 ring-2 ring-royal-700/25'
                      : 'border-line bg-canvas-well hover:border-navy-100'
                  }`}
                >
                  {/* Mini live UI preview */}
                  <div
                    className="relative mb-3 h-24 w-full overflow-hidden rounded-xl border border-line"
                    style={{ background: opt.previewBg }}
                  >
                    <div
                      className="absolute inset-x-3 bottom-0 top-3 rounded-t-lg border border-b-0 border-black/10 p-2"
                      style={{ background: opt.previewCard }}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-8 rounded-full"
                          style={{ background: opt.previewBar }}
                        />
                        <span className="h-2.5 w-3 rounded-full bg-brandRed" />
                        <span className="h-2.5 w-5 rounded-full bg-tealBrand" />
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-1.5">
                        <div className="h-8 rounded bg-navy-900/10 dark:bg-white/10" />
                        <div className="h-8 rounded bg-navy-900/10 dark:bg-white/10" />
                        <div className="h-8 rounded bg-navy-900/10 dark:bg-white/10" />
                      </div>
                    </div>
                    {active && (
                      <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-brandRed text-white shadow">
                        <Check className="h-3 w-3 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-sm font-bold text-ink-950">
                    <Icon className="h-4 w-4 text-royal-700" />
                    {opt.label}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-ink-500">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div>
              <div className="text-sm font-bold text-ink-950">Navigation Layout</div>
              <div className="text-xs text-ink-500">
                Switch between the classic left rail sidebar and floating bottom dock.
              </div>
            </div>
            <div className="inline-flex rounded-xl border border-line bg-canvas-well p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setNavLayout('sidebar')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                  navLayout === 'sidebar'
                    ? 'bg-navy-900 text-white shadow-royal'
                    : 'text-ink-500 hover:text-ink-950'
                }`}
              >
                <PanelLeft className="h-3.5 w-3.5" /> Sidebar Rail
              </button>
              <button
                type="button"
                onClick={() => setNavLayout('dock')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition ${
                  navLayout === 'dock'
                    ? 'bg-navy-900 text-white shadow-royal'
                    : 'text-ink-500 hover:text-ink-950'
                }`}
              >
                <Dock className="h-3.5 w-3.5" /> Floating Dock
              </button>
            </div>
          </div>
        </section>

        {/* Policy Settings */}
        <div className="pt-2">
          <h2 className="text-lg font-bold tracking-tight text-ink-950">
            Platform Policy Configuration
          </h2>
          <p className="mt-0.5 text-xs text-ink-500">
            Configure tier limits, IST business hours, dispatch weights, and ticket rules without
            redeploying.
          </p>
        </div>

        {statusMsg && (
          <div className="rounded-xl border border-tealBrand-500/30 bg-tealBrand-50 p-3 text-xs font-semibold text-tealBrand-700">
            {statusMsg}
          </div>
        )}

        {masterQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-semibold text-signalRed-600">
            Unable to load policy settings: {masterQuery.error.message}
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {!user || masterQuery.isPending ? (
            <PolicyCardsSkeleton count={4} />
          ) : (
            masterQuery.data?.settings.map((s) => (
              <div key={s.key} className="at-card flex flex-col gap-3 p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-sm font-bold text-royal-700">{s.key}</div>
                    <div className="text-xs text-ink-500">{s.description}</div>
                  </div>
                  <span className="chip-navy rounded-md px-2 py-0.5 font-mono text-[11px] font-bold">
                    v{s.version}
                  </span>
                </div>
                <textarea
                  rows={7}
                  data-lenis-prevent
                  disabled={!canEdit}
                  value={drafts[s.key] ?? ''}
                  onChange={(e) => {
                    dirtyRef.current.add(s.key);
                    setDrafts((prev) => ({ ...prev, [s.key]: e.target.value }));
                  }}
                  className="input-light font-mono text-xs"
                />
                {canEdit && (
                  <div className="flex justify-end">
                    <button
                      onClick={() => void saveSetting(s.key)}
                      disabled={updateSetting.isPending}
                      className="btn-royal"
                    >
                      <Save className="h-3.5 w-3.5" /> Save Policy
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </AdminShell>
  );
}
