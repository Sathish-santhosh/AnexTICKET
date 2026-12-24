'use client';

import React, { useMemo, useState } from 'react';
import { FileUp, Plus, Search, Users, Wrench } from 'lucide-react';
import { engineerDocumentTypes, SUPPORT_SERVICE_CATEGORIES } from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { EngineerPerformanceTable, Notice, PartnerPageHeader, StatTile } from '@/components/partner-desk-ui';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { Skeleton } from '@/components/skeleton';
import {
  partnerUploadEngineerDocument,
  usePartnerCreateEngineerMutation,
  usePartnerSelfDossierQuery,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { usePartnerDashboardQuery } from '@/lib/partner-self-hooks';
import { useQueryClient } from '@tanstack/react-query';

type EngFilter = 'ALL' | 'VERIFIED' | 'PENDING' | 'BUSY' | 'INACTIVE';
const FILTER_LABELS: Record<EngFilter, string> = {
  ALL: 'All',
  VERIFIED: 'Verified',
  PENDING: 'Pending verification',
  BUSY: 'On a job',
  INACTIVE: 'Inactive',
};

export default function PartnerEngineersPage() {
  const { user, hasPermission } = useAuth();
  const isPartner = Boolean(user && user.userType === 'PARTNER_USER');
  const canManage = isPartner && hasPermission('engineer:manage_own_partner');
  const qc = useQueryClient();

  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dash = usePartnerDashboardQuery(isPartner && hasPermission('dashboard:partner_read'));
  const createEngineer = usePartnerCreateEngineerMutation();
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<EngFilter>('ALL');

  // Add engineer form
  const [engName, setEngName] = useState('');
  const [engPhone, setEngPhone] = useState('+91');
  const [engEmail, setEngEmail] = useState('');
  const [engPassword, setEngPassword] = useState('');
  const [engEmpCode, setEngEmpCode] = useState('');
  const [engAadhaarLast4, setEngAadhaarLast4] = useState('');
  const [engSkills, setEngSkills] = useState<string[]>(['CCTV']);

  // Engineer doc upload
  const [engDocTarget, setEngDocTarget] = useState('');
  const [engDocType, setEngDocType] = useState<string>('ID_CARD');
  const [engDocFile, setEngDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const dossier = dossierQuery.data;
  const d = dash.data;
  const docsCount = useMemo(() => new Map(dossier?.engineers.map((e) => [e.id, e.documentsCount]) ?? []), [dossier]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (d?.engineerRows ?? []).filter((e) => {
      if (needle && !`${e.fullName} ${e.anexEngineerId} ${e.phone}`.toLowerCase().includes(needle)) return false;
      if (filter === 'VERIFIED') return e.isActive && e.verificationStatus === 'VERIFIED';
      if (filter === 'PENDING') return e.verificationStatus === 'PENDING';
      if (filter === 'BUSY') return e.activeJobs > 0;
      if (filter === 'INACTIVE') return !e.isActive || e.verificationStatus === 'SUSPENDED' || e.verificationStatus === 'REJECTED';
      return true;
    });
  }, [d, q, filter]);

  async function handleCreateEngineer(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const eng = await createEngineer.mutateAsync({
        fullName: engName.trim(),
        phone: engPhone,
        email: engEmail.trim() || undefined,
        password: engPassword || undefined,
        employeeCode: engEmpCode.trim() || undefined,
        aadhaarLast4: engAadhaarLast4.trim() || undefined,
        skills: engSkills,
      });
      void qc.invalidateQueries({ queryKey: ['partner', 'me', 'dashboard'] });
      setBanner({
        kind: 'ok',
        text: `Added "${eng.fullName}" (${eng.anexEngineerId}). Upload their ID documents below; AnexSECURE verifies them before they get jobs.`,
      });
      setEngName('');
      setEngPhone('+91');
      setEngEmail('');
      setEngPassword('');
      setEngEmpCode('');
      setEngAadhaarLast4('');
      setEngDocTarget(eng.id);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to add engineer' });
    }
  }

  async function handleUploadEngDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!engDocTarget || !engDocFile) return;
    setBanner(null);
    setUploading(true);
    try {
      await partnerUploadEngineerDocument(engDocTarget, engDocFile, { docType: engDocType });
      await dossierQuery.refetch();
      setEngDocFile(null);
      setBanner({ kind: 'ok', text: 'Engineer document uploaded and scanned.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
    }
  }

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PartnerPageHeader
          icon={Wrench}
          title="Engineers"
          subtitle="Your field team: who is free, who is on a job, and how each one is doing."
        />

        {banner && <Notice kind={banner.kind} text={banner.text} />}
        {dash.isError && <Notice kind="err" text={dash.error.message} />}

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {d ? (
            <>
              <StatTile label="Total engineers" value={d.engineers.total} icon={Users} />
              <StatTile label="Verified & active" value={d.engineers.verified} icon={Wrench} tone="teal" />
              <StatTile label="Free now" value={d.engineers.free} hint={`${d.engineers.busy} on a job`} icon={Wrench} tone="teal" />
              <StatTile label="Pending verification" value={d.engineers.pending} icon={Users} tone={d.engineers.pending ? 'coral' : 'navy'} />
            </>
          ) : (
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-2xl" />)
          )}
        </section>

        <section className="at-card overflow-hidden rounded-2xl">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter engineers">
              {(Object.keys(FILTER_LABELS) as EngFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={`min-h-[34px] rounded-xl px-3 text-xs font-bold transition ${
                    filter === f ? 'bg-navy-700 text-white' : 'border border-line bg-canvas-card text-ink-700 hover:bg-canvas-muted'
                  }`}
                >
                  {FILTER_LABELS[f]}
                </button>
              ))}
            </div>
            <div className="relative sm:w-64">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-500" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search name, ID or phone"
                aria-label="Search engineers"
                className="input-light pl-9 text-xs"
              />
            </div>
          </div>
          {d ? (
            <EngineerPerformanceTable
              rows={rows}
              docsCount={dossier ? docsCount : undefined}
              emptyText={q || filter !== 'ALL' ? 'No engineers match.' : 'No engineers added yet.'}
            />
          ) : (
            <Skeleton className="m-4 h-40 rounded-xl" />
          )}
        </section>

        {canManage && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="glass-panel p-5 lg:col-span-7">
              <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <Plus className="h-4 w-4 text-navy-900" /> Add a field engineer
              </h2>
              <form onSubmit={handleCreateEngineer} className="mt-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="eng-name" className="mb-1 block font-semibold text-ink-900">Full name *</label>
                    <input id="eng-name" required placeholder="Rohan Kulkarni" className="input-light text-xs" value={engName} onChange={(e) => setEngName(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="eng-code" className="mb-1 block font-semibold text-ink-900">Employee code</label>
                    <input id="eng-code" placeholder="ENG-104" className="input-light font-mono text-xs" value={engEmpCode} onChange={(e) => setEngEmpCode(e.target.value)} />
                  </div>
                </div>
                <PhoneInput id="eng-phone" label="Mobile number *" value={engPhone} onChange={setEngPhone} />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="eng-email" className="mb-1 block font-semibold text-ink-900">Work email (optional)</label>
                    <input id="eng-email" type="email" className="input-light text-xs" value={engEmail} onChange={(e) => setEngEmail(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="eng-aadhaar" className="mb-1 block font-semibold text-ink-900">Aadhaar last 4 only</label>
                    <input
                      id="eng-aadhaar"
                      maxLength={4}
                      inputMode="numeric"
                      placeholder="1234"
                      className="input-light font-mono text-xs"
                      value={engAadhaarLast4}
                      onChange={(e) => setEngAadhaarLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    />
                  </div>
                </div>
                <PasswordField
                  id="eng-password"
                  label="Initial login password (optional)"
                  placeholder="Lets the engineer sign in on the portal"
                  value={engPassword}
                  onChange={(e) => setEngPassword(e.target.value)}
                />
                <div>
                  <span className="mb-1 block font-semibold text-ink-900">Skills *</span>
                  <div className="flex flex-wrap gap-1.5">
                    {SUPPORT_SERVICE_CATEGORIES.map((cat) => {
                      const active = engSkills.includes(cat);
                      return (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setEngSkills((prev) => (prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat]))}
                          className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                            active ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-canvas-well text-ink-700'
                          }`}
                        >
                          {cat.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button type="submit" disabled={createEngineer.isPending || engSkills.length === 0} className="btn-royal w-full text-xs">
                  {createEngineer.isPending ? 'Adding…' : 'Create engineer profile'}
                </button>
              </form>
            </section>

            <section className="glass-panel p-5 lg:col-span-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <FileUp className="h-4 w-4 text-navy-900" /> Upload a verification document
              </h2>
              <p className="mt-1 text-[11px] text-ink-500">ID card, masked Aadhaar, police verification or a certificate. PDF or image, up to 10 MB.</p>
              {(dossier?.engineers.length ?? 0) === 0 ? (
                <p className="mt-3 text-xs text-ink-500">Add an engineer first.</p>
              ) : (
                <form onSubmit={handleUploadEngDoc} className="mt-3 space-y-2.5 text-xs">
                  <select required aria-label="Engineer" value={engDocTarget} onChange={(e) => setEngDocTarget(e.target.value)} className="input-light text-xs">
                    <option value="">Select engineer…</option>
                    {dossier?.engineers.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} ({e.anexEngineerId})
                      </option>
                    ))}
                  </select>
                  <select aria-label="Document type" value={engDocType} onChange={(e) => setEngDocType(e.target.value)} className="input-light text-xs">
                    {engineerDocumentTypes.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                  <input
                    type="file"
                    aria-label="Document file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => setEngDocFile(e.target.files?.[0] ?? null)}
                    className="input-light py-1.5 text-xs"
                  />
                  <button type="submit" disabled={uploading || !engDocTarget || !engDocFile} className="btn-teal w-full py-2 text-xs disabled:opacity-50">
                    <FileUp className="h-3.5 w-3.5" /> {uploading ? 'Uploading…' : 'Upload'}
                  </button>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
