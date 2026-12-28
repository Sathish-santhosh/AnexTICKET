'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Save, Settings, SlidersHorizontal } from 'lucide-react';
import {
  ACCOUNT_SECTIONS,
  AccountSettingsSections,
  PLATFORM_SECTION,
  SettingsNav,
} from '@/components/account-settings';
import { AdminShell } from '@/components/admin-shell';
import { PolicyCardsSkeleton } from '@/components/skeleton';
import { useMasterDataQuery, useUpdateSettingMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

export default function SettingsPage() {
  const { user, hasPermission } = useAuth();
  const masterQuery = useMasterDataQuery(Boolean(user));
  const updateSetting = useUpdateSettingMutation();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Keys edited but not saved yet: a refetch after saving one policy must not wipe the others.
  const dirtyRef = useRef(new Set<string>());
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const canEdit = hasPermission('settings:write');
  const canOps = hasPermission('dashboard:admin_read') && user?.userType === 'ADMIN';
  const sections = useMemo(() => [...ACCOUNT_SECTIONS, PLATFORM_SECTION], []);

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
      setStatusMsg({ ok: false, text: `'${key}' is not valid JSON — fix the syntax before saving.` });
      return;
    }

    try {
      dirtyRef.current.delete(key);
      await updateSetting.mutateAsync({ key, value: parsed });
      setStatusMsg({ ok: true, text: `Saved '${key}' and recorded an immutable audit log entry.` });
    } catch (err) {
      dirtyRef.current.add(key);
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to save policy' });
    }
  }

  return (
    <AdminShell>
      <div className="space-y-5">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight text-ink-950">
            <Settings className="h-6 w-6 text-navy-900 dark:text-royal-500" />
            Settings
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Your profile, password, alerts and display — plus the platform policies you are allowed to manage.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <SettingsNav sections={sections} />

          <div className="min-w-0 space-y-5">
            <AccountSettingsSections scope="ADMIN" />

            <section id="platform" aria-labelledby="platform-title" className="scroll-mt-24 space-y-4">
              <div className="at-card p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
                    <SlidersHorizontal className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 id="platform-title" className="text-base font-bold text-ink-950">
                      Platform policies
                    </h2>
                    <p className="text-xs text-ink-500">
                      Tier limits, IST business hours, dispatch weights and ticket rules — applied without a redeploy.
                      {!canEdit && ' You have read-only access.'}
                    </p>
                  </div>
                </div>
                {canOps && (
                  <Link
                    href="/settings/operations"
                    className="mt-4 flex items-center gap-3 rounded-xl border border-line p-3.5 transition hover:bg-navy-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-ink-950">Operations settings</span>
                      <span className="block text-xs text-ink-500">
                        SLA clocks, holidays, partner tiers, message templates, complaint and scorecard rules
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" />
                  </Link>
                )}
              </div>

              {statusMsg && (
                <div
                  role="status"
                  className={`rounded-xl border p-3 text-xs font-semibold ${
                    statusMsg.ok
                      ? 'border-tealBrand-500/30 bg-tealBrand-50 text-tealBrand-700'
                      : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-600'
                  }`}
                >
                  {statusMsg.text}
                </div>
              )}

              {masterQuery.isError && (
                <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-semibold text-signalRed-600">
                  Unable to load policy settings: {masterQuery.error.message}
                </div>
              )}

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                {!user || masterQuery.isPending ? (
                  <PolicyCardsSkeleton count={4} />
                ) : (
                  masterQuery.data?.settings.map((s) => (
                    <div key={s.key} className="at-card flex min-w-0 flex-col gap-3 p-5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-mono text-sm font-bold text-royal-700">{s.key}</div>
                          <div className="text-xs text-ink-500">{s.description}</div>
                        </div>
                        <span className="chip-navy shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold">
                          v{s.version}
                        </span>
                      </div>
                      <textarea
                        rows={7}
                        data-lenis-prevent
                        disabled={!canEdit}
                        aria-label={`${s.key} policy JSON`}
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
                            type="button"
                            onClick={() => void saveSetting(s.key)}
                            disabled={updateSetting.isPending}
                            className="btn-royal"
                          >
                            <Save className="h-3.5 w-3.5" /> Save policy
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
