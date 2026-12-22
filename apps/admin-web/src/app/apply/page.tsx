'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  FileUp,
  Landmark,
  LogOut,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  PARTNER_ENTITY_TYPES,
  partnerDocumentTypes,
  PartnerDossierData,
  PartnerFinancialMaskedView,
  SUPPORT_SERVICE_CATEGORIES,
} from '@anexticket/shared';
import { PasswordField } from '@/components/password-field';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import {
  onboardingRequest,
  onboardingUploadDocument,
  startOnboardingSession,
} from '@/lib/api-hooks';

const STEPS = [
  { id: 1, label: 'Company', icon: Building2 },
  { id: 2, label: 'Documents', icon: FileUp },
  { id: 3, label: 'Financials', icon: Landmark },
  { id: 4, label: 'Coverage', icon: MapPin },
] as const;

const SESSION_KEY = 'anexticket_onboarding_token';

function formatInr(paise: number | null): string {
  if (paise === null || paise === undefined) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

export default function PartnerApplyPage() {
  const [token, setToken] = useState<string | null>(null);
  const [dossier, setDossier] = useState<PartnerDossierData | null>(null);
  const [financials, setFinancials] = useState<PartnerFinancialMaskedView | null>(null);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Step 1: Profile
  const [profile, setProfile] = useState({
    companyName: '',
    tradeName: '',
    entityType: 'PVT_LTD',
    gstin: '',
    pan: '',
    addressLine: '',
    city: '',
    state: '',
    pincode: '',
    teamSize: 1,
  });

  // Step 2: Doc upload
  const [docType, setDocType] = useState<string>('GST_CERTIFICATE');
  const [docNumberMasked, setDocNumberMasked] = useState('');
  const [docExpiresAt, setDocExpiresAt] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Step 3: Financials
  const [finForm, setFinForm] = useState({
    bankName: '',
    accountHolderName: '',
    bankAccountNumber: '',
    ifscCode: '',
    annualTurnoverInr: '5000000',
    netWorthInr: '',
    turnoverBand: '50L_TO_2CR',
    financialYear: '2025-26',
    consentGiven: false,
  });

  // Step 4: Services + Coverage
  const [selectedServices, setSelectedServices] = useState<string[]>(['CCTV']);
  const [covPincode, setCovPincode] = useState('560001');
  const [covRadius, setCovRadius] = useState(25);
  const [covLabel, setCovLabel] = useState('Bengaluru Central');

  // Messages
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  async function refreshAll(activeToken: string) {
    const data = await onboardingRequest<PartnerDossierData>('/status', activeToken);
    setDossier(data);
    setProfile({
      companyName: data.partner.legalName ?? '',
      tradeName: data.partner.tradeName ?? '',
      entityType: data.partner.entityType ?? 'PVT_LTD',
      gstin: data.partner.gstin ?? '',
      pan: data.partner.pan ?? '',
      addressLine: data.partner.addressLine ?? '',
      city: data.partner.city ?? '',
      state: data.partner.state ?? '',
      pincode: data.partner.pincode ?? '',
      teamSize: data.partner.teamSize ?? 1,
    });
    if (data.services.length > 0) {
      setSelectedServices(data.services.map((s) => s.serviceCategoryCode));
    } else if (data.partner.serviceCategories.length > 0) {
      setSelectedServices(data.partner.serviceCategories);
    }
    const fin = await onboardingRequest<PartnerFinancialMaskedView | null>(
      '/financials',
      activeToken,
    ).catch(() => null);
    setFinancials(fin);
  }

  useEffect(() => {
    const saved =
      typeof window !== 'undefined' ? window.sessionStorage.getItem(SESSION_KEY) : null;
    if (!saved) return;
    setToken(saved);
    void refreshAll(saved).catch(() => {
      window.sessionStorage.removeItem(SESSION_KEY);
      setToken(null);
    });
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setBusy(true);
    try {
      const res = await startOnboardingSession(email.trim(), password);
      window.sessionStorage.setItem(SESSION_KEY, res.onboardingToken);
      setToken(res.onboardingToken);
      await refreshAll(res.onboardingToken);
      setPassword('');
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to start onboarding session',
      });
    } finally {
      setBusy(false);
    }
  }

  function handleSignOut() {
    window.sessionStorage.removeItem(SESSION_KEY);
    setToken(null);
    setDossier(null);
    setFinancials(null);
    setBanner(null);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (!/^\d{6}$/.test(profile.pincode.trim())) {
      setBanner({
        kind: 'err',
        text: 'Valid 6-digit Indian pincode is mandatory to verify your office location.',
      });
      return;
    }
    setBanner(null);
    setBusy(true);
    try {
      await onboardingRequest('/profile', token, {
        method: 'PATCH',
        body: JSON.stringify({
          ...profile,
          gstin: profile.gstin.trim() || undefined,
          pan: profile.pan.trim() || undefined,
          tradeName: profile.tradeName.trim() || undefined,
        }),
      });
      await refreshAll(token);
      setBanner({ kind: 'ok', text: 'Company profile saved.' });
      setStep(2);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !selectedFile) return;
    setBanner(null);
    setBusy(true);
    try {
      const doc = await onboardingUploadDocument(token, selectedFile, {
        docType,
        docNumberMasked: docNumberMasked.trim() || undefined,
        expiresAt: docExpiresAt || undefined,
      });
      await refreshAll(token);
      setSelectedFile(null);
      setDocNumberMasked('');
      setDocExpiresAt('');
      setBanner({
        kind: doc.scanStatus === 'CLEAN' ? 'ok' : 'err',
        text:
          doc.scanStatus === 'CLEAN'
            ? `Uploaded & malware-scanned CLEAN (${doc.docType.replace(/_/g, ' ')}).`
            : `Document status: ${doc.scanStatus}. Invalid or flagged files cannot be approved.`,
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setBusy(false);
    }
  }

  async function saveFinancials(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (!finForm.consentGiven) {
      setBanner({ kind: 'err', text: 'Please confirm consent for financial verification.' });
      return;
    }
    setBanner(null);
    setBusy(true);
    try {
      const annualPaise = Math.round(Math.max(0, Number(finForm.annualTurnoverInr) || 0) * 100);
      const netWorthPaise = finForm.netWorthInr.trim()
        ? Math.round(Math.max(0, Number(finForm.netWorthInr) || 0) * 100)
        : undefined;
      await onboardingRequest('/financials', token, {
        method: 'PUT',
        body: JSON.stringify({
          bankName: finForm.bankName.trim(),
          accountHolderName: finForm.accountHolderName.trim(),
          bankAccountNumber: finForm.bankAccountNumber.trim(),
          ifscCode: finForm.ifscCode.trim().toUpperCase(),
          annualTurnoverPaise: annualPaise,
          netWorthPaise,
          turnoverBand: finForm.turnoverBand,
          financialYear: finForm.financialYear,
          consentGiven: true,
        }),
      });
      await refreshAll(token);
      setFinForm((f) => ({ ...f, bankAccountNumber: '' }));
      setBanner({ kind: 'ok', text: 'Encrypted bank & financial details saved.' });
      setStep(4);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  }

  async function saveServices() {
    if (!token || selectedServices.length === 0) return;
    setBanner(null);
    setBusy(true);
    try {
      await onboardingRequest('/services', token, {
        method: 'PUT',
        body: JSON.stringify({
          services: selectedServices.map((c) => ({ serviceCategoryCode: c, experienceYears: 2 })),
        }),
      });
      await refreshAll(token);
      setBanner({ kind: 'ok', text: 'Product lines updated.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setBusy(false);
    }
  }

  async function addCoverage(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBanner(null);
    setBusy(true);
    try {
      await onboardingRequest('/coverage', token, {
        method: 'POST',
        body: JSON.stringify({
          pincode: covPincode.trim(),
          radiusKm: covRadius,
          label: covLabel.trim() || undefined,
        }),
      });
      await refreshAll(token);
      setBanner({ kind: 'ok', text: `Added PostGIS coverage around ${covPincode} (${covRadius} km).` });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Coverage add failed' });
    } finally {
      setBusy(false);
    }
  }

  async function removeCoverage(id: string) {
    if (!token) return;
    try {
      await onboardingRequest(`/coverage/${id}`, token, { method: 'DELETE' });
      await refreshAll(token);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Remove failed' });
    }
  }

  async function submitDossier() {
    if (!token) return;
    setBanner(null);
    setBusy(true);
    try {
      await onboardingRequest('/submit', token, { method: 'POST' });
      await refreshAll(token);
      setBanner({
        kind: 'ok',
        text: 'Dossier submitted! Automated KYB checks executed and routed to AnexSECURE Verification Queue.',
      });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Submission failed' });
    } finally {
      setBusy(false);
    }
  }

  async function sendReply() {
    if (!token || replyText.trim().length < 2 || replyBusy) return;
    setBanner(null);
    setReplyBusy(true);
    try {
      await onboardingRequest('/messages', token, {
        method: 'POST',
        body: JSON.stringify({ message: replyText.trim() }),
      });
      setReplyText('');
      await refreshAll(token);
      setBanner({ kind: 'ok', text: 'Reply sent to AnexSECURE verification team.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Reply failed' });
    } finally {
      setReplyBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas-card px-5 py-4 shadow-soft">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-tealBrand-700 text-white shadow-royal">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-ink-950">
                AnexTicket Partner KYB Onboarding
              </h1>
              <p className="text-xs text-ink-500">
                Scoped verification workspace · Operational Partner Desk unlocks after Admin approval
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/" className="btn-ghost text-xs">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
            </Link>
            {token && (
              <button type="button" onClick={handleSignOut} className="btn-ghost text-xs">
                <LogOut className="h-3.5 w-3.5" /> Exit
              </button>
            )}
          </div>
        </header>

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

        {!token ? (
          <section className="mx-auto max-w-md rounded-3xl border border-line bg-canvas-card p-6 shadow-panel">
            <h2 className="text-lg font-bold text-ink-950">Resume KYB Application</h2>
            <p className="mt-1 text-xs text-ink-500">
              Sign in with your registered partner email and password to upload KYC documents,
              configure PostGIS coverage, or answer Admin verification questions.
            </p>
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink-900">
                  Registered Business Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ops@yourcompany.in"
                  className="input-light text-xs"
                />
              </div>
              <PasswordField
                id="apply-password"
                label="Password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="submit" disabled={busy} className="btn-royal w-full text-xs">
                {busy ? 'Verifying…' : 'Open Onboarding Workspace'} <ArrowRight className="h-4 w-4" />
              </button>
            </form>
            <p className="mt-4 text-center text-[11px] text-ink-500">
              Haven&apos;t registered yet?{' '}
              <Link href="/?tab=PARTNER&mode=register" className="font-bold text-navy-900 hover:underline">
                Create partner account
              </Link>
            </p>
          </section>
        ) : (
          dossier && (
            <div className="space-y-5">
              {/* Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas-card p-4 shadow-soft">
                <div>
                  <div className="text-sm font-bold text-ink-950">{dossier.partner.legalName}</div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-600">
                    <span className="inline-flex items-center gap-1 rounded-full bg-coral-50 px-2.5 py-0.5 text-[10px] font-bold text-coral-600">
                      <Clock className="h-3 w-3" /> {dossier.partner.approvalStatus.replace(/_/g, ' ')}
                    </span>
                    <span>Docs: {dossier.documents.length}</span>
                    <span>Coverage zones: {dossier.coverages.length}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void submitDossier()}
                  className="btn-teal py-2 text-xs"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {dossier.partner.approvalStatus === 'INFO_REQUESTED'
                    ? 'Resubmit for Admin Review'
                    : 'Submit Dossier & Run KYB'}
                </button>
              </div>

              {/* Stepper */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {STEPS.map((s) => {
                  const Icon = s.icon;
                  const active = step === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStep(s.id)}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                        active
                          ? 'border-navy-900 bg-navy-900 text-white shadow-royal'
                          : 'border-line bg-canvas-card text-ink-700 hover:border-navy-900/30'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {s.id}. {s.label}
                    </button>
                  );
                })}
              </div>

              {/* STEP 1 */}
              {step === 1 && (
                <form
                  onSubmit={saveProfile}
                  className="glass-panel space-y-3 p-5 text-xs"
                >
                  <h2 className="text-sm font-bold text-ink-950">Step 1 · Company Profile</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">Legal Name</label>
                      <input
                        className="input-light text-xs"
                        value={profile.companyName}
                        onChange={(e) => setProfile({ ...profile, companyName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">Entity Type</label>
                      <select
                        className="input-light text-xs"
                        value={profile.entityType}
                        onChange={(e) => setProfile({ ...profile, entityType: e.target.value })}
                      >
                        {PARTNER_ENTITY_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">GSTIN</label>
                      <input
                        maxLength={15}
                        placeholder="29AAACA1234A1Z5"
                        className="input-light font-mono text-xs uppercase"
                        value={profile.gstin}
                        onChange={(e) => setProfile({ ...profile, gstin: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">PAN</label>
                      <input
                        maxLength={10}
                        placeholder="AAACA1234A"
                        className="input-light font-mono text-xs uppercase"
                        value={profile.pan}
                        onChange={(e) => setProfile({ ...profile, pan: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-ink-900">
                        Registered Office Address
                      </label>
                      <input
                        placeholder="MG Road, Indiranagar"
                        className="input-light text-xs"
                        value={profile.addressLine}
                        onChange={(e) => setProfile({ ...profile, addressLine: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">Pincode *</label>
                      <input
                        required
                        maxLength={6}
                        inputMode="numeric"
                        placeholder="560001"
                        className="input-light font-mono text-xs"
                        value={profile.pincode}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                          })
                        }
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block font-semibold text-ink-900">City *</label>
                        <input
                          required
                          placeholder="Bengaluru"
                          className="input-light text-xs"
                          value={profile.city}
                          onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block font-semibold text-ink-900">State *</label>
                        <input
                          required
                          placeholder="Karnataka"
                          className="input-light text-xs"
                          value={profile.state}
                          onChange={(e) => setProfile({ ...profile, state: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <PincodeLookupFeedback
                        pincode={profile.pincode}
                        compact
                        onResolved={(rec) =>
                          setProfile((prev) => ({
                            ...prev,
                            city: rec.district,
                            state: rec.state,
                          }))
                        }
                        onOfficeSelected={(rec) =>
                          setProfile((prev) => ({
                            ...prev,
                            addressLine: prev.addressLine.trim()
                              ? prev.addressLine
                              : rec.officeName,
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div className="flex justify-end pt-2">
                    <button type="submit" disabled={busy} className="btn-royal text-xs">
                      Save &amp; Continue <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 2 */}
              {step === 2 && (
                <div className="glass-panel space-y-4 p-5 text-xs">
                  <h2 className="text-sm font-bold text-ink-950">
                    Step 2 · KYB Documents (Presigned S3 · PDF/JPEG/PNG/WebP, max 10 MB)
                  </h2>
                  <form onSubmit={handleUploadDoc} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">Document Type</label>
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
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Expiry Date (optional)
                      </label>
                      <input
                        type="date"
                        value={docExpiresAt}
                        onChange={(e) => setDocExpiresAt(e.target.value)}
                        className="input-light text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Masked Reference No. (optional)
                      </label>
                      <input
                        value={docNumberMasked}
                        onChange={(e) => setDocNumberMasked(e.target.value)}
                        placeholder="e.g. XXXX-1234"
                        className="input-light font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">Choose File</label>
                      <input
                        type="file"
                        accept="application/pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                        className="input-light py-1.5 text-xs"
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-2">
                      <button
                        type="submit"
                        disabled={busy || !selectedFile}
                        className="btn-teal text-xs disabled:opacity-50"
                      >
                        <FileUp className="h-4 w-4" /> Upload &amp; Scan
                      </button>
                    </div>
                  </form>

                  <div className="divide-y divide-line-soft rounded-xl border border-line bg-canvas-well">
                    {dossier.documents.length === 0 ? (
                      <div className="p-4 text-center text-ink-500">No documents uploaded yet.</div>
                    ) : (
                      dossier.documents.map((d) => (
                        <div key={d.id} className="flex items-center justify-between p-3">
                          <div>
                            <div className="font-bold text-ink-950">
                              {d.docType.replace(/_/g, ' ')}
                            </div>
                            <div className="text-[11px] text-ink-500">
                              {d.originalName}
                              {d.expiresAt ? ` · Expires ${d.expiresAt.slice(0, 10)}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                d.scanStatus === 'CLEAN'
                                  ? 'bg-signalGreen-50 text-signalGreen-700'
                                  : d.scanStatus === 'QUARANTINED'
                                    ? 'bg-signalRed-50 text-signalRed-700'
                                    : 'bg-canvas-well text-ink-500'
                              }`}
                            >
                              {d.scanStatus}
                            </span>
                            <span className="font-semibold text-ink-700">{d.reviewStatus}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* STEP 3 */}
              {step === 3 && (
                <form onSubmit={saveFinancials} className="glass-panel space-y-3 p-5 text-xs">
                  <h2 className="text-sm font-bold text-ink-950">
                    Step 3 · Bank &amp; Financial Verification (AES-256-GCM Encrypted)
                  </h2>
                  {financials && (
                    <div className="surface-well flex flex-wrap gap-4 p-3 text-[11px]">
                      <span>
                        Saved: <strong>{financials.bankName}</strong> ••••{' '}
                        {financials.bankAccountLast4}
                      </span>
                      <span>Turnover: {formatInr(financials.annualTurnoverPaise)}</span>
                      <span>Status: {financials.reviewStatus}</span>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">Bank Name *</label>
                      <input
                        required
                        placeholder="HDFC Bank"
                        className="input-light text-xs"
                        value={finForm.bankName}
                        onChange={(e) => setFinForm({ ...finForm, bankName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Account Holder Name *
                      </label>
                      <input
                        required
                        className="input-light text-xs"
                        value={finForm.accountHolderName}
                        onChange={(e) =>
                          setFinForm({ ...finForm, accountHolderName: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Account Number *
                      </label>
                      <input
                        required
                        inputMode="numeric"
                        placeholder="8–20 digits"
                        className="input-light font-mono text-xs"
                        value={finForm.bankAccountNumber}
                        onChange={(e) =>
                          setFinForm({
                            ...finForm,
                            bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 20),
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">IFSC Code *</label>
                      <input
                        required
                        maxLength={11}
                        placeholder="HDFC0001234"
                        className="input-light font-mono text-xs uppercase"
                        value={finForm.ifscCode}
                        onChange={(e) => setFinForm({ ...finForm, ifscCode: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Annual Turnover (INR) *
                      </label>
                      <input
                        type="number"
                        min={0}
                        required
                        className="input-light font-mono text-xs"
                        value={finForm.annualTurnoverInr}
                        onChange={(e) =>
                          setFinForm({ ...finForm, annualTurnoverInr: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Turnover Band *
                      </label>
                      <select
                        className="input-light text-xs"
                        value={finForm.turnoverBand}
                        onChange={(e) => setFinForm({ ...finForm, turnoverBand: e.target.value })}
                      >
                        <option value="UNDER_50L">Under ₹50 Lakh</option>
                        <option value="50L_TO_2CR">₹50L – ₹2 Cr</option>
                        <option value="2CR_TO_10CR">₹2 Cr – ₹10 Cr</option>
                        <option value="10CR_TO_50CR">₹10 Cr – ₹50 Cr</option>
                        <option value="ABOVE_50CR">Above ₹50 Cr</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Financial Year *
                      </label>
                      <input
                        placeholder="2025-26"
                        className="input-light font-mono text-xs"
                        value={finForm.financialYear}
                        onChange={(e) =>
                          setFinForm({ ...finForm, financialYear: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-ink-900">
                        Net Worth (INR, optional)
                      </label>
                      <input
                        type="number"
                        min={0}
                        className="input-light font-mono text-xs"
                        value={finForm.netWorthInr}
                        onChange={(e) => setFinForm({ ...finForm, netWorthInr: e.target.value })}
                      />
                    </div>
                  </div>
                  <label className="flex items-start gap-2 pt-1 text-[11px] text-ink-700">
                    <input
                      type="checkbox"
                      checked={finForm.consentGiven}
                      onChange={(e) => setFinForm({ ...finForm, consentGiven: e.target.checked })}
                      className="mt-0.5 accent-navy-900"
                    />
                    <span>
                      I consent to AnexSECURE storing and verifying these financial details solely
                      for partner due diligence (access restricted to Verification Officer &amp;
                      Super Admin).
                    </span>
                  </label>
                  <div className="flex justify-end">
                    <button type="submit" disabled={busy} className="btn-royal text-xs">
                      Save Encrypted Financials <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </form>
              )}

              {/* STEP 4 */}
              {step === 4 && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="glass-panel space-y-3 p-5 text-xs">
                    <h2 className="text-sm font-bold text-ink-950">Step 4a · Product Lines</h2>
                    <div className="flex flex-wrap gap-2">
                      {SUPPORT_SERVICE_CATEGORIES.map((cat) => {
                        const active = selectedServices.includes(cat);
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() =>
                              setSelectedServices((prev) =>
                                prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat],
                              )
                            }
                            className={`rounded-lg border px-3 py-1.5 font-bold ${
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
                    <button
                      type="button"
                      disabled={busy || selectedServices.length === 0}
                      onClick={() => void saveServices()}
                      className="btn-royal py-2 text-xs"
                    >
                      Save Product Lines
                    </button>
                  </div>

                  <div className="glass-panel space-y-3 p-5 text-xs">
                    <h2 className="text-sm font-bold text-ink-950">
                      Step 4b · PostGIS Coverage Area
                    </h2>
                    <form onSubmit={addCoverage} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <input
                        maxLength={6}
                        placeholder="560001"
                        className="input-light font-mono text-xs"
                        value={covPincode}
                        onChange={(e) =>
                          setCovPincode(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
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
                      <button type="submit" disabled={busy} className="btn-teal py-2 text-xs">
                        Add Zone
                      </button>
                      <input
                        placeholder="Label (e.g. Bengaluru Central)"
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
                    <div className="space-y-2">
                      {dossier.coverages.map((c) => (
                        <div
                          key={c.id}
                          className="surface-well flex items-center justify-between p-2.5"
                        >
                          <div>
                            <span className="font-mono font-bold text-navy-900">{c.pincode}</span>{' '}
                            {c.label} · {c.radiusKm} km
                          </div>
                          <button
                            type="button"
                            onClick={() => void removeCoverage(c.id)}
                            className="text-signalRed-600 hover:opacity-80"
                            aria-label="Remove coverage"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Admin Q&A Reply Thread */}
              <section className="glass-panel p-5 text-xs">
                <h2 className="flex items-center gap-2 text-sm font-bold text-ink-950">
                  <MessageSquare className="h-4 w-4 text-navy-900" /> Admin Verification Q&amp;A
                </h2>
                <div className="mt-3 max-h-48 space-y-2 overflow-y-auto" data-lenis-prevent>
                  {dossier.infoMessages.length === 0 ? (
                    <div className="text-ink-500">No messages from verification team yet.</div>
                  ) : (
                    dossier.infoMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl p-3 ${
                          m.senderSide === 'ADMIN'
                            ? 'bg-navy-50 text-ink-900'
                            : 'bg-tealBrand-50 text-ink-900'
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase text-ink-500">
                          {m.senderSide} · {new Date(m.createdAt).toLocaleString()}
                        </div>
                        <div className="mt-1">{m.message}</div>
                      </div>
                    ))
                  )}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Reply to Admin verification team…"
                    className="input-light flex-1 text-xs"
                  />
                  <button
                    type="button"
                    disabled={replyBusy || replyText.trim().length < 2}
                    onClick={() => void sendReply()}
                    className="btn-royal px-3 py-2 text-xs disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" /> Send
                  </button>
                </div>
              </section>
            </div>
          )
        )}
      </div>
    </div>
  );
}
