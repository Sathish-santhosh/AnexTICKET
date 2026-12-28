'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Building2,
  Crosshair,
  FileSpreadsheet,
  HardDrive,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Star,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  customerDeviceSchema,
  customerSiteSchema,
  siteContactSchema,
  type CustomerDeviceDto,
  type CustomerSiteDto,
} from '@anexticket/shared';
import { DeviceImportModal } from '@/components/device-import-modal';
import { PortalShell } from '@/components/portal-shell';
import { PincodeLookupFeedback } from '@/components/pincode-lookup';
import { PhoneInput } from '@/components/phone-input';
import { EmptyState, ErrorNote, Field, Modal, Spinner } from '@/components/portal-ui';
import { Skeleton } from '@/components/skeleton';
import { safeAppPath } from '@/lib/safe-path';
import type { PincodeRow } from '@/lib/api-hooks';
import {
  useAddSiteContact,
  useArchiveSite,
  useCreateDevice,
  useCreateSite,
  useCustomerCatalog,
  useCustomerDevices,
  useCustomerSites,
  useRemoveDevice,
  useRemoveSiteContact,
  useUpdateDevice,
  useUpdateSite,
} from '@/lib/customer-api';
import { useProductLines } from '@/lib/product-lines';

const SiteMapPicker = dynamic(() => import('@/components/site-map-picker'), {
  ssr: false,
  loading: () => <Skeleton className="h-56 w-full rounded-2xl sm:h-64" />,
});

const INDIA_CENTRE = { lat: 22.5937, lng: 78.9629 };

type Errors = Record<string, string>;

function zodErrors(issues: Array<{ path: Array<string | number>; message: string }>): Errors {
  const out: Errors = {};
  for (const i of issues) {
    const key = i.path.join('.');
    if (!out[key]) out[key] = i.message;
  }
  return out;
}

export default function SitesPage() {
  return (
    <PortalShell>
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-3xl" />}>
        <SitesContent />
      </Suspense>
    </PortalShell>
  );
}

function SitesContent() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeAppPath(params.get('next'));
  const sites = useCustomerSites();
  const devices = useCustomerDevices();
  const catalog = useCustomerCatalog();

  const [siteModal, setSiteModal] = useState<{ site: CustomerSiteDto | null } | null>(null);
  const [deviceModal, setDeviceModal] = useState<{ siteId: string; device: CustomerDeviceDto | null } | null>(null);
  const [contactSite, setContactSite] = useState<CustomerSiteDto | null>(null);
  const [archiveSite, setArchiveSite] = useState<CustomerSiteDto | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    if (params.get('new') === '1') setSiteModal({ site: null });
  }, [params]);

  const devicesBySite = useMemo(() => {
    const map = new Map<string, CustomerDeviceDto[]>();
    for (const d of devices.data ?? []) map.set(d.siteId, [...(map.get(d.siteId) ?? []), d]);
    return map;
  }, [devices.data]);

  const closeSiteModal = useCallback(() => {
    setSiteModal(null);
    if (params.get('new')) router.replace('/sites');
  }, [params, router]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-950">Sites &amp; devices</h1>
          <p className="mt-1 text-sm text-ink-500">
            Where your equipment is installed. Engineers use the pin and site contacts to reach you.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start sm:self-auto">
          {sites.data && sites.data.length > 0 && (
            <button type="button" onClick={() => setImportOpen(true)} className="btn-outline">
              <FileSpreadsheet className="h-4 w-4" /> Bulk upload
            </button>
          )}
          <button type="button" onClick={() => setSiteModal({ site: null })} className="btn-royal">
            <Plus className="h-4 w-4" /> Add site
          </button>
        </div>
      </div>

      {sites.isError && <ErrorNote message={sites.error.message} />}
      {sites.isPending && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-56 w-full rounded-3xl" />
          ))}
        </div>
      )}
      {sites.data && sites.data.length === 0 && (
        <div className="glass-panel">
          <EmptyState
            icon={MapPin}
            title="No sites yet"
            body="Add the office, shop, plant or home where your CCTV, intrusion alarm, access control or fire alarm equipment is installed."
            action={
              <button type="button" onClick={() => setSiteModal({ site: null })} className="btn-royal">
                <Plus className="h-4 w-4" /> Add your first site
              </button>
            }
          />
        </div>
      )}

      {sites.data && sites.data.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {sites.data.map((site) => (
            <SiteCard
              key={site.id}
              site={site}
              devices={devicesBySite.get(site.id) ?? []}
              onEdit={() => setSiteModal({ site })}
              onArchive={() => setArchiveSite(site)}
              onAddDevice={() => setDeviceModal({ siteId: site.id, device: null })}
              onEditDevice={(device) => setDeviceModal({ siteId: site.id, device })}
              onAddContact={() => setContactSite(site)}
            />
          ))}
        </div>
      )}

      {siteModal && (
        <SiteFormModal
          site={siteModal.site}
          onClose={closeSiteModal}
          onSaved={(saved, created) => {
            setSiteModal(null);
            if (created && next) router.push(`${next}?siteId=${saved.id}`);
            else if (params.get('new')) router.replace('/sites');
          }}
        />
      )}
      {deviceModal && catalog.data && sites.data && (
        <DeviceFormModal
          siteId={deviceModal.siteId}
          device={deviceModal.device}
          sites={sites.data}
          deviceTypes={catalog.data.deviceTypes}
          brands={catalog.data.brands}
          onClose={() => setDeviceModal(null)}
        />
      )}
      {contactSite && <ContactFormModal site={contactSite} onClose={() => setContactSite(null)} />}
      {archiveSite && <ArchiveSiteModal site={archiveSite} onClose={() => setArchiveSite(null)} />}
      {importOpen && <DeviceImportModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Site card
   --------------------------------------------------------------------------- */

function SiteCard({
  site,
  devices,
  onEdit,
  onArchive,
  onAddDevice,
  onEditDevice,
  onAddContact,
}: {
  site: CustomerSiteDto;
  devices: CustomerDeviceDto[];
  onEdit: () => void;
  onArchive: () => void;
  onAddDevice: () => void;
  onEditDevice: (d: CustomerDeviceDto) => void;
  onAddContact: () => void;
}) {
  const removeContact = useRemoveSiteContact();
  const removeDevice = useRemoveDevice();

  return (
    <article className="glass-panel flex flex-col p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-50 text-navy-900">
          <Building2 className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-base font-bold text-ink-950">{site.label}</h2>
            {site.isDefault && (
              <span className="inline-flex items-center gap-1 rounded-full bg-tealBrand-50 px-2 py-0.5 text-[10px] font-bold text-tealBrand-700">
                <Star className="h-3 w-3" /> Default
              </span>
            )}
            {site.openTicketCount > 0 && (
              <span className="rounded-full bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-900">
                {site.openTicketCount} open request{site.openTicketCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-500">
            {site.addressLine}
            {site.landmark ? `, near ${site.landmark}` : ''}, {site.city}, {site.state} {site.pincode}
          </p>
          <a
            href={`https://www.openstreetmap.org/?mlat=${site.latitude}&mlon=${site.longitude}#map=17/${site.latitude}/${site.longitude}`}
            target="_blank"
            rel="noreferrer"
            className="mt-1 inline-flex items-center gap-1 font-mono text-[11px] text-navy-700 hover:underline"
          >
            <MapPin className="h-3 w-3" /> {site.latitude.toFixed(5)}, {site.longitude.toFixed(5)}
          </a>
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" onClick={onEdit} className="chrome-btn h-9 w-9 px-0" aria-label={`Edit ${site.label}`}>
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onArchive}
            className="chrome-btn h-9 w-9 px-0 hover:!border-signalRed-100 hover:!text-signalRed-700"
            aria-label={`Remove ${site.label}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Contacts */}
      <div className="mt-4 border-t border-line pt-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-ink-900">Site contacts</h3>
          {site.contacts.length < 5 && (
            <button type="button" onClick={onAddContact} className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline">
              <UserPlus className="h-3.5 w-3.5" /> Add
            </button>
          )}
        </div>
        {site.contacts.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-ink-500">No contact yet — the engineer will call you.</p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {site.contacts.map((c) => (
              <li key={c.id} className="flex items-center gap-2 text-xs">
                <Phone className="h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  <b className="text-ink-950">{c.name}</b>
                  {c.designation ? ` · ${c.designation}` : ''} · <span className="font-mono">{c.phone}</span>
                  {c.isPrimary && <span className="ml-1 text-[10px] font-bold text-tealBrand-700">PRIMARY</span>}
                </span>
                <button
                  type="button"
                  disabled={removeContact.isPending}
                  onClick={() => {
                    if (window.confirm(`Remove contact ${c.name}?`)) removeContact.mutate({ siteId: site.id, contactId: c.id });
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-signalRed-50 hover:text-signalRed-700"
                  aria-label={`Remove contact ${c.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
            {removeContact.isError && (
              <li>
                <ErrorNote message={removeContact.error.message} />
              </li>
            )}
          </ul>
        )}
      </div>

      {/* Devices */}
      <div className="mt-4 border-t border-line pt-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-ink-900">Devices ({site.deviceCount})</h3>
          <button type="button" onClick={onAddDevice} className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:underline">
            <Plus className="h-3.5 w-3.5" /> Add device
          </button>
        </div>
        {devices.length === 0 ? (
          <p className="mt-1.5 text-[11px] text-ink-500">
            Optional — adding your NVR, cameras, alarm panel, readers or fire panel helps the engineer come prepared.
          </p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {devices.map((d) => (
              <li key={d.id} className="surface-well flex items-center gap-2.5 px-3 py-2">
                <HardDrive className="h-4 w-4 shrink-0 text-navy-700" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-ink-950">
                    {d.deviceType.name}
                    {d.quantity > 1 ? ` × ${d.quantity}` : ''}
                  </div>
                  <div className="truncate text-[11px] text-ink-500">
                    {[d.brand?.name, d.model, d.serialNo ? `S/N ${d.serialNo}` : null].filter(Boolean).join(' · ') || 'No details'}
                    {d.warrantyTill ? ` · warranty till ${d.warrantyTill}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEditDevice(d)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-canvas-muted hover:text-ink-950"
                  aria-label={`Edit ${d.deviceType.name}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={removeDevice.isPending}
                  onClick={() => {
                    if (window.confirm(`Remove ${d.deviceType.name} from this site?`)) removeDevice.mutate(d.id);
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-ink-400 hover:bg-signalRed-50 hover:text-signalRed-700"
                  aria-label={`Remove ${d.deviceType.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
            {removeDevice.isError && (
              <li>
                <ErrorNote message={removeDevice.error.message} />
              </li>
            )}
          </ul>
        )}
      </div>
    </article>
  );
}

/* ---------------------------------------------------------------------------
   Site form (create / edit) with pincode lookup and map pin
   --------------------------------------------------------------------------- */

interface SiteDraft {
  label: string;
  pincode: string;
  addressLine: string;
  landmark: string;
  city: string;
  district: string;
  state: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  contactName: string;
  contactPhone: string;
}

function SiteFormModal({
  site,
  onClose,
  onSaved,
}: {
  site: CustomerSiteDto | null;
  onClose: () => void;
  onSaved: (site: CustomerSiteDto, created: boolean) => void;
}) {
  const createSite = useCreateSite();
  const updateSite = useUpdateSite();
  const [draft, setDraft] = useState<SiteDraft>(() => ({
    label: site?.label ?? '',
    pincode: site?.pincode ?? '',
    addressLine: site?.addressLine ?? '',
    landmark: site?.landmark ?? '',
    city: site?.city ?? '',
    district: site?.district ?? '',
    state: site?.state ?? '',
    latitude: site?.latitude ?? null,
    longitude: site?.longitude ?? null,
    isDefault: site?.isDefault ?? false,
    contactName: '',
    contactPhone: '',
  }));
  const [focus, setFocus] = useState({ key: site ? `site-${site.id}` : 'init', zoom: undefined as number | undefined });
  const [errors, setErrors] = useState<Errors>({});
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  const set = <K extends keyof SiteDraft>(key: K, value: SiteDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const applyPostOffice = useCallback(
    (row: PincodeRow) => {
      // Editing with the saved pincode: keep the saved address and pin
      if (site && row.pincode === site.pincode) return;
      const hasPoint = row.latitude != null && row.longitude != null;
      setDraft((d) => ({
        ...d,
        city: row.district || row.officeName || d.city,
        district: row.district ?? d.district,
        state: row.state ?? d.state,
        ...(hasPoint ? { latitude: row.latitude as number, longitude: row.longitude as number } : {}),
      }));
      if (hasPoint) setFocus({ key: `pin-${row.pincode}-${row.officeName}`, zoom: 15 });
    },
    [site],
  );

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setLocateError('Location is not available in this browser.');
      return;
    }
    setLocating(true);
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setDraft((d) => ({ ...d, latitude: lat, longitude: lng }));
        setFocus({ key: `gps-${Date.now()}`, zoom: 17 });
      },
      (err) => {
        setLocating(false);
        setLocateError(err.code === err.PERMISSION_DENIED ? 'Location permission was denied.' : 'Could not get your location.');
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const contacts =
      !site && (draft.contactName.trim() || draft.contactPhone.trim())
        ? [{ name: draft.contactName, phone: draft.contactPhone, isPrimary: true }]
        : undefined;
    const parsed = customerSiteSchema.safeParse({
      label: draft.label,
      addressLine: draft.addressLine,
      landmark: draft.landmark,
      city: draft.city,
      district: draft.district,
      state: draft.state,
      pincode: draft.pincode,
      latitude: draft.latitude ?? undefined,
      longitude: draft.longitude ?? undefined,
      isDefault: draft.isDefault,
      ...(contacts ? { contacts } : {}),
    });
    if (!parsed.success) {
      const errs = zodErrors(parsed.error.issues);
      if (errs.latitude || errs.longitude) errs.location = 'Set the site location: enter the pincode, use your location or tap the map.';
      setErrors(errs);
      return;
    }
    setErrors({});
    // Errors are shown from the mutation state below
    if (site) {
      const { contacts: _ignored, ...input } = parsed.data;
      const saved = await updateSite.mutateAsync({ siteId: site.id, input }).catch(() => null);
      if (saved) onSaved(saved, false);
    } else {
      const saved = await createSite.mutateAsync(parsed.data).catch(() => null);
      if (saved) onSaved(saved, true);
    }
  };

  const mutation = site ? updateSite : createSite;
  const hasPoint = draft.latitude != null && draft.longitude != null;

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={site ? `Edit ${site.label}` : 'Add a site'}
      description="The pin decides which engineer team can reach you fastest."
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Site name" required error={errors.label} hint="e.g. Head office, Chennai plant, Home">
            {(p) => <input placeholder="e.g. Head office, Warehouse 2" {...p} className="input-light" value={draft.label} onChange={(e) => set('label', e.target.value)} maxLength={80} />}
          </Field>
          <Field label="Pincode" required error={errors.pincode}>
            {(p) => (
              <div>
                <input placeholder="6-digit PIN code"
                  {...p}
                  className="input-light font-mono"
                  inputMode="numeric"
                  maxLength={6}
                  value={draft.pincode}
                  onChange={(e) => set('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <PincodeLookupFeedback pincode={draft.pincode} onResolved={applyPostOffice} onOfficeSelected={applyPostOffice} compact />
              </div>
            )}
          </Field>
        </div>

        <Field label="Address" required error={errors.addressLine} hint="Door / building, street, area">
          {(p) => (
            <textarea placeholder="Building, street, area" {...p} rows={2} className="input-light resize-none" value={draft.addressLine} onChange={(e) => set('addressLine', e.target.value)} maxLength={300} />
          )}
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Landmark" error={errors.landmark}>
            {(p) => <input placeholder="e.g. Opposite City Bank (optional)" {...p} className="input-light" value={draft.landmark} onChange={(e) => set('landmark', e.target.value)} maxLength={150} />}
          </Field>
          <Field label="City" required error={errors.city}>
            {(p) => <input placeholder="e.g. Chennai" {...p} className="input-light" value={draft.city} onChange={(e) => set('city', e.target.value)} maxLength={100} />}
          </Field>
          <Field label="State" required error={errors.state}>
            {(p) => <input placeholder="e.g. Tamil Nadu" {...p} className="input-light" value={draft.state} onChange={(e) => set('state', e.target.value)} maxLength={100} />}
          </Field>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink-900">
              Exact location<span className="ml-0.5 text-signalRed-700">*</span>
            </span>
            <button type="button" onClick={useMyLocation} disabled={locating} className="chrome-btn min-h-[36px] text-xs">
              {locating ? <Spinner /> : <Crosshair className="h-4 w-4" />} Use my current location
            </button>
          </div>
          {hasPoint ? (
            <>
              <SiteMapPicker
                latitude={draft.latitude as number}
                longitude={draft.longitude as number}
                focusKey={focus.key}
                zoom={focus.zoom}
                onChange={(lat, lng) => setDraft((d) => ({ ...d, latitude: lat, longitude: lng }))}
              />
              <p className="text-[11px] text-ink-500">
                Drag the red pin or tap the map to fine-tune. <span className="font-mono">{draft.latitude?.toFixed(5)}, {draft.longitude?.toFixed(5)}</span>
              </p>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-canvas-muted px-4 py-8 text-center">
              <MapPin className="h-6 w-6 text-ink-400" aria-hidden="true" />
              <p className="text-xs text-ink-500">Enter the pincode or use your location to drop the pin.</p>
              <button
                type="button"
                onClick={() => {
                  setDraft((d) => ({ ...d, latitude: INDIA_CENTRE.lat, longitude: INDIA_CENTRE.lng }));
                  setFocus({ key: `manual-${Date.now()}`, zoom: 5 });
                }}
                className="text-xs font-bold text-navy-700 hover:underline"
              >
                Place the pin manually
              </button>
            </div>
          )}
          {(errors.location || locateError) && (
            <p className="text-[11px] font-semibold text-signalRed-700">{errors.location ?? locateError}</p>
          )}
        </div>

        {!site && (
          <div className="grid grid-cols-1 gap-4 rounded-2xl bg-canvas-muted p-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <div className="text-xs font-bold text-ink-900">Site contact (optional)</div>
              <p className="text-[11px] text-ink-500">Who should the engineer call at this site?</p>
            </div>
            <Field label="Name" error={errors['contacts.0.name']}>
              {(p) => <input placeholder="Person at the site" {...p} className="input-light" value={draft.contactName} onChange={(e) => set('contactName', e.target.value)} maxLength={120} />}
            </Field>
            <PhoneInput
              id="site-contact-phone"
              label="Mobile number"
              value={draft.contactPhone}
              onChange={(v) => set('contactPhone', v)}
              error={errors['contacts.0.phone']}
            />
          </div>
        )}

        <label className="flex items-center gap-2.5 text-sm font-semibold text-ink-900">
          <input
            type="checkbox"
            checked={draft.isDefault}
            onChange={(e) => set('isDefault', e.target.checked)}
            className="h-4 w-4 rounded border-line accent-[var(--navy)]"
          />
          Make this my default site
        </label>

        {mutation.isError && <ErrorNote message={mutation.error.message} />}

        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Cancel
          </button>
          <button type="submit" disabled={mutation.isPending} className="btn-royal">
            {mutation.isPending && <Spinner />} {site ? 'Save changes' : 'Add site'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------------------
   Device form
   --------------------------------------------------------------------------- */

function DeviceFormModal({
  siteId,
  device,
  sites,
  deviceTypes,
  brands,
  onClose,
}: {
  siteId: string;
  device: CustomerDeviceDto | null;
  sites: CustomerSiteDto[];
  deviceTypes: Array<{ id: string; name: string; productLine: string | null }>;
  brands: Array<{ id: string; name: string }>;
  onClose: () => void;
}) {
  const productLines = useProductLines();
  const createDevice = useCreateDevice();
  const updateDevice = useUpdateDevice();
  const [form, setForm] = useState({
    siteId: device?.siteId ?? siteId,
    deviceTypeId: device?.deviceType.id ?? '',
    brandId: device?.brand?.id ?? '',
    model: device?.model ?? '',
    serialNo: device?.serialNo ?? '',
    quantity: String(device?.quantity ?? 1),
    installDate: device?.installDate ?? '',
    warrantyTill: device?.warrantyTill ?? '',
    notes: device?.notes ?? '',
  });
  const [errors, setErrors] = useState<Errors>({});
  const set = (k: keyof typeof form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const mutation = device ? updateDevice : createDevice;
  // Category narrows the device-type list; types without a category (cables, UPS) fit every category
  const [category, setCategory] = useState<string>(device?.deviceType.productLine ?? '');
  const visibleTypes = useMemo(
    () => deviceTypes.filter((t) => !category || t.productLine === category || t.productLine === null),
    [deviceTypes, category],
  );
  const changeCategory = (next: string) => {
    setCategory(next);
    const current = deviceTypes.find((t) => t.id === form.deviceTypeId);
    if (current && next && current.productLine !== null && current.productLine !== next) set('deviceTypeId', '');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = customerDeviceSchema.safeParse({
      siteId: form.siteId,
      deviceTypeId: form.deviceTypeId,
      brandId: form.brandId || undefined,
      model: form.model,
      serialNo: form.serialNo,
      quantity: Number(form.quantity) || 0,
      installDate: form.installDate || undefined,
      warrantyTill: form.warrantyTill || undefined,
      notes: form.notes,
    });
    if (!parsed.success) {
      const errs = zodErrors(parsed.error.issues);
      if (errs.deviceTypeId) errs.deviceTypeId = 'Choose the device type';
      setErrors(errs);
      return;
    }
    setErrors({});
    const saved = device
      ? await updateDevice.mutateAsync({ deviceId: device.id, input: parsed.data }).catch(() => null)
      : await createDevice.mutateAsync(parsed.data).catch(() => null);
    if (saved) onClose();
  };

  return (
    <Modal open onClose={onClose} title={device ? 'Edit device' : 'Add a device'} description="Only the type is required.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Site" required error={errors.siteId}>
            {(p) => (
              <select {...p} className="input-light" value={form.siteId} onChange={(e) => set('siteId', e.target.value)}>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Category">
            {(p) => (
              <select {...p} className="input-light" value={category} onChange={(e) => changeCategory(e.target.value)}>
                <option value="">All categories</option>
                {productLines.codes.map((line) => (
                  <option key={line} value={line}>
                    {productLines.shortLabel(line)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Device type" required error={errors.deviceTypeId}>
            {(p) => (
              <select {...p} className="input-light" value={form.deviceTypeId} onChange={(e) => set('deviceTypeId', e.target.value)}>
                <option value="">Choose…</option>
                {visibleTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Brand" error={errors.brandId}>
            {(p) => (
              <select {...p} className="input-light" value={form.brandId} onChange={(e) => set('brandId', e.target.value)}>
                <option value="">Not sure / other</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Quantity" error={errors.quantity}>
            {(p) => (
              <input placeholder="e.g. 8" {...p} type="number" min={1} max={500} inputMode="numeric" className="input-light" value={form.quantity} onChange={(e) => set('quantity', e.target.value)} />
            )}
          </Field>
          <Field label="Model" error={errors.model}>
            {(p) => <input placeholder="Model number (optional)" {...p} className="input-light" value={form.model} onChange={(e) => set('model', e.target.value)} maxLength={120} />}
          </Field>
          <Field label="Serial number" error={errors.serialNo}>
            {(p) => <input placeholder="Serial number (optional)" {...p} className="input-light font-mono" value={form.serialNo} onChange={(e) => set('serialNo', e.target.value)} maxLength={120} />}
          </Field>
          <Field label="Installed on" error={errors.installDate}>
            {(p) => <input {...p} type="date" className="input-light" value={form.installDate} onChange={(e) => set('installDate', e.target.value)} />}
          </Field>
          <Field label="Warranty till" error={errors.warrantyTill}>
            {(p) => <input {...p} type="date" className="input-light" value={form.warrantyTill} onChange={(e) => set('warrantyTill', e.target.value)} />}
          </Field>
        </div>
        <Field label="Notes" error={errors.notes}>
          {(p) => <textarea placeholder="Anything the engineer should know (optional)" {...p} rows={2} className="input-light resize-none" value={form.notes} onChange={(e) => set('notes', e.target.value)} maxLength={300} />}
        </Field>
        {mutation.isError && <ErrorNote message={mutation.error.message} />}
        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Cancel
          </button>
          <button type="submit" disabled={mutation.isPending} className="btn-royal">
            {mutation.isPending && <Spinner />} {device ? 'Save device' : 'Add device'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------------------
   Contact + archive dialogs
   --------------------------------------------------------------------------- */

function ContactFormModal({ site, onClose }: { site: CustomerSiteDto; onClose: () => void }) {
  const addContact = useAddSiteContact();
  const [form, setForm] = useState({ name: '', phone: '', designation: '', isPrimary: site.contacts.length === 0 });
  const [errors, setErrors] = useState<Errors>({});

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = siteContactSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(zodErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    const saved = await addContact.mutateAsync({ siteId: site.id, input: parsed.data }).catch(() => null);
    if (saved) onClose();
  };

  return (
    <Modal open onClose={onClose} title={`Add contact · ${site.label}`}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Name" required error={errors.name}>
          {(p) => <input placeholder="Full name" {...p} className="input-light" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} maxLength={120} />}
        </Field>
        <PhoneInput id="contact-phone" label="Mobile number" value={form.phone} onChange={(v) => setForm((f) => ({ ...f, phone: v }))} error={errors.phone} />
        <Field label="Role" hint="e.g. Security supervisor, IT admin" error={errors.designation}>
          {(p) => (
            <input placeholder="e.g. Facility manager" {...p} className="input-light" value={form.designation} onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))} maxLength={80} />
          )}
        </Field>
        <label className="flex items-center gap-2.5 text-sm font-semibold text-ink-900">
          <input
            type="checkbox"
            checked={form.isPrimary}
            onChange={(e) => setForm((f) => ({ ...f, isPrimary: e.target.checked }))}
            className="h-4 w-4 rounded border-line accent-[var(--navy)]"
          />
          Primary contact for this site
        </label>
        {addContact.isError && <ErrorNote message={addContact.error.message} />}
        <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Cancel
          </button>
          <button type="submit" disabled={addContact.isPending} className="btn-royal">
            {addContact.isPending && <Spinner />} Add contact
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ArchiveSiteModal({ site, onClose }: { site: CustomerSiteDto; onClose: () => void }) {
  const archive = useArchiveSite();
  return (
    <Modal open onClose={onClose} title={`Remove ${site.label}?`} description="Past requests stay in your history.">
      <div className="space-y-4">
        <p className="text-sm text-ink-700">
          The site and its {site.deviceCount} device{site.deviceCount === 1 ? '' : 's'} will no longer appear when you raise
          a request.
        </p>
        {archive.isError && <ErrorNote message={archive.error.message} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="btn-outline">
            Keep site
          </button>
          <button
            type="button"
            disabled={archive.isPending}
            onClick={async () => {
              const done = await archive.mutateAsync(site.id).catch(() => null);
              if (done) onClose();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brandRed px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-95 disabled:opacity-60"
          >
            {archive.isPending && <Spinner />} Remove site
          </button>
        </div>
      </div>
    </Modal>
  );
}
