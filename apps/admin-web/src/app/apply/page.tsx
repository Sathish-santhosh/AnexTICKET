'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileUp,
  Landmark,
  Loader2,
  LogOut,
  MailCheck,
  MapPin,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  emailSchema,
  getRequiredPartnerDocTypes,
  GSTIN_REGEX,
  gstinMatchesPan,
  hasValidGstinChecksum,
  IFSC_REGEX,
  isValidGstinStateCode,
  PAN_REGEX,
  PARTNER_ENTITY_TYPES,
  partnerDocumentTypes,
  PartnerDossierData,
  PartnerFinancialMaskedView,
  partnerFinancialsSchema,
  phoneSchema,
  pincodeSchema,
  strongPasswordSchema,
  RETIRED_PRODUCT_LINE_LABELS,
} from '@anexticket/shared';
import { ApiClientError } from '@anexticket/api-client';
import { PasswordField } from '@/components/password-field';
import { PhoneInput } from '@/components/phone-input';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import {
  checkPartnerRegistration,
  onboardingRequest,
  onboardingUploadDocument,
  savePartnerDraft,
  startOnboardingSession,
} from '@/lib/api-hooks';
import { formatBytes, validateUploadFileClient } from '@/lib/file-check';
import { useProductLines, useServiceRanges } from '@/lib/product-lines';

const TABS = [
  { id: 1, label: 'Company & Account', short: 'Company', icon: Building2 },
  { id: 2, label: 'Documents & Verify', short: 'Documents', icon: FileUp },
  { id: 3, label: 'Bank & Financials (Optional)', short: 'Financials (Opt)', icon: Landmark },
  { id: 4, label: 'Services & Coverage', short: 'Coverage', icon: MapPin },
  { id: 5, label: 'Review & Submit', short: 'Submit', icon: ClipboardCheck },
] as const;

const DOC_LABELS: Record<string, string> = {
  GST_CERTIFICATE: 'GST Registration Certificate',
  PAN_CARD: 'Company / Proprietor PAN Card',
  INCORPORATION_CERTIFICATE: 'Certificate of Incorporation / LLP Deed',
  BANK_PROOF: 'Bank Proof (Cancelled Cheque / Passbook)',
  ADDRESS_PROOF: 'Registered Office Address Proof',
  FINANCIAL_STATEMENT: 'Financial Statement / ITR',
  INSURANCE_POLICY: 'Liability Insurance Policy',
  OTHER: 'Other Supporting Document',
};

const SESSION_KEY = 'anexticket_onboarding_token';

function formatInr(paise: number | null): string {
  if (paise === null || paise === undefined) return '—';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function PartnerApplyContent() {
  const productLines = useProductLines();
  const serviceRanges = useServiceRanges();
  const searchParams = useSearchParams();
  const requestedMode = searchParams.get('mode');

  const [mode, setMode] = useState<'NEW' | 'RESUME'>(
    requestedMode === 'resume' ? 'RESUME' : 'NEW',
  );
  const [token, setToken] = useState<string | null>(null);
  const [dossier, setDossier] = useState<PartnerDossierData | null>(null);
  const [financials, setFinancials] = useState<PartnerFinancialMaskedView | null>(null);
  const [step, setStep] = useState<number>(1);
  const [busy, setBusy] = useState(false);
  const [docBusy, setDocBusy] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err' | 'warn'; text: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gstinWarning, setGstinWarning] = useState<string | null>(null);
  const [hasExistingDraftConflict, setHasExistingDraftConflict] = useState(false);

  // Auto-dismiss floating toast notifications (keep slightly longer when showing an action button)
  useEffect(() => {
    if (!banner) return;
    const ms = hasExistingDraftConflict && !token ? 8000 : 5000;
    const timer = window.setTimeout(() => setBanner(null), ms);
    return () => window.clearTimeout(timer);
  }, [banner, hasExistingDraftConflict, token]);
  const [lastAdminNotified, setLastAdminNotified] = useState<boolean | null>(null);

  // Resume login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Tab 1: Company & Account
  const [profile, setProfile] = useState({
    companyName: '',
    tradeName: '',
    entityType: 'PVT_LTD' as (typeof PARTNER_ENTITY_TYPES)[number],
    contactName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    gstin: '',
    pan: '',
    addressLine: '',
    city: '',
    state: '',
    pincode: '',
    teamSize: 1,
    maxRadiusKm: 25 as 10 | 25 | 50,
  });

  // Tab 2: Documents
  const [docType, setDocType] = useState<string>('GST_CERTIFICATE');
  const [docNumberMasked, setDocNumberMasked] = useState('');
  const [docExpiresAt, setDocExpiresAt] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  // Tab 3: Financials
  const [finForm, setFinForm] = useState({
    bankName: '',
    accountHolderName: '',
    bankAccountNumber: '',
    confirmAccountNumber: '',
    ifscCode: '',
    annualTurnoverInr: '',
    netWorthInr: '',
    turnoverBand: '50L_TO_2CR' as
      | 'UNDER_50L'
      | '50L_TO_2CR'
      | '2CR_TO_10CR'
      | '10CR_TO_50CR'
      | 'ABOVE_50CR',
    financialYear: '2025-26',
    consentGiven: false,
  });

  // Tab 4: Services + Coverage
  const [serviceDrafts, setServiceDrafts] = useState<Array<{ code: string; experienceYears: number }>>([
    { code: 'CCTV', experienceYears: 2 },
  ]);
  const [covPincode, setCovPincode] = useState('');
  const [covRadius, setCovRadius] = useState<10 | 25 | 50>(25);
  const [covLabel, setCovLabel] = useState('');

  // Tab 5: Declaration + Admin Q&A
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  async function refreshAll(activeToken: string): Promise<PartnerDossierData> {
    const data = await onboardingRequest<PartnerDossierData>('/status', activeToken);
    setDossier(data);
    setProfile((prev) => ({
      ...prev,
      companyName: data.partner.legalName ?? '',
      tradeName: data.partner.tradeName ?? '',
      entityType: (PARTNER_ENTITY_TYPES.includes(
        data.partner.entityType as (typeof PARTNER_ENTITY_TYPES)[number],
      )
        ? data.partner.entityType
        : 'PVT_LTD') as (typeof PARTNER_ENTITY_TYPES)[number],
      contactName: data.partner.owner?.fullName ?? prev.contactName,
      phone: data.partner.contactPhone ?? data.partner.owner?.phone ?? '',
      email: data.partner.contactEmail ?? data.partner.owner?.email ?? '',
      gstin: data.partner.gstin ?? '',
      pan: data.partner.pan ?? '',
      addressLine: data.partner.addressLine ?? '',
      city: data.partner.city ?? '',
      state: data.partner.state ?? '',
      pincode: data.partner.pincode ?? '',
      teamSize: data.partner.teamSize ?? 1,
      maxRadiusKm:
        data.partner.maxRadiusKm === 10 ||
        data.partner.maxRadiusKm === 25 ||
        data.partner.maxRadiusKm === 50
          ? data.partner.maxRadiusKm
          : 25,
      password: '',
      confirmPassword: '',
    }));

    // Retired product lines (ROUTER, FIREWALL, OT_SHIELD) on older drafts are dropped so the
    // next save only sends lines we still support.
    const supportedLine = (code: string) => !(code in RETIRED_PRODUCT_LINE_LABELS);
    const liveServices = data.services.filter((s) => supportedLine(s.serviceCategoryCode));
    const liveCategories = data.partner.serviceCategories.filter(supportedLine);
    if (liveServices.length > 0) {
      setServiceDrafts(
        liveServices.map((s) => ({
          code: s.serviceCategoryCode,
          experienceYears: s.experienceYears || 1,
        })),
      );
    } else if (liveCategories.length > 0) {
      setServiceDrafts(liveCategories.map((c) => ({ code: c, experienceYears: 2 })));
    }

    const fin = await onboardingRequest<PartnerFinancialMaskedView | null>(
      '/financials',
      activeToken,
    ).catch(() => null);
    setFinancials(fin);
    if (fin) {
      setFinForm((prev) => ({
        ...prev,
        bankName: fin.bankName,
        accountHolderName: fin.accountHolderName,
        turnoverBand: fin.turnoverBand as typeof prev.turnoverBand,
        financialYear: fin.financialYear,
        consentGiven: true,
      }));
    } else if (!finForm.accountHolderName.trim() && data.partner.legalName) {
      setFinForm((prev) => ({ ...prev, accountHolderName: data.partner.legalName }));
    }

    const required = getRequiredPartnerDocTypes(
      data.partner.entityType,
      Boolean(data.partner.gstin),
    );
    const cleanSet = new Set(
      data.documents
        .filter((d) => d.scanStatus === 'CLEAN' && d.reviewStatus !== 'REJECTED')
        .map((d) => d.docType),
    );
    const firstMissing = required.find((rt) => !cleanSet.has(rt));
    if (firstMissing) setDocType(firstMissing);

    return data;
  }

  useEffect(() => {
    if (requestedMode === 'resume') {
      setMode('RESUME');
    } else if (requestedMode === 'new') {
      setMode('NEW');
    }
    const saved =
      typeof window !== 'undefined' ? window.sessionStorage.getItem(SESSION_KEY) : null;
    if (!saved) return;
    setToken(saved);
    void refreshAll(saved)
      .then((data) => {
        const prog = data.onboardingProgress;
        if (data.partner.approvalStatus === 'DRAFT' && prog) {
          setStep(prog.resumeStep);
          setBanner({
            kind: 'ok',
            text: `Welcome back! ${prog.completedSteps} of 3 required steps saved — continuing at Tab ${prog.resumeStep}.`,
          });
        } else {
          setStep(5);
        }
      })
      .catch(() => {
        window.sessionStorage.removeItem(SESSION_KEY);
        setToken(null);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedMode]);

  const progress = dossier?.onboardingProgress;
  const requiredDocs = useMemo(
    () =>
      getRequiredPartnerDocTypes(
        dossier?.partner.entityType ?? profile.entityType,
        Boolean((dossier?.partner.gstin ?? profile.gstin).trim()),
      ),
    [dossier?.partner.entityType, dossier?.partner.gstin, profile.entityType, profile.gstin],
  );
  const cleanDocTypes = useMemo(
    () =>
      new Set(
        (dossier?.documents ?? [])
          .filter((d) => d.scanStatus === 'CLEAN' && d.reviewStatus !== 'REJECTED')
          .map((d) => d.docType),
      ),
    [dossier?.documents],
  );
  const missingDocs = useMemo(
    () => requiredDocs.filter((rt) => !cleanDocTypes.has(rt)),
    [requiredDocs, cleanDocTypes],
  );

  function clearError(field: string) {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function updateProfile<K extends keyof typeof profile>(field: K, value: (typeof profile)[K]) {
    setProfile((prev) => ({ ...prev, [field]: value }));
    clearError(field);
    if (field === 'email' || field === 'phone' || field === 'gstin') {
      setHasExistingDraftConflict(false);
    }
    if (field === 'gstin' || field === 'pan') {
      clearError('gstin');
      clearError('pan');
      const nextGstin =
        field === 'gstin'
          ? String(value).trim().toUpperCase()
          : profile.gstin.trim().toUpperCase();
      if (
        nextGstin.length === 15 &&
        GSTIN_REGEX.test(nextGstin) &&
        !hasValidGstinChecksum(nextGstin)
      ) {
        setGstinWarning(
          'GSTIN check digit does not match standard GST formula. Please double-check your GST certificate.',
        );
      } else {
        setGstinWarning(null);
      }
    }
  }

  function validateTab1(isExistingDraft: boolean): Record<string, string> {
    const next: Record<string, string> = {};
    const gst = profile.gstin.trim().toUpperCase();
    const pan = profile.pan.trim().toUpperCase();

    if (profile.companyName.trim().length < 2) {
      next.companyName = 'Company legal name is required (min 2 characters).';
    }
    if (profile.contactName.trim().length < 2) {
      next.contactName = 'Primary contact name is required.';
    }
    if (!isExistingDraft) {
      const phoneCheck = phoneSchema.safeParse(profile.phone);
      if (!phoneCheck.success) {
        next.phone = phoneCheck.error.issues[0]?.message ?? 'Enter a valid mobile number.';
      }
      const emailCheck = emailSchema.safeParse(profile.email);
      if (!emailCheck.success) {
        next.email = emailCheck.error.issues[0]?.message ?? 'Enter a valid business email.';
      }
      const pwCheck = strongPasswordSchema.safeParse(profile.password);
      if (!pwCheck.success) {
        next.password = pwCheck.error.issues[0]?.message ?? 'Enter a stronger password.';
      }
      if (profile.password !== profile.confirmPassword) {
        next.confirmPassword = 'Passwords do not match.';
      }
    }
    if (gst && (!GSTIN_REGEX.test(gst) || !isValidGstinStateCode(gst))) {
      next.gstin =
        'Enter a valid 15-character Indian GSTIN with a valid state code (e.g. 33AAACA1234A1Z5).';
    }
    if (pan && !PAN_REGEX.test(pan)) {
      next.pan = 'Enter a valid 10-character PAN (e.g. AAACA1234A).';
    }
    if (gst && pan && GSTIN_REGEX.test(gst) && PAN_REGEX.test(pan) && !gstinMatchesPan(gst, pan)) {
      next.gstin = `GSTIN characters 3–12 (${gst.slice(2, 12)}) must match PAN (${pan}).`;
    }
    if (profile.addressLine.trim().length < 5) {
      next.addressLine = 'Registered office address is required (min 5 characters).';
    }
    if (!pincodeSchema.safeParse(profile.pincode).success) {
      next.pincode = 'Enter a valid 6-digit Indian pincode.';
    }
    if (profile.city.trim().length < 2) next.city = 'City is required.';
    if (profile.state.trim().length < 2) next.state = 'State is required.';
    if (!Number.isInteger(profile.teamSize) || profile.teamSize < 1 || profile.teamSize > 5000) {
      next.teamSize = 'Enter technician count between 1 and 5000.';
    }
    return next;
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setBusy(true);
    try {
      const res = await startOnboardingSession(loginEmail.trim(), loginPassword);
      window.sessionStorage.setItem(SESSION_KEY, res.onboardingToken);
      setToken(res.onboardingToken);
      setLoginPassword('');
      const data = await refreshAll(res.onboardingToken);
      const prog = data.onboardingProgress;
      if (data.partner.approvalStatus === 'DRAFT' && prog) {
        setStep(prog.resumeStep);
        setBanner({
          kind: 'ok',
          text: `Welcome back! ${prog.completedSteps} of 3 required steps saved — continuing right where you left off (Tab ${prog.resumeStep}).`,
        });
      } else {
        setStep(5);
        setBanner({
          kind: 'ok',
          text: `Loaded application (${data.partner.approvalStatus.replace(/_/g, ' ')}).`,
        });
      }
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to open application session',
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
    setErrors({});
    setStep(1);
    setMode('RESUME');
  }

  async function handleSaveTab1(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    setHasExistingDraftConflict(false);
    const localErrs = validateTab1(Boolean(token));
    if (Object.keys(localErrs).length > 0) {
      setErrors(localErrs);
      setBanner({
        kind: 'err',
        text: 'Please fix the highlighted Company, GSTIN/PAN, or Account errors before continuing.',
      });
      return;
    }

    setBusy(true);
    try {
      const gst = profile.gstin.trim().toUpperCase() || undefined;
      const pan = profile.pan.trim().toUpperCase() || undefined;

      if (!token) {
        // 1. Pre-flight check (read-only) — zero DB rows written if invalid or duplicate!
        const phoneParsed = phoneSchema.parse(profile.phone);
        const emailParsed = emailSchema.parse(profile.email);
        const check = await checkPartnerRegistration({
          email: emailParsed,
          phone: phoneParsed,
          gstin: gst,
          pan,
          companyName: profile.companyName.trim(),
        });

        if (!check.valid || check.conflicts.length > 0) {
          const fieldErrs: Record<string, string> = {};
          for (const c of check.conflicts) {
            fieldErrs[c.field || 'form'] = c.message;
          }
          setErrors(fieldErrs);
          if (check.hasExistingDraft) {
            setHasExistingDraftConflict(true);
            setLoginEmail(emailParsed);
          }
          setBanner({
            kind: 'err',
            text: check.conflicts.map((c) => c.message).join(' '),
          });
          return;
        }

        // 2. Save server-side DRAFT (hidden from Admin queue, no email yet)
        const created = await savePartnerDraft({
          companyName: profile.companyName.trim(),
          tradeName: profile.tradeName.trim() || undefined,
          entityType: profile.entityType,
          contactName: profile.contactName.trim(),
          email: emailParsed,
          phone: phoneParsed,
          password: profile.password,
          gstin: gst,
          pan,
          addressLine: profile.addressLine.trim(),
          city: profile.city.trim(),
          state: profile.state.trim(),
          pincode: profile.pincode.trim(),
          teamSize: profile.teamSize,
          maxRadiusKm: profile.maxRadiusKm,
        });

        window.sessionStorage.setItem(SESSION_KEY, created.onboardingToken);
        setToken(created.onboardingToken);
        await refreshAll(created.onboardingToken);
        setErrors({});
        setStep(2);
        setBanner({
          kind: 'ok',
          text: 'Tab 1 saved as a Draft! You can safely close and resume anytime using your email & password.',
        });
      } else {
        await onboardingRequest('/profile', token, {
          method: 'PATCH',
          body: JSON.stringify({
            companyName: profile.companyName.trim(),
            tradeName: profile.tradeName.trim() || undefined,
            entityType: profile.entityType,
            contactName: profile.contactName.trim(),
            gstin: gst,
            pan,
            addressLine: profile.addressLine.trim(),
            city: profile.city.trim(),
            state: profile.state.trim(),
            pincode: profile.pincode.trim(),
            teamSize: profile.teamSize,
            maxRadiusKm: profile.maxRadiusKm,
          }),
        });
        await refreshAll(token);
        setErrors({});
        setStep(2);
        setBanner({ kind: 'ok', text: 'Company profile updated.' });
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.details.length > 0) {
        const mapped: Record<string, string> = {};
        for (const d of err.details) {
          mapped[d.field || 'form'] = d.message;
        }
        setErrors(mapped);
        if (err.code === 'DRAFT_ALREADY_EXISTS') {
          setHasExistingDraftConflict(true);
          setLoginEmail(profile.email.trim().toLowerCase());
        }
      }
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to save company details.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleFileSelect(file: File | null) {
    setDocError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const check = await validateUploadFileClient(file);
    if (!check.ok) {
      setSelectedFile(null);
      setDocError(check.reason);
      setFileInputKey((k) => k + 1);
      return;
    }
    setSelectedFile(file);
  }

  async function handleUploadDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !selectedFile) return;
    setDocError(null);
    setBanner(null);
    if (docExpiresAt && docExpiresAt < todayIso()) {
      setDocError('Expiry date cannot be in the past.');
      return;
    }
    setDocBusy(true);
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
      setFileInputKey((k) => k + 1);
      setBanner({
        kind: doc.scanStatus === 'CLEAN' ? 'ok' : 'err',
        text:
          doc.scanStatus === 'CLEAN'
            ? `${DOC_LABELS[doc.docType] ?? doc.docType} uploaded, scanned CLEAN, and saved to your application!`
            : `Document status: ${doc.scanStatus}. Invalid or flagged files cannot be approved.`,
      });
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setDocBusy(false);
    }
  }

  async function handleSaveFinancials(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBanner(null);
    const localErrs: Record<string, string> = {};
    const annualNum = Number(finForm.annualTurnoverInr);
    const annualPaise = Number.isFinite(annualNum) && annualNum > 0 ? Math.round(annualNum * 100) : -1;
    const netWorthPaise = finForm.netWorthInr.trim()
      ? Math.round(Math.max(0, Number(finForm.netWorthInr) || 0) * 100)
      : undefined;

    if (finForm.bankName.trim().length < 2) localErrs.bankName = 'Bank name is required.';
    if (finForm.accountHolderName.trim().length < 2) {
      localErrs.accountHolderName = 'Account holder name is required.';
    }
    if (!/^\d{8,20}$/.test(finForm.bankAccountNumber.trim())) {
      localErrs.bankAccountNumber = 'Enter a valid bank account number (8–20 digits).';
    }
    if (finForm.bankAccountNumber.trim() !== finForm.confirmAccountNumber.trim()) {
      localErrs.confirmAccountNumber = 'Account numbers do not match.';
    }
    if (!IFSC_REGEX.test(finForm.ifscCode.trim().toUpperCase())) {
      localErrs.ifscCode = 'Enter a valid 11-character IFSC code (e.g. HDFC0001234).';
    }
    if (!finForm.annualTurnoverInr.trim() || annualPaise < 0) {
      localErrs.annualTurnoverInr = 'Enter annual turnover in INR.';
    }
    if (!/^\d{4}-\d{2}$/.test(finForm.financialYear.trim())) {
      localErrs.financialYear = 'Use FY format like 2025-26.';
    }
    if (!finForm.consentGiven) {
      localErrs.consentGiven = 'Consent for financial verification is required.';
    }
    if (Object.keys(localErrs).length > 0) {
      setErrors(localErrs);
      setBanner({ kind: 'err', text: 'Please fix the highlighted bank & financial fields.' });
      return;
    }

    const parsed = partnerFinancialsSchema.safeParse({
      bankName: finForm.bankName.trim(),
      accountHolderName: finForm.accountHolderName.trim(),
      bankAccountNumber: finForm.bankAccountNumber.trim(),
      ifscCode: finForm.ifscCode.trim().toUpperCase(),
      annualTurnoverPaise: annualPaise,
      netWorthPaise,
      turnoverBand: finForm.turnoverBand,
      financialYear: finForm.financialYear.trim(),
      consentGiven: true,
    });
    if (!parsed.success) {
      setBanner({ kind: 'err', text: parsed.error.issues[0]?.message ?? 'Invalid financial details.' });
      return;
    }

    setBusy(true);
    try {
      await onboardingRequest('/financials', token, {
        method: 'PUT',
        body: JSON.stringify(parsed.data),
      });
      await refreshAll(token);
      setFinForm((f) => ({ ...f, bankAccountNumber: '', confirmAccountNumber: '' }));
      setErrors({});
      setStep(4);
      setBanner({ kind: 'ok', text: 'Encrypted bank & financial details saved.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  }

  function toggleService(code: string) {
    setServiceDrafts((prev) =>
      prev.some((s) => s.code === code)
        ? prev.filter((s) => s.code !== code)
        : [...prev, { code, experienceYears: 2 }],
    );
  }

  async function handleSaveServices() {
    if (!token || serviceDrafts.length === 0) return;
    setBanner(null);
    setBusy(true);
    try {
      await onboardingRequest('/services', token, {
        method: 'PUT',
        body: JSON.stringify({
          services: serviceDrafts.map((s) => ({
            serviceCategoryCode: s.code,
            experienceYears: Math.max(1, Math.min(50, s.experienceYears || 1)),
          })),
        }),
      });
      await refreshAll(token);
      setBanner({ kind: 'ok', text: 'Product lines saved.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCoverage(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (!/^\d{6}$/.test(covPincode.trim())) {
      setBanner({ kind: 'err', text: 'Enter a valid 6-digit pincode for coverage.' });
      return;
    }
    setBanner(null);
    setBusy(true);
    try {
      // Auto-save selected services alongside coverage so Tab 4 completes cleanly
      if (serviceDrafts.length > 0 && (dossier?.services.length ?? 0) === 0) {
        await onboardingRequest('/services', token, {
          method: 'PUT',
          body: JSON.stringify({
            services: serviceDrafts.map((s) => ({
              serviceCategoryCode: s.code,
              experienceYears: Math.max(1, Math.min(50, s.experienceYears || 1)),
            })),
          }),
        });
      }
      await onboardingRequest('/coverage', token, {
        method: 'POST',
        body: JSON.stringify({
          pincode: covPincode.trim(),
          radiusKm: covRadius,
          label: covLabel.trim() || undefined,
        }),
      });
      await refreshAll(token);
      setCovPincode('');
      setCovLabel('');
      setBanner({ kind: 'ok', text: `Coverage zone added (${covRadius} km).` });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Coverage add failed' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveCoverage(id: string) {
    if (!token) return;
    try {
      await onboardingRequest(`/coverage/${id}`, token, { method: 'DELETE' });
      await refreshAll(token);
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Remove failed' });
    }
  }

  async function handleSubmitApplication() {
    if (!token) return;
    if (!acceptTerms) {
      setErrors((p) => ({ ...p, acceptTerms: 'Please confirm the declaration & terms before submitting.' }));
      return;
    }
    setBanner(null);
    setBusy(true);
    try {
      const res = await onboardingRequest<{ adminNotified?: boolean }>('/submit', token, {
        method: 'POST',
        body: JSON.stringify({ strict: true, acceptTerms: true }),
      });
      setLastAdminNotified(Boolean(res?.adminNotified));
      await refreshAll(token);
      setBanner({
        kind: 'ok',
        text: res?.adminNotified
          ? 'Application verified & submitted! Admin notified via Brevo email.'
          : 'Application verified & submitted! Automated KYB checks executed and routed to Admin queue.',
      });
    } catch (err) {
      setBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Submission failed',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSendReply() {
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

  const isDraft = dossier?.partner.approvalStatus === 'DRAFT';
  const isSubmitted = dossier?.partner.approvalStatus === 'PENDING_REVIEW';
  const allReady =
    Boolean(dossier) &&
    missingDocs.length === 0 &&
    (dossier?.services.length ?? 0) > 0 &&
    (dossier?.coverages.length ?? 0) > 0;

  return (
    <div className="min-h-screen bg-canvas px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas-card px-5 py-4 shadow-soft">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-navy-900 to-tealBrand-700 text-white shadow-royal">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-ink-950">
                AnexTicket Partner Registration &amp; KYB Onboarding
              </h1>
              <p className="text-xs text-ink-500">
                Save progress per tab · Resume anytime from the exact step you stopped
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!token && (
              <div className="flex rounded-xl border border-line bg-canvas-well p-1 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setMode('NEW');
                    setBanner(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                    mode === 'NEW' ? 'bg-navy-900 text-white shadow-sm' : 'text-ink-600 hover:text-ink-950'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" /> New Partner
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('RESUME');
                    setBanner(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    mode === 'RESUME' ? 'bg-navy-900 text-white shadow-sm' : 'text-ink-600 hover:text-ink-950'
                  }`}
                >
                  Resume Draft / Status
                </button>
              </div>
            )}
            <Link href="/?tab=PARTNER" className="btn-ghost text-xs">
              <ArrowLeft className="h-3.5 w-3.5" /> Sign In
            </Link>
            {token && (
              <button type="button" onClick={handleSignOut} className="btn-ghost text-xs">
                <LogOut className="h-3.5 w-3.5" /> Save &amp; Exit
              </button>
            )}
          </div>
        </header>

        {/* Floating Toast Notification */}
        {banner && (
          <div
            role="alert"
            aria-live="assertive"
            className={`fixed right-4 top-4 z-50 w-[min(92vw,390px)] animate-fade-up rounded-2xl border p-3.5 text-xs font-medium shadow-panel backdrop-blur-sm ${
              banner.kind === 'ok'
                ? 'border-signalGreen-600/35 bg-signalGreen-50/95 text-signalGreen-800'
                : banner.kind === 'warn'
                  ? 'border-coral-500/35 bg-coral-50/95 text-coral-800'
                  : 'border-signalRed-500/35 bg-signalRed-50/95 text-signalRed-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {banner.kind === 'err' ? (
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-signalRed-600" />
              ) : banner.kind === 'warn' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-coral-600" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-signalGreen-600" />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <p className="leading-snug">{banner.text}</p>
                {hasExistingDraftConflict && !token && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('RESUME');
                      setHasExistingDraftConflict(false);
                      setBanner(null);
                    }}
                    className="inline-flex items-center rounded-lg bg-navy-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-navy-800"
                  >
                    Resume Saved Draft →
                  </button>
                )}
              </div>
              <button
                type="button"
                aria-label="Close notification"
                onClick={() => setBanner(null)}
                className="shrink-0 rounded-md p-0.5 opacity-60 transition hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* RESUME LOGIN CARD */}
        {!token && mode === 'RESUME' ? (
          <section className="mx-auto max-w-md rounded-3xl border border-line bg-canvas-card p-6 shadow-panel">
            <h2 className="text-lg font-bold text-ink-950">Resume Draft or Check Status</h2>
            <p className="mt-1 text-xs text-ink-500">
              Sign in with the email &amp; password from Tab 1. You&apos;ll automatically jump back to the exact tab where you stopped — with all saved docs, financials, and coverage intact.
            </p>
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-ink-900">
                  Registered Business Email
                </label>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="ops@yourcompany.in"
                  className="input-light text-xs"
                />
              </div>
              <PasswordField
                id="apply-password"
                label="Password"
                placeholder="Enter your password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
              />
              <button type="submit" disabled={busy} className="btn-royal w-full text-xs">
                {busy ? 'Loading your progress…' : 'Continue My Application'} <ArrowRight className="h-4 w-4" />
              </button>
            </form>
            <p className="mt-4 text-center text-[11px] text-ink-500">
              New service partner?{' '}
              <button
                type="button"
                onClick={() => {
                  setMode('NEW');
                  setBanner(null);
                }}
                className="font-bold text-navy-900 hover:underline"
              >
                Start registration
              </button>
            </p>
          </section>
        ) : (
          <div className="space-y-4">
            {/* Live Progress Status Strip */}
            {dossier && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas-card p-4 shadow-soft">
                <div>
                  <div className="text-sm font-bold text-ink-950">{dossier.partner.legalName}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-600">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        isSubmitted
                          ? 'bg-signalGreen-50 text-signalGreen-700'
                          : 'bg-coral-50 text-coral-600'
                      }`}
                    >
                      <Clock className="h-3 w-3" /> {dossier.partner.approvalStatus.replace(/_/g, ' ')}
                    </span>
                    <span>Progress: {progress?.completedSteps ?? 1}/3 required steps done</span>
                    <span>Docs: {dossier.documents.length}</span>
                    <span>Financials: {dossier.hasFinancials ? 'Added' : 'Optional'}</span>
                    <span>Zones: {dossier.coverages.length}</span>
                    {isDraft && (
                      <span className="text-[11px] text-ink-500">
                        · Admin is notified only after Tab 5 submit
                      </span>
                    )}
                  </div>
                </div>
                {progress && isDraft && (
                  <button
                    type="button"
                    onClick={() => setStep(progress.resumeStep)}
                    className="btn-teal py-1.5 text-xs"
                  >
                    {progress.resumeStep === 5
                      ? 'Go to Final Submit'
                      : `Continue Tab ${progress.resumeStep}`}{' '}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* 5-Tab Bar with Real DB Completion Checkmarks */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = step === t.id;
                const locked = !token && t.id > 1;
                const done =
                  Boolean(dossier) &&
                  ((t.id === 1 && (progress?.companyComplete ?? true)) ||
                    (t.id === 2 && Boolean(progress?.documentsComplete)) ||
                    (t.id === 3 && Boolean(progress?.financialsComplete)) ||
                    (t.id === 4 && Boolean(progress?.coverageComplete)) ||
                    (t.id === 5 && isSubmitted));

                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      if (!locked) {
                        setStep(t.id);
                        setBanner(null);
                      }
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                      active
                        ? 'border-navy-900 bg-navy-900 text-white shadow-royal'
                        : done
                          ? 'border-signalGreen-600/35 bg-signalGreen-50 text-signalGreen-700 hover:border-signalGreen-600/60'
                          : locked
                            ? 'cursor-not-allowed border-line bg-canvas-well text-ink-400 opacity-70'
                            : 'border-line bg-canvas-card text-ink-700 hover:border-navy-900/30'
                    }`}
                  >
                    {done && !active ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {t.id}. {t.short}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: Company & Account */}
            {step === 1 && (
              <form onSubmit={handleSaveTab1} className="glass-panel space-y-4 p-5 text-xs">
                <div>
                  <h2 className="text-sm font-bold text-ink-950">
                    Tab 1 · Company, Account &amp; Tax Details
                  </h2>
                  <p className="mt-0.5 text-[11px] text-ink-500">
                    {token
                      ? 'Update your company profile anytime before submitting.'
                      : 'Validated completely before saving! Once valid, your application saves as a Draft so you can leave and resume right from Tab 2.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="p-company" className="mb-1 block font-semibold text-ink-900">
                      Company Legal Name *
                    </label>
                    <input
                      id="p-company"
                      className="input-light text-xs"
                      placeholder="Apex Security Systems Pvt Ltd"
                      value={profile.companyName}
                      onChange={(e) => updateProfile('companyName', e.target.value)}
                    />
                    {errors.companyName && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.companyName}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="p-trade" className="mb-1 block font-semibold text-ink-900">
                      Trade / Brand Name
                    </label>
                    <input
                      id="p-trade"
                      className="input-light text-xs"
                      placeholder="ApexSec (optional)"
                      value={profile.tradeName}
                      onChange={(e) => updateProfile('tradeName', e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="p-entity" className="mb-1 block font-semibold text-ink-900">
                      Entity Type *
                    </label>
                    <select
                      id="p-entity"
                      className="input-light text-xs"
                      value={profile.entityType}
                      onChange={(e) =>
                        updateProfile('entityType', e.target.value as (typeof PARTNER_ENTITY_TYPES)[number])
                      }
                    >
                      {PARTNER_ENTITY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="p-contact" className="mb-1 block font-semibold text-ink-900">
                      Primary Contact Name *
                    </label>
                    <input
                      id="p-contact"
                      className="input-light text-xs"
                      placeholder="Rohan Kulkarni"
                      value={profile.contactName}
                      onChange={(e) => updateProfile('contactName', e.target.value)}
                    />
                    {errors.contactName && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.contactName}</p>
                    )}
                  </div>

                  <PhoneInput
                    id="p-phone"
                    label="Mobile Number *"
                    value={profile.phone}
                    disabled={Boolean(token)}
                    onChange={(v) => updateProfile('phone', v)}
                    error={errors.phone}
                  />
                  <div>
                    <label htmlFor="p-email" className="mb-1.5 block text-xs font-semibold text-ink-900">
                      Business Email *
                    </label>
                    <input
                      id="p-email"
                      type="email"
                      disabled={Boolean(token)}
                      className="input-light py-2.5 text-xs disabled:opacity-60"
                      placeholder="ops@company.in"
                      value={profile.email}
                      onChange={(e) => updateProfile('email', e.target.value)}
                    />
                    {errors.email && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.email}</p>
                    )}
                  </div>

                  {!token && (
                    <>
                      <PasswordField
                        id="p-password"
                        label="Create Password *"
                        placeholder="Strong password (8+ chars)"
                        autoComplete="new-password"
                        showStrength
                        strengthValue={profile.password}
                        value={profile.password}
                        onChange={(e) => updateProfile('password', e.target.value)}
                        error={errors.password}
                      />
                      <PasswordField
                        id="p-confirm-password"
                        label="Confirm Password *"
                        placeholder="Re-enter password"
                        autoComplete="new-password"
                        value={profile.confirmPassword}
                        onChange={(e) => updateProfile('confirmPassword', e.target.value)}
                        error={errors.confirmPassword}
                      />
                    </>
                  )}

                  <div>
                    <label htmlFor="p-gstin" className="mb-1 block font-semibold text-ink-900">
                      GSTIN <span className="font-normal text-ink-500">(optional, recommended)</span>
                    </label>
                    <input
                      id="p-gstin"
                      maxLength={15}
                      placeholder="33AAACA1234A1Z5"
                      className="input-light font-mono text-xs uppercase"
                      value={profile.gstin}
                      onChange={(e) =>
                        updateProfile('gstin', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15))
                      }
                    />
                    {errors.gstin && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.gstin}</p>
                    )}
                    {!errors.gstin && gstinWarning && (
                      <p className="mt-1 flex items-center gap-1 text-[10px] font-medium text-coral-600">
                        <AlertTriangle className="h-3 w-3 shrink-0" /> {gstinWarning}
                      </p>
                    )}
                    {!errors.gstin &&
                      !gstinWarning &&
                      profile.gstin.length === 15 &&
                      GSTIN_REGEX.test(profile.gstin) &&
                      isValidGstinStateCode(profile.gstin) && (
                        <p className="mt-1 flex items-center gap-1 text-[10px] font-medium text-signalGreen-700">
                          <CheckCircle2 className="h-3 w-3 shrink-0" /> Valid GSTIN format &amp; state code.
                        </p>
                      )}
                  </div>
                  <div>
                    <label htmlFor="p-pan" className="mb-1 block font-semibold text-ink-900">
                      PAN <span className="font-normal text-ink-500">(optional, matched with GSTIN)</span>
                    </label>
                    <input
                      id="p-pan"
                      maxLength={10}
                      placeholder="AAACA1234A"
                      className="input-light font-mono text-xs uppercase"
                      value={profile.pan}
                      onChange={(e) =>
                        updateProfile('pan', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))
                      }
                    />
                    {errors.pan && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.pan}</p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="p-addr" className="mb-1 block font-semibold text-ink-900">
                      Registered Office Address *
                    </label>
                    <input
                      id="p-addr"
                      className="input-light text-xs"
                      placeholder="42 Mount Road, Guindy"
                      value={profile.addressLine}
                      onChange={(e) => updateProfile('addressLine', e.target.value)}
                    />
                    {errors.addressLine && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.addressLine}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="p-pin" className="mb-1 block font-semibold text-ink-900">
                      Pincode * (auto-fills City &amp; State)
                    </label>
                    <input
                      id="p-pin"
                      maxLength={6}
                      inputMode="numeric"
                      className="input-light font-mono text-xs"
                      placeholder="600032"
                      value={profile.pincode}
                      onChange={(e) =>
                        updateProfile('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                    />
                    {errors.pincode && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.pincode}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="p-team" className="mb-1 block font-semibold text-ink-900">
                      Field Technician Count *
                    </label>
                    <input placeholder="e.g. 12"
                      id="p-team"
                      type="number"
                      min={1}
                      max={5000}
                      className="input-light font-mono text-xs"
                      value={profile.teamSize}
                      onChange={(e) => updateProfile('teamSize', Number(e.target.value) || 0)}
                    />
                    {errors.teamSize && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.teamSize}</p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <PincodeLookupFeedback
                      pincode={profile.pincode}
                      compact
                      onResolved={(rec) => {
                        setProfile((prev) => ({
                          ...prev,
                          city: rec.district,
                          state: rec.state,
                        }));
                        clearError('city');
                        clearError('state');
                      }}
                      onOfficeSelected={(rec) => {
                        setProfile((prev) => ({
                          ...prev,
                          addressLine: prev.addressLine.trim() ? prev.addressLine : rec.officeName,
                        }));
                        clearError('addressLine');
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="p-city" className="mb-1 block font-semibold text-ink-900">
                      City *
                    </label>
                    <input placeholder="e.g. Chennai"
                      id="p-city"
                      className="input-light text-xs"
                      value={profile.city}
                      onChange={(e) => updateProfile('city', e.target.value)}
                    />
                    {errors.city && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.city}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="p-state" className="mb-1 block font-semibold text-ink-900">
                      State *
                    </label>
                    <input placeholder="e.g. Tamil Nadu"
                      id="p-state"
                      className="input-light text-xs"
                      value={profile.state}
                      onChange={(e) => updateProfile('state', e.target.value)}
                    />
                    {errors.state && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.state}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  {!token ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('RESUME');
                        setBanner(null);
                      }}
                      className="text-[11px] font-bold text-tealBrand-700 hover:underline"
                    >
                      Already started a draft? Resume →
                    </button>
                  ) : (
                    <span className="text-[11px] text-ink-500">
                      Draft ID: <span className="font-mono font-bold text-navy-900">{dossier?.partner.id.slice(0, 8).toUpperCase()}</span>
                    </span>
                  )}
                  <button type="submit" disabled={busy} className="btn-royal text-xs">
                    {busy ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Validating &amp; Saving…
                      </>
                    ) : (
                      <>
                        {token ? 'Save & Next: Documents' : 'Validate, Save Draft & Continue'}{' '}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* TAB 2: Documents & Verification */}
            {step === 2 && token && dossier && (
              <div className="glass-panel space-y-4 p-5 text-xs">
                <div>
                  <h2 className="text-sm font-bold text-ink-950">
                    Tab 2 · KYB Documents &amp; Pre-Submit Verification
                  </h2>
                  <p className="mt-0.5 text-[11px] text-ink-500">
                    Each uploaded file is magic-byte checked, malware scanned, and saved to your Draft right away — leave anytime and your verified documents stay here.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {requiredDocs.map((dt) => {
                    const cleanDoc = dossier.documents.find(
                      (d) => d.docType === dt && d.scanStatus === 'CLEAN' && d.reviewStatus !== 'REJECTED',
                    );
                    return (
                      <div
                        key={dt}
                        onClick={() => setDocType(dt)}
                        className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 transition ${
                          cleanDoc
                            ? 'border-signalGreen-600/35 bg-signalGreen-50'
                            : docType === dt
                              ? 'border-navy-900 bg-navy-50/60'
                              : 'border-coral-500/30 bg-coral-50/60'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-ink-950">
                            {DOC_LABELS[dt] ?? dt.replace(/_/g, ' ')} *
                          </div>
                          <div className="text-[10px] text-ink-600">
                            {cleanDoc
                              ? `${cleanDoc.originalName} (${formatBytes(cleanDoc.sizeBytes)})`
                              : 'Required — click to upload'}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            cleanDoc
                              ? 'bg-signalGreen-600 text-white'
                              : 'bg-coral-500/20 text-coral-700'
                          }`}
                        >
                          {cleanDoc ? 'CLEAN' : 'MISSING'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <form
                  onSubmit={handleUploadDoc}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-line bg-canvas-well/60 p-4 sm:grid-cols-2"
                >
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Document Type</label>
                    <select
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                      className="input-light bg-canvas-card text-xs"
                    >
                      {partnerDocumentTypes.map((dt) => (
                        <option key={dt} value={dt}>
                          {DOC_LABELS[dt] ?? dt.replace(/_/g, ' ')}
                          {requiredDocs.includes(dt) ? ' (Required)' : ' (Optional)'}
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
                      min={todayIso()}
                      value={docExpiresAt}
                      onChange={(e) => setDocExpiresAt(e.target.value)}
                      className="input-light bg-canvas-card text-xs"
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
                      className="input-light bg-canvas-card font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">
                      Select File (PDF/JPG/PNG/WebP · max 10 MB)
                    </label>
                    <input
                      key={fileInputKey}
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleFileSelect(e.target.files?.[0] ?? null)}
                      className="input-light bg-canvas-card py-1.5 text-xs"
                    />
                  </div>
                  {docError && (
                    <div className="rounded-lg border border-signalRed-500/30 bg-signalRed-50 px-3 py-2 text-[11px] font-medium text-signalRed-700 sm:col-span-2">
                      {docError}
                    </div>
                  )}
                  <div className="flex justify-end sm:col-span-2">
                    <button
                      type="submit"
                      disabled={docBusy || !selectedFile}
                      className="btn-teal text-xs disabled:opacity-50"
                    >
                      {docBusy ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" /> Uploading &amp; Scanning…
                        </>
                      ) : (
                        <>
                          <FileCheck2 className="h-4 w-4" /> Upload &amp; Verify
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {dossier.documents.length > 0 && (
                  <div className="divide-y divide-line-soft rounded-xl border border-line bg-canvas-card">
                    {dossier.documents.map((d) => (
                      <div key={d.id} className="flex items-center justify-between p-3">
                        <div>
                          <div className="font-bold text-ink-950">
                            {DOC_LABELS[d.docType] ?? d.docType.replace(/_/g, ' ')}
                          </div>
                          <div className="text-[11px] text-ink-500">
                            {d.originalName} · {formatBytes(d.sizeBytes)}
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
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button type="button" onClick={() => setStep(1)} className="btn-ghost text-xs">
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (missingDocs.length > 0) {
                        setBanner({
                          kind: 'err',
                          text: `Upload & verify required documents first: ${missingDocs
                            .map((d) => DOC_LABELS[d] ?? d.replace(/_/g, ' '))
                            .join(', ')}.`,
                        });
                        return;
                      }
                      setBanner(null);
                      setStep(3);
                    }}
                    className="btn-royal text-xs"
                  >
                    Next: Bank &amp; Financials <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: Bank & Financials (Optional) */}
            {step === 3 && token && dossier && (
              <form onSubmit={handleSaveFinancials} className="glass-panel space-y-4 p-5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-ink-950">
                      Tab 3 · Bank &amp; Financial Details{' '}
                      <span className="ml-1 rounded-full bg-canvas-well px-2 py-0.5 text-[10px] font-bold text-ink-600">
                        OPTIONAL
                      </span>
                    </h2>
                    <p className="mt-0.5 text-[11px] text-ink-500">
                      You can skip this step now and submit your application — bank &amp; turnover details can be added later during verification or before payouts (encrypted with AES-256-GCM).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setErrors({});
                      setBanner(null);
                      setStep(4);
                    }}
                    className="btn-ghost py-1.5 text-xs"
                  >
                    Skip for now <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                {financials && (
                  <div className="surface-well flex flex-wrap items-center justify-between gap-3 p-3 text-[11px]">
                    <div className="flex flex-wrap gap-4">
                      <span>
                        Saved: <strong>{financials.bankName}</strong> •••• {financials.bankAccountLast4}
                      </span>
                      <span>IFSC: {financials.ifscPrefix}••••</span>
                      <span>Turnover: {formatInr(financials.annualTurnoverPaise)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="font-bold text-tealBrand-700 hover:underline"
                    >
                      Keep Saved &amp; Continue →
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Bank Name *</label>
                    <input
                      className="input-light text-xs"
                      placeholder="HDFC Bank"
                      value={finForm.bankName}
                      onChange={(e) => {
                        setFinForm({ ...finForm, bankName: e.target.value });
                        clearError('bankName');
                      }}
                    />
                    {errors.bankName && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.bankName}</p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Account Holder Name *</label>
                    <input placeholder="As printed on the passbook / cheque"
                      className="input-light text-xs"
                      value={finForm.accountHolderName}
                      onChange={(e) => {
                        setFinForm({ ...finForm, accountHolderName: e.target.value });
                        clearError('accountHolderName');
                      }}
                    />
                    {errors.accountHolderName && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">
                        {errors.accountHolderName}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Account Number *</label>
                    <input
                      inputMode="numeric"
                      placeholder="8–20 digits"
                      className="input-light font-mono text-xs"
                      value={finForm.bankAccountNumber}
                      onChange={(e) => {
                        setFinForm({
                          ...finForm,
                          bankAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 20),
                        });
                        clearError('bankAccountNumber');
                      }}
                    />
                    {errors.bankAccountNumber && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">
                        {errors.bankAccountNumber}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">
                      Confirm Account Number *
                    </label>
                    <input
                      inputMode="numeric"
                      placeholder="Re-enter account number"
                      className="input-light font-mono text-xs"
                      value={finForm.confirmAccountNumber}
                      onChange={(e) => {
                        setFinForm({
                          ...finForm,
                          confirmAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 20),
                        });
                        clearError('confirmAccountNumber');
                      }}
                    />
                    {errors.confirmAccountNumber && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">
                        {errors.confirmAccountNumber}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">IFSC Code *</label>
                    <input
                      maxLength={11}
                      placeholder="HDFC0001234"
                      className="input-light font-mono text-xs uppercase"
                      value={finForm.ifscCode}
                      onChange={(e) => {
                        setFinForm({
                          ...finForm,
                          ifscCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11),
                        });
                        clearError('ifscCode');
                      }}
                    />
                    {errors.ifscCode && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">{errors.ifscCode}</p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">
                      Annual Turnover (INR) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="5000000"
                      className="input-light font-mono text-xs"
                      value={finForm.annualTurnoverInr}
                      onChange={(e) => {
                        setFinForm({ ...finForm, annualTurnoverInr: e.target.value });
                        clearError('annualTurnoverInr');
                      }}
                    />
                    {errors.annualTurnoverInr && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">
                        {errors.annualTurnoverInr}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Turnover Band *</label>
                    <select
                      className="input-light text-xs"
                      value={finForm.turnoverBand}
                      onChange={(e) =>
                        setFinForm({
                          ...finForm,
                          turnoverBand: e.target.value as typeof finForm.turnoverBand,
                        })
                      }
                    >
                      <option value="UNDER_50L">Under ₹50 Lakh</option>
                      <option value="50L_TO_2CR">₹50L – ₹2 Cr</option>
                      <option value="2CR_TO_10CR">₹2 Cr – ₹10 Cr</option>
                      <option value="10CR_TO_50CR">₹10 Cr – ₹50 Cr</option>
                      <option value="ABOVE_50CR">Above ₹50 Cr</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-ink-900">Financial Year *</label>
                    <input
                      placeholder="2025-26"
                      className="input-light font-mono text-xs"
                      value={finForm.financialYear}
                      onChange={(e) => {
                        setFinForm({ ...finForm, financialYear: e.target.value });
                        clearError('financialYear');
                      }}
                    />
                    {errors.financialYear && (
                      <p className="mt-1 text-[10px] font-medium text-signalRed-600">
                        {errors.financialYear}
                      </p>
                    )}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-semibold text-ink-900">
                      Net Worth (INR, optional)
                    </label>
                    <input placeholder="e.g. 2500000"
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
                    onChange={(e) => {
                      setFinForm({ ...finForm, consentGiven: e.target.checked });
                      clearError('consentGiven');
                    }}
                    className="mt-0.5 accent-navy-900"
                  />
                  <span>
                    I consent to AnexSECURE encrypting and verifying these bank &amp; financial details solely for partner due diligence.
                  </span>
                </label>
                {errors.consentGiven && (
                  <p className="text-[10px] font-medium text-signalRed-600">{errors.consentGiven}</p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button type="button" onClick={() => setStep(2)} className="btn-ghost text-xs">
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setErrors({});
                        setBanner(null);
                        setStep(4);
                      }}
                      className="btn-ghost text-xs"
                    >
                      Skip &amp; Continue
                    </button>
                    <button type="submit" disabled={busy} className="btn-royal text-xs">
                      {busy ? 'Saving…' : 'Save & Next: Services & Coverage'}{' '}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 4: Services & Coverage */}
            {step === 4 && token && dossier && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="glass-panel space-y-3 p-5 text-xs">
                  <h2 className="text-sm font-bold text-ink-950">Tab 4a · Product Lines</h2>
                  <div className="space-y-2">
                    {productLines.codes.map((cat) => {
                      const existing = serviceDrafts.find((s) => s.code === cat);
                      return (
                        <div
                          key={cat}
                          className={`flex items-center justify-between rounded-xl border p-3 ${
                            existing ? 'border-navy-900 bg-navy-50/60' : 'border-line bg-canvas-well'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleService(cat)}
                            className="flex items-center gap-2 font-bold text-ink-950"
                          >
                            <input type="checkbox" readOnly checked={Boolean(existing)} className="accent-navy-900" />
                            {productLines.label(cat)} <span className="font-semibold text-ink-500">({cat})</span>
                          </button>
                          {existing && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-ink-600">Exp (yrs):</span>
                              <input placeholder="Years"
                                type="number"
                                min={1}
                                max={50}
                                value={existing.experienceYears}
                                onChange={(e) =>
                                  setServiceDrafts((prev) =>
                                    prev.map((s) =>
                                      s.code === cat
                                        ? { ...s, experienceYears: Math.max(1, Number(e.target.value) || 1) }
                                        : s,
                                    ),
                                  )
                                }
                                className="input-light w-16 py-1 text-center font-mono text-xs"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    disabled={busy || serviceDrafts.length === 0}
                    onClick={() => void handleSaveServices()}
                    className="btn-royal py-2 text-xs disabled:opacity-50"
                  >
                    Save Product Lines
                  </button>
                </div>

                <div className="glass-panel space-y-3 p-5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-ink-950">
                      Tab 4b · Smart Coverage Zones *
                    </h2>
                    {dossier.partner.pincode && /^\d{6}$/.test(dossier.partner.pincode) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCovPincode(dossier.partner.pincode || '');
                          setCovLabel(`${dossier.partner.city || 'Head Office'} Zone`);
                        }}
                        className="rounded-lg bg-tealBrand-50 px-2.5 py-1 text-[10px] font-bold text-tealBrand-700 hover:bg-tealBrand-100"
                      >
                        Use Office PIN ({dossier.partner.pincode})
                      </button>
                    )}
                  </div>
                  <form onSubmit={handleAddCoverage} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      maxLength={6}
                      inputMode="numeric"
                      placeholder="Pincode"
                      className="input-light font-mono text-xs"
                      value={covPincode}
                      onChange={(e) => {
                        const next = e.target.value.replace(/\D/g, '').slice(0, 6);
                        setCovPincode(next);
                        if (next !== covPincode) setCovLabel('');
                      }}
                    />
                    <select
                      className="input-light text-xs"
                      value={covRadius}
                      onChange={(e) => setCovRadius(Number(e.target.value) as 10 | 25 | 50)}
                    >
                      {serviceRanges.map((km) => (
                        <option key={km} value={km}>
                          {km} km
                        </option>
                      ))}
                    </select>
                    <button type="submit" disabled={busy} className="btn-teal py-2 text-xs">
                      <Plus className="h-3.5 w-3.5" /> Add Zone
                    </button>
                    <input
                      placeholder="Label (e.g. Guindy Industrial Estate)"
                      className="input-light text-xs sm:col-span-3"
                      value={covLabel}
                      onChange={(e) => setCovLabel(e.target.value)}
                    />
                    <div className="sm:col-span-3">
                      <PincodeLookupFeedback
                        pincode={covPincode}
                        compact
                        onResolved={(rec) => setCovLabel(`${rec.officeName}, ${rec.district}`)}
                        onOfficeSelected={(rec) =>
                          setCovLabel(`${rec.officeName}, ${rec.district}`)
                        }
                      />
                    </div>
                  </form>
                  <div className="space-y-2">
                    {dossier.coverages.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-line p-4 text-center text-ink-500">
                        Add at least 1 coverage pincode zone.
                      </div>
                    ) : (
                      dossier.coverages.map((c) => (
                        <div key={c.id} className="surface-well flex items-center justify-between p-2.5">
                          <div>
                            <span className="font-mono font-bold text-navy-900">{c.pincode}</span>{' '}
                            {c.label} · {c.radiusKm} km
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRemoveCoverage(c.id)}
                            className="text-signalRed-600 hover:opacity-80"
                            aria-label="Remove coverage"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 lg:col-span-2">
                  <button type="button" onClick={() => setStep(3)} className="btn-ghost text-xs">
                    <ArrowLeft className="h-3.5 w-3.5" /> Back
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (serviceDrafts.length > 0 && dossier.services.length === 0) {
                        await handleSaveServices();
                      }
                      setStep(5);
                    }}
                    className="btn-royal text-xs"
                  >
                    Next: Review &amp; Submit <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* TAB 5: Review, Verify, Submit & Admin Q&A */}
            {step === 5 && token && dossier && (
              <div className="space-y-4">
                <div className="glass-panel space-y-4 p-5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-ink-950">
                        Tab 5 · Final Verification &amp; Submit
                      </h2>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        {isSubmitted
                          ? 'Your complete application is submitted and awaiting AnexSECURE Admin approval.'
                          : 'Review all required sections (Bank & Financials is optional). Submitting moves your Draft to PENDING REVIEW, runs KYB checks, and notifies Admin via Brevo email.'}
                      </p>
                    </div>
                    {isSubmitted && lastAdminNotified !== null && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-signalGreen-50 px-3 py-1 text-[11px] font-bold text-signalGreen-700">
                        <MailCheck className="h-3.5 w-3.5" />
                        {lastAdminNotified ? 'Admin Emailed (Brevo)' : 'Queued in Admin Portal'}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="surface-well space-y-1 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink-950">1. Company &amp; Tax</span>
                        <button type="button" onClick={() => setStep(1)} className="text-[11px] font-bold text-royal-700 hover:underline">
                          Edit
                        </button>
                      </div>
                      <div className="text-ink-700">
                        <div><strong>{dossier.partner.legalName}</strong> ({dossier.partner.entityType.replace(/_/g, ' ')})</div>
                        <div>{dossier.partner.owner?.fullName} · {dossier.partner.contactPhone}</div>
                        <div>{dossier.partner.contactEmail}</div>
                        <div className="font-mono text-[11px]">
                          GSTIN: {dossier.partner.gstin || '—'} · PAN: {dossier.partner.pan || '—'}
                        </div>
                      </div>
                    </div>

                    <div className="surface-well space-y-1 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink-950">2. Documents ({dossier.documents.length})</span>
                        <button type="button" onClick={() => setStep(2)} className="text-[11px] font-bold text-royal-700 hover:underline">
                          Edit
                        </button>
                      </div>
                      {missingDocs.length === 0 ? (
                        <div className="font-semibold text-signalGreen-700">
                          ✓ All required documents uploaded &amp; scanned CLEAN
                        </div>
                      ) : (
                        <div className="text-coral-700">
                          Missing: {missingDocs.map((d) => DOC_LABELS[d] ?? d.replace(/_/g, ' ')).join(', ')}
                        </div>
                      )}
                    </div>

                    <div className="surface-well space-y-1 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink-950">3. Bank &amp; Financials (Optional)</span>
                        <button type="button" onClick={() => setStep(3)} className="text-[11px] font-bold text-royal-700 hover:underline">
                          {dossier.hasFinancials ? 'Edit' : 'Add'}
                        </button>
                      </div>
                      <div className={dossier.hasFinancials ? 'text-signalGreen-700 font-semibold' : 'text-ink-600'}>
                        {dossier.hasFinancials && financials
                          ? `✓ ${financials.bankName} ••••${financials.bankAccountLast4} (${financials.turnoverBand.replace(/_/g, ' ')})`
                          : 'Skipped (optional) — can be added later'}
                      </div>
                    </div>

                    <div className="surface-well space-y-1 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink-950">4. Services &amp; Coverage</span>
                        <button type="button" onClick={() => setStep(4)} className="text-[11px] font-bold text-royal-700 hover:underline">
                          Edit
                        </button>
                      </div>
                      <div className={dossier.services.length > 0 && dossier.coverages.length > 0 ? 'text-signalGreen-700 font-semibold' : 'text-coral-700'}>
                        {dossier.services.length > 0 ? dossier.services.map((s) => s.serviceCategoryCode).join(', ') : 'No services'} · {dossier.coverages.length} zone(s)
                      </div>
                    </div>
                  </div>

                  {dossier.kybChecks.length > 0 && (
                    <div>
                      <div className="mb-2 font-bold text-ink-950">Automated KYB Pre-Checks</div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        {dossier.kybChecks.slice(0, 5).map((chk) => (
                          <div
                            key={chk.id}
                            className={`rounded-lg border px-2.5 py-2 text-center ${
                              chk.status === 'PASSED'
                                ? 'border-signalGreen-600/30 bg-signalGreen-50 text-signalGreen-700'
                                : 'border-coral-500/30 bg-coral-50 text-coral-700'
                            }`}
                          >
                            <div className="text-[10px] font-bold">{chk.checkType}</div>
                            <div className="text-[10px]">{chk.status.replace(/_/g, ' ')}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {!isSubmitted && (
                    <>
                      <label className="flex items-start gap-2 rounded-xl border border-line bg-canvas-well p-3 text-[11px] text-ink-800">
                        <input
                          type="checkbox"
                          checked={acceptTerms}
                          onChange={(e) => {
                            setAcceptTerms(e.target.checked);
                            clearError('acceptTerms');
                          }}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-navy-900"
                        />
                        <span>
                          I confirm that all company, tax, document, financial, and coverage details are accurate and authentic. I agree to AnexSECURE Partner Onboarding, KYB verification, and service target-time terms.
                        </span>
                      </label>
                      {errors.acceptTerms && (
                        <p className="text-[10px] font-medium text-signalRed-600">{errors.acceptTerms}</p>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button type="button" onClick={() => setStep(4)} className="btn-ghost text-xs">
                          <ArrowLeft className="h-3.5 w-3.5" /> Back
                        </button>
                        <button
                          type="button"
                          disabled={busy || !allReady || !acceptTerms}
                          onClick={() => void handleSubmitApplication()}
                          className="btn-teal px-5 py-2.5 text-xs disabled:opacity-50"
                        >
                          {busy ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" /> Submitting &amp; Notifying Admin…
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-4 w-4" />
                              {dossier.partner.approvalStatus === 'INFO_REQUESTED'
                                ? 'Resubmit for Admin Review'
                                : 'Verify & Submit Application'}
                            </>
                          )}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* Admin Verification Q&A Thread */}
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
                            m.senderSide === 'ADMIN' ? 'bg-navy-50 text-ink-900' : 'bg-tealBrand-50 text-ink-900'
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
                      onClick={() => void handleSendReply()}
                      className="btn-royal px-3 py-2 text-xs disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" /> Send
                    </button>
                  </div>
                </section>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function PartnerApplyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-ink-700">
          Loading Partner Onboarding…
        </div>
      }
    >
      <PartnerApplyContent />
    </Suspense>
  );
}
