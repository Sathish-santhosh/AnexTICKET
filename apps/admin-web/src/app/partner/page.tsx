'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  FileUp,
  Flame,
  MapPin,
  Plus,
  Router,
  Search,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  engineerDocumentTypes,
  partnerDocumentTypes,
  SUPPORT_SERVICE_CATEGORIES,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import { PincodeListSkeleton, Skeleton } from '@/components/skeleton';
import {
  getPartnerSelfDocDownloadUrl,
  partnerUploadDocument,
  partnerUploadEngineerDocument,
  usePartnerAddCoverageMutation,
  usePartnerCreateEngineerMutation,
  usePartnerRemoveCoverageMutation,
  usePartnerSelfDossierQuery,
  usePincodeSearchQuery,
} from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { PartnerScorecardCard } from '@/components/scorecard-ui';
import { useMyScorecardQuery } from '@/lib/ops-hooks';
import { useAdminUiStore } from '@/lib/ui-store';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { useRootBackGuard } from '@/lib/use-root-back-guard';

type DeskTab = 'OVERVIEW' | 'COVERAGE' | 'ENGINEERS' | 'DOCUMENTS';

export default function PartnerDeskPage() {
  const { user, loading, roleHint, hasPermission } = useAuth();
  const { partnerPincodeQuery, setPartnerPincodeQuery } = useAdminUiStore();
  const debouncedPartnerQuery = useDebouncedValue(partnerPincodeQuery, 280);
  useRootBackGuard(Boolean(user || (loading && roleHint === 'PARTNER_USER')));

  const [tab, setTab] = useState<DeskTab>('OVERVIEW');
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const dossierQuery = usePartnerSelfDossierQuery(Boolean(user && user.userType === 'PARTNER_USER'));
  const scorecardQuery = useMyScorecardQuery(Boolean(user && user.userType === 'PARTNER_USER' && hasPermission('dashboard:partner_read')));
  const pincodesQuery = usePincodeSearchQuery(debouncedPartnerQuery, Boolean(user));
  const addCoverage = usePartnerAddCoverageMutation();
  const removeCoverage = usePartnerRemoveCoverageMutation();
  const createEngineer = usePartnerCreateEngineerMutation();

  // Coverage form
  const [covPincode, setCovPincode] = useState('');
  const [covRadius, setCovRadius] = useState(25);
  const [covLabel, setCovLabel] = useState('');

  // Engineer form
  const [engName, setEngName] = useState('');
  const [engPhone, setEngPhone] = useState('+91');
  const [engEmail, setEngEmail] = useState('');
  const [engPassword, setEngPassword] = useState('');
  const [engEmpCode, setEngEmpCode] = useState('');
  const [engAadhaarLast4, setEngAadhaarLast4] = useState('');
  const [engSkills, setEngSkills] = useState<string[]>(['CCTV']);

  // Engineer doc upload
  const [engDocTarget, setEngDocTarget] = useState<string>('');
  const [engDocType, setEngDocType] = useState<string>('ID_CARD');
  const [engDocFile, setEngDocFile] = useState<File | null>(null);

  // Partner doc renewal upload
  const [docType, setDocType] = useState<string>('INSURANCE_POLICY');
  const [docExpiresAt, setDocExpiresAt] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const dossier = dossierQuery.data;
  const partner = dossier?.partner ?? user?.partnerSummary;
  const isApproved = partner?.approvalStatus === 'APPROVED';

  const stats = [
    {
      label: 'Approval Status',
      value: (partner?.approvalStatus ?? 'PENDING').replace(/_/g, ' '),
      icon: isApproved ? CheckCircle2 : Clock,
      bar: isApproved ? 'bg-signalGreen-600' : 'bg-coral-500',
      tint: isApproved ? 'bg-signalGreen-50 text-signalGreen-700' : 'bg-coral-50 text-coral-600',
    },
    {
      label: 'Partner Tier',
      value: partner ? `Tier ${partner.tier}` : 'Tier C',
      icon: ShieldCheck,
      bar: 'bg-navy-900',
      tint: 'bg-navy-50 text-navy-900',
    },
    {
      label: 'Active Capacity',
      value: partner ? `${partner.openTicketCount} / ${partner.maxOpenTickets}` : '0 / 0',
      icon: Wrench,
      bar: 'bg-tealBrand-500',
      tint: 'bg-tealBrand-50 text-tealBrand-700',
    },
    {
      label: 'Coverage Zones',
      value: dossier ? `${dossier.coverages.length} zones` : '—',
      icon: MapPin,
      bar: 'bg-royal-600',
      tint: 'bg-royal-50 text-royal-700',
    },
  ];

  const capabilities = [
    { label: 'CCTV & Surveillance', icon: Camera, color: 'text-navy-900 bg-navy-50', bar: 'bg-navy-900' },
    { label: 'Routers & Networking', icon: Router, color: 'text-tealBrand-700 bg-tealBrand-50', bar: 'bg-tealBrand-500' },
    { label: 'Firewalls & Security', icon: Flame, color: 'text-coral-600 bg-coral-50', bar: 'bg-coral-500' },
    { label: 'OT Shield & ICS', icon: Cpu, color: 'text-signalGreen-700 bg-signalGreen-50', bar: 'bg-signalGreen-600' },
  ];

  async function handleAddCoverage(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      await addCoverage.mutateAsync({
        pincode: covPincode.trim(),
        radiusKm: covRadius,
        label: covLabel.trim() || undefined,
      });
      setBanner({ kind: 'ok', text: `Coverage added for pincode ${covPincode} (${covRadius} km).` });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to add coverage' });
    }
  }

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
      setBanner({
        kind: 'ok',
        text: `Added field engineer "${eng.fullName}" (${eng.anexEngineerId}). They can sign in via the main portal once verified/configured.`,
      });
      setEngName('');
      setEngPhone('+91');
      setEngEmail('');
      setEngPassword('');
      setEngEmpCode('');
      setEngAadhaarLast4('');
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to add engineer' });
    }
  }

  async function handleUploadPartnerDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!docFile) return;
    setBanner(null);
    setUploading(true);
    try {
      const uploaded = await partnerUploadDocument(docFile, {
        docType,
        expiresAt: docExpiresAt || undefined,
      });
      await dossierQuery.refetch();
      setDocFile(null);
      setDocExpiresAt('');
      setBanner({
        kind: uploaded.scanStatus === 'CLEAN' ? 'ok' : 'err',
        text: `Document uploaded (${uploaded.scanStatus}).`,
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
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
      setBanner({ kind: 'ok', text: 'Engineer document uploaded & scanned.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
    }
  }

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-6">
        <section className="glass-panel relative overflow-hidden p-6 sm:p-8">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-tealBrand-500/15 blur-3xl" />
          <div className="relative flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${
                  isApproved
                    ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                    : 'border-coral-500/30 bg-coral-50 text-coral-600'
                }`}
              >
                {isApproved ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                {isApproved ? 'Verified Authorized Service Partner' : 'Pending Verification'}
              </div>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
                {user ? (partner?.legalName ?? user.fullName) : <Skeleton className="h-8 w-56 rounded-lg" />}
              </h1>
              <p className="mt-1 text-sm text-ink-700">
                Manage PostGIS coverage, field technicians, and compliance documents.
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-line bg-canvas-well px-3.5 py-2 text-xs font-semibold text-ink-700">
              <Building2 className="h-4 w-4 text-navy-900" />
              Tenant Isolation: RLS Active
            </div>
          </div>
        </section>

        {/* Expiry Alert */}
        {dossier && (dossier.expiringDocsCount > 0 || !dossier.partner.documentsValid) && (
          <div className="flex items-center gap-2.5 rounded-xl border border-coral-500/35 bg-coral-50 p-3.5 text-xs font-semibold text-coral-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              {!dossier.partner.documentsValid
                ? 'One or more mandatory compliance documents have expired. Upload renewed documents immediately.'
                : `${dossier.expiringDocsCount} compliance document(s) expiring within 30 days. Please renew early.`}
            </span>
          </div>
        )}

        {banner && (
          <div
            className={`rounded-xl border p-3 text-xs font-medium ${
              banner.kind === 'ok'
                ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                : 'border-signalRed-500/30 bg-signalRed-50 text-signalRed-700'
            }`}
          >
            {banner.text}
          </div>
        )}

        {/* Desk Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'OVERVIEW', label: 'Overview' },
              { id: 'COVERAGE', label: 'Coverage Areas' },
              { id: 'ENGINEERS', label: 'Field Engineers' },
              { id: 'DOCUMENTS', label: 'Documents & Renewals' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-xl border px-4 py-2 text-xs font-bold transition ${
                tab === t.id
                  ? 'border-navy-900 bg-navy-900 text-white shadow-royal'
                  : 'border-line bg-canvas-card text-ink-700 hover:border-navy-900/30'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* OVERVIEW */}
        {tab === 'OVERVIEW' && (
          <>
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {stats.map((s) => {
                const Icon = s.icon;
                return (
                  <div key={s.label} className="glass-card relative overflow-hidden p-5">
                    <span className={`absolute left-0 top-0 h-1 w-full ${s.bar}`} />
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs font-semibold uppercase tracking-wider text-ink-500">
                        {s.label}
                      </span>
                      <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${s.tint}`}>
                        <Icon className="h-4 w-4" />
                      </div>
                    </div>
                    <div className="mt-3 text-xl font-bold tracking-tight text-ink-950">
                      {user ? s.value : <Skeleton className="h-6 w-24 rounded-md" />}
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {capabilities.map((prod) => {
                const Icon = prod.icon;
                return (
                  <div
                    key={prod.label}
                    className="glass-card relative flex items-center gap-3 overflow-hidden p-4"
                  >
                    <span className={`absolute left-0 top-0 h-full w-1 ${prod.bar}`} />
                    <div
                      className={`ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${prod.color}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="text-xs font-bold text-ink-950">{prod.label}</div>
                  </div>
                );
              })}
            </section>

            {scorecardQuery.fetchStatus !== 'idle' || scorecardQuery.data || scorecardQuery.isError ? (
              <PartnerScorecardCard card={scorecardQuery.data} error={scorecardQuery.isError ? scorecardQuery.error.message : null} />
            ) : null}
          </>
        )}

        {/* COVERAGE */}
        {tab === 'COVERAGE' && (
          <div id="coverage" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="glass-panel p-5 lg:col-span-6">
              <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <MapPin className="h-4 w-4 text-navy-900" /> Active Coverage Zones
              </h2>
              <form onSubmit={handleAddCoverage} className="mt-3 grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
                <input
                  maxLength={6}
                  placeholder="560001"
                  className="input-light font-mono text-xs"
                  value={covPincode}
                  onChange={(e) => setCovPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <select
                  className="input-light text-xs"
                  value={covRadius}
                  onChange={(e) => setCovRadius(Number(e.target.value))}
                >
                  <option value={10}>10 km</option>
                  <option value={25}>25 km</option>
                  <option value={50}>50 km</option>
                </select>
                <button type="submit" disabled={addCoverage.isPending} className="btn-teal py-2 text-xs">
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
                <input
                  placeholder="Zone label (e.g. Indiranagar & MG Road)"
                  className="input-light text-xs sm:col-span-3"
                  value={covLabel}
                  onChange={(e) => setCovLabel(e.target.value)}
                />
                <div className="sm:col-span-3">
                  <PincodeLookupFeedback
                    pincode={covPincode}
                    compact
                    onResolved={(rec) =>
                      setCovLabel((prev) =>
                        prev.trim() ? prev : `${rec.officeName}, ${rec.district}`,
                      )
                    }
                  />
                </div>
              </form>
              <div className="mt-4 space-y-2 text-xs">
                {dossier?.coverages.length === 0 && (
                  <div className="text-ink-500">No active coverage zones yet.</div>
                )}
                {dossier?.coverages.map((c) => (
                  <div key={c.id} className="surface-well flex items-center justify-between p-3">
                    <div>
                      <span className="font-mono font-bold text-navy-900">{c.pincode}</span>{' '}
                      <span className="font-semibold text-ink-900">{c.label || 'Zone'}</span>
                      <div className="font-mono text-[10px] text-ink-500">
                        {c.radiusKm} km
                        {typeof c.areaSqKm === 'number' ? ` · ${c.areaSqKm.toFixed(1)} km²` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={removeCoverage.isPending}
                      aria-label={`Remove coverage ${c.pincode}`}
                      onClick={() => {
                        if (!window.confirm(`Remove coverage for pincode ${c.pincode}? New requests there will no longer reach you.`)) return;
                        setBanner(null);
                        removeCoverage
                          .mutateAsync(c.id)
                          .catch((err: unknown) =>
                            setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Unable to remove coverage' }),
                          );
                      }}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-signalRed-600 hover:bg-signalRed-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="glass-panel p-5 lg:col-span-6">
              <h2 className="text-sm font-bold text-ink-950">Pincode Spatial Lookup</h2>
              <div className="relative mt-3">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-ink-500" />
                <input
                  value={partnerPincodeQuery}
                  onChange={(e) => setPartnerPincodeQuery(e.target.value)}
                  placeholder="Search pincode or city (e.g. 560001, Bengaluru)…"
                  className="input-light pl-10 text-xs"
                />
              </div>
              <div className="mt-3 divide-y divide-line-soft text-xs">
                {(!user || pincodesQuery.isPending) && <PincodeListSkeleton rows={4} />}
                {pincodesQuery.data?.map((p) => (
                  <div key={`${p.pincode}-${p.officeName}`} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="font-mono font-bold text-navy-900">{p.pincode}</span>{' '}
                      {p.officeName}
                      <div className="text-ink-500">
                        {p.district}, {p.state}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-ink-500">
                      {p.latitude != null && p.longitude != null
                        ? `${p.latitude.toFixed(3)}, ${p.longitude.toFixed(3)}`
                        : 'India Post'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* ENGINEERS */}
        {tab === 'ENGINEERS' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="glass-panel p-5 lg:col-span-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                <Plus className="h-4 w-4 text-navy-900" /> Add Field Engineer
              </h2>
              <form onSubmit={handleCreateEngineer} className="mt-3 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Full Name *</label>
                    <input
                      required
                      placeholder="Rohan Kulkarni"
                      className="input-light text-xs"
                      value={engName}
                      onChange={(e) => setEngName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Employee Code</label>
                    <input
                      placeholder="ENG-104"
                      className="input-light font-mono text-xs"
                      value={engEmpCode}
                      onChange={(e) => setEngEmpCode(e.target.value)}
                    />
                  </div>
                </div>
                <PhoneInput
                  id="eng-phone"
                  label="Mobile Number *"
                  value={engPhone}
                  onChange={setEngPhone}
                />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">
                      Work Email (optional)
                    </label>
                    <input
                      type="email"
                      className="input-light text-xs"
                      value={engEmail}
                      onChange={(e) => setEngEmail(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">
                      Aadhaar Last 4 Only
                    </label>
                    <input
                      maxLength={4}
                      inputMode="numeric"
                      placeholder="1234"
                      className="input-light font-mono text-xs"
                      value={engAadhaarLast4}
                      onChange={(e) =>
                        setEngAadhaarLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                    />
                  </div>
                </div>
                <PasswordField
                  id="eng-password"
                  label="Initial Login Password (optional)"
                  placeholder="Lets engineer sign in on portal"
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
                          onClick={() =>
                            setEngSkills((prev) =>
                              prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                            active
                              ? 'border-navy-900 bg-navy-900 text-white'
                              : 'border-line bg-canvas-well text-ink-700'
                          }`}
                        >
                          {cat.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={createEngineer.isPending || engSkills.length === 0}
                  className="btn-royal w-full text-xs"
                >
                  {createEngineer.isPending ? 'Adding…' : 'Create Engineer Profile'}
                </button>
              </form>
            </section>

            <section className="glass-panel space-y-4 p-5 lg:col-span-7">
              <h2 className="text-sm font-bold text-ink-950">
                Your Engineers ({dossier?.engineers.length ?? 0})
              </h2>
              <div className="space-y-2 text-xs">
                {dossier?.engineers.length === 0 && (
                  <div className="text-ink-500">No engineers added yet.</div>
                )}
                {dossier?.engineers.map((eng) => (
                  <div key={eng.id} className="surface-well flex flex-wrap items-center justify-between gap-2 p-3">
                    <div>
                      <div className="font-bold text-ink-950">
                        {eng.fullName}{' '}
                        <span className="font-mono text-[10px] text-navy-900">
                          {eng.anexEngineerId}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-500">
                        {eng.phone} · {eng.skills.join(', ')}
                        {eng.aadhaarLast4 ? ` · XXXX-${eng.aadhaarLast4}` : ''} · Docs:{' '}
                        {eng.documentsCount}
                      </div>
                    </div>
                    <span className="rounded-full border border-line bg-canvas-card px-2.5 py-0.5 text-[10px] font-bold">
                      {eng.verificationStatus}
                    </span>
                  </div>
                ))}
              </div>

              {(dossier?.engineers.length ?? 0) > 0 && (
                <form
                  onSubmit={handleUploadEngDoc}
                  className="space-y-2 rounded-xl border border-line bg-canvas-well p-3 text-xs"
                >
                  <div className="font-bold text-ink-900">Upload Engineer Verification Doc</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      required
                      value={engDocTarget}
                      onChange={(e) => setEngDocTarget(e.target.value)}
                      className="input-light bg-canvas-card text-xs"
                    >
                      <option value="">Select Engineer…</option>
                      {dossier?.engineers.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.fullName} ({e.anexEngineerId})
                        </option>
                      ))}
                    </select>
                    <select
                      value={engDocType}
                      onChange={(e) => setEngDocType(e.target.value)}
                      className="input-light bg-canvas-card text-xs"
                    >
                      {engineerDocumentTypes.map((dt) => (
                        <option key={dt} value={dt}>
                          {dt.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => setEngDocFile(e.target.files?.[0] ?? null)}
                      className="input-light flex-1 bg-canvas-card py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={uploading || !engDocTarget || !engDocFile}
                      className="btn-teal px-3 py-2 text-xs disabled:opacity-50"
                    >
                      <FileUp className="h-3.5 w-3.5" /> Upload
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        )}

        {/* DOCUMENTS */}
        {tab === 'DOCUMENTS' && (
          <div className="glass-panel space-y-4 p-5 text-xs">
            <h2 className="text-sm font-bold text-ink-950">Compliance Documents &amp; Renewals</h2>
            <form onSubmit={handleUploadPartnerDoc} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="input-light text-xs"
              >
                {partnerDocumentTypes.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={docExpiresAt}
                onChange={(e) => setDocExpiresAt(e.target.value)}
                className="input-light text-xs"
              />
              <input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                className="input-light py-1.5 text-xs"
              />
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={uploading || !docFile}
                  className="btn-teal py-2 text-xs disabled:opacity-50"
                >
                  <FileUp className="h-3.5 w-3.5" /> Upload Renewal Document
                </button>
              </div>
            </form>

            <div className="divide-y divide-line-soft rounded-xl border border-line bg-canvas-well">
              {dossier?.documents.length === 0 && (
                <div className="p-4 text-center text-ink-500">No documents uploaded yet.</div>
              )}
              {dossier?.documents.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div>
                    <div className="font-bold text-ink-950">{d.docType.replace(/_/g, ' ')}</div>
                    <div className="text-[11px] text-ink-500">
                      {d.originalName}
                      {d.expiresAt ? ` · Expires ${d.expiresAt.slice(0, 10)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-canvas-card px-2 py-0.5 text-[10px] font-bold">
                      {d.scanStatus} / {d.reviewStatus}
                    </span>
                    {d.scanStatus === 'CLEAN' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await getPartnerSelfDocDownloadUrl(d.id);
                            window.open(res.url, '_blank', 'noopener,noreferrer');
                          } catch (err) {
                            setBanner({
                              kind: 'err',
                              text: err instanceof Error ? err.message : 'Download failed',
                            });
                          }
                        }}
                        className="btn-ghost px-2 py-1 text-[11px]"
                      >
                        <Download className="h-3.5 w-3.5" /> View
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
