'use client';

import React, { useEffect, useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { AdminShell } from '@/components/admin-shell';
import { PolicyCardsSkeleton } from '@/components/skeleton';
import { useMasterDataQuery, useUpdateSettingMutation } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';

export default function SettingsPage() {
  const { user, hasPermission } = useAuth();
  const masterQuery = useMasterDataQuery(Boolean(user));
  const updateSetting = useUpdateSettingMutation();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const canEdit = hasPermission('settings:write');

  useEffect(() => {
    if (!masterQuery.data?.settings) return;
    const map: Record<string, string> = {};
    for (const s of masterQuery.data.settings) {
      map[s.key] = JSON.stringify(s.value, null, 2);
    }
    setDrafts(map);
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
      await updateSetting.mutateAsync({ key, value: parsed });
      setStatusMsg(`Saved '${key}' and recorded an immutable audit log entry.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save policy');
    }
  }

  return (
    <AdminShell>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold text-ink-950">
            <Settings className="h-6 w-6 text-navy-900" />
            Platform Policy Settings
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Configure tier limits, IST business hours, dispatch weights, and ticket rules without
            redeploying.
          </p>
        </div>

        {statusMsg && (
          <div className="rounded-xl border border-tealBrand-500/30 bg-tealBrand-50 p-3 text-xs font-medium text-tealBrand-700">
            {statusMsg}
          </div>
        )}

        {masterQuery.isError && (
          <div className="rounded-xl border border-signalRed-500/30 bg-signalRed-50 p-3 text-xs font-medium text-signalRed-700">
            Unable to load policy settings: {masterQuery.error.message}
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          {!user || masterQuery.isPending ? (
            <PolicyCardsSkeleton count={4} />
          ) : (
            masterQuery.data?.settings.map((s) => (
              <div key={s.key} className="glass-panel flex flex-col gap-3 p-5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-mono text-sm font-bold text-navy-900">{s.key}</div>
                    <div className="text-xs text-ink-500">{s.description}</div>
                  </div>
                  <span className="rounded-md bg-navy-50 px-2 py-0.5 font-mono text-[11px] font-bold text-navy-900">
                    v{s.version}
                  </span>
                </div>
                <textarea
                  rows={7}
                  data-lenis-prevent
                  disabled={!canEdit}
                  value={drafts[s.key] ?? ''}
                  onChange={(e) => setDrafts((prev) => ({ ...prev, [s.key]: e.target.value }))}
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
