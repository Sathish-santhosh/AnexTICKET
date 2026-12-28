'use client';

import React, { useEffect, useState } from 'react';
import { Building2, Lock, MessageSquare, Pencil, Send } from 'lucide-react';
import {
  PARTNER_CHANGE_FIELD_LABELS,
  PARTNER_CHANGE_FIELDS,
  partnerChangeRequestSchema,
  partnerContactUpdateSchema,
  type PartnerChangeField,
} from '@anexticket/shared';
import { AdminShell } from '@/components/admin-shell';
import { Notice, PartnerPageHeader } from '@/components/partner-desk-ui';
import { PhoneInput } from '@/components/phone-input';
import { Skeleton } from '@/components/skeleton';
import { PRODUCT_LABEL } from '@/components/ticket-ui';
import { usePartnerSelfDossierQuery } from '@/lib/api-hooks';
import { useAuth } from '@/lib/auth-context';
import { usePartnerChangeRequest, useUpdatePartnerContact } from '@/lib/partner-self-hooks';

function Field({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold text-ink-500">{label}</dt>
      <dd className={`mt-0.5 text-[13px] font-semibold text-ink-950 ${mono ? 'font-mono' : ''}`}>{value || '—'}</dd>
    </div>
  );
}

export default function PartnerProfilePage() {
  const { user, hasPermission } = useAuth();
  const isPartner = Boolean(user && user.userType === 'PARTNER_USER');
  const canEdit = isPartner && hasPermission('partner:manage_own');
  const dossierQuery = usePartnerSelfDossierQuery(isPartner);
  const dossier = dossierQuery.data;
  const p = dossier?.partner;

  const updateContact = useUpdatePartnerContact();
  const changeRequest = usePartnerChangeRequest();
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [editing, setEditing] = useState(false);
  const [contact, setContact] = useState({ contactEmail: '', contactPhone: '+91', addressLine: '', city: '', state: '', pincode: '' });
  useEffect(() => {
    if (p && !editing) {
      setContact({
        contactEmail: p.contactEmail ?? '',
        contactPhone: p.contactPhone ?? '+91',
        addressLine: p.addressLine ?? '',
        city: p.city ?? '',
        state: p.state ?? '',
        pincode: p.pincode ?? '',
      });
    }
  }, [p, editing]);

  const [crField, setCrField] = useState<PartnerChangeField>('LEGAL_NAME');
  const [crValue, setCrValue] = useState('');
  const [crReason, setCrReason] = useState('');

  async function saveContact(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const parsed = partnerContactUpdateSchema.safeParse({
      contactEmail: contact.contactEmail || undefined,
      contactPhone: contact.contactPhone.length > 3 ? contact.contactPhone : undefined,
      addressLine: contact.addressLine,
      city: contact.city,
      state: contact.state,
      pincode: contact.pincode || undefined,
    });
    if (!parsed.success) {
      setBanner({ kind: 'err', text: parsed.error.issues[0]?.message ?? 'Check the details' });
      return;
    }
    try {
      await updateContact.mutateAsync(parsed.data);
      setEditing(false);
      setBanner({ kind: 'ok', text: 'Contact details saved.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not save' });
    }
  }

  async function sendChangeRequest(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const parsed = partnerChangeRequestSchema.safeParse({ field: crField, newValue: crValue, reason: crReason });
    if (!parsed.success) {
      setBanner({ kind: 'err', text: parsed.error.issues[0]?.message ?? 'Check the request' });
      return;
    }
    try {
      await changeRequest.mutateAsync(parsed.data);
      setCrValue('');
      setCrReason('');
      setBanner({ kind: 'ok', text: 'Change request sent to AnexSECURE. You will see their reply in the messages below.' });
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Could not send the request' });
    }
  }

  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PartnerPageHeader icon={Building2} title="Company Profile" subtitle="Your verified company details, contact information and messages with AnexSECURE." />
        {banner && <Notice kind={banner.kind} text={banner.text} />}
        {dossierQuery.isError && <Notice kind="err" text={dossierQuery.error.message} />}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="at-card rounded-2xl p-5 lg:col-span-7" aria-labelledby="legal-title">
            <h2 id="legal-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <Lock className="h-4 w-4 text-navy-900" /> Verified identity
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-500">Checked during KYB. To change these, send a change request.</p>
            {!p ? (
              <Skeleton className="mt-4 h-40 rounded-xl" />
            ) : (
              <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Legal name" value={p.legalName} />
                <Field label="Trade name" value={p.tradeName} />
                <Field label="Entity type" value={p.entityType.replace(/_/g, ' ')} />
                <Field label="GSTIN" value={p.gstin} mono />
                <Field label="PAN" value={p.pan} mono />
                <Field label="Partner tier" value={`Tier ${p.tier}`} />
                <Field label="Approved on" value={p.approvedAt ? new Date(p.approvedAt).toLocaleDateString('en-IN') : null} />
                <Field label="Account owner" value={p.owner ? `${p.owner.fullName}${p.owner.email ? ` · ${p.owner.email}` : ''}` : null} />
                <Field label="Capacity" value={`${p.openTicketCount} open of ${p.maxOpenTickets} · up to ${p.maxRadiusKm} km`} />
                <Field label="Team size (declared)" value={p.teamSize} />
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-semibold text-ink-500">Services</dt>
                  <dd className="mt-1 flex flex-wrap gap-1.5">
                    {(dossier?.services.length ? dossier.services.map((s) => s.serviceCategoryCode) : p.serviceCategories).map((s) => (
                      <span key={s} className="rounded-lg border border-line bg-canvas-well px-2.5 py-1 text-[11px] font-semibold text-ink-700">
                        {PRODUCT_LABEL[s as keyof typeof PRODUCT_LABEL] ?? s.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          <section className="at-card rounded-2xl p-5 lg:col-span-5" aria-labelledby="contact-title">
            <div className="flex items-center justify-between gap-2">
              <h2 id="contact-title" className="text-sm font-bold text-ink-950">Contact & address</h2>
              {canEdit && !editing && p && (
                <button type="button" onClick={() => setEditing(true)} className="btn-ghost px-2.5 py-1 text-[11px]">
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
              )}
            </div>
            {!p ? (
              <Skeleton className="mt-4 h-40 rounded-xl" />
            ) : editing ? (
              <form onSubmit={saveContact} className="mt-3 space-y-2.5 text-xs">
                <div>
                  <label htmlFor="c-email" className="mb-1 block font-semibold text-ink-900">Contact email</label>
                  <input placeholder="e.g. support@yourcompany.in" id="c-email" type="email" className="input-light text-xs" value={contact.contactEmail} onChange={(e) => setContact({ ...contact, contactEmail: e.target.value })} />
                </div>
                <PhoneInput id="c-phone" label="Contact phone" value={contact.contactPhone} onChange={(v) => setContact({ ...contact, contactPhone: v })} />
                <div>
                  <label htmlFor="c-addr" className="mb-1 block font-semibold text-ink-900">Address</label>
                  <input placeholder="Building, street, area" id="c-addr" className="input-light text-xs" value={contact.addressLine} onChange={(e) => setContact({ ...contact, addressLine: e.target.value })} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input aria-label="City" placeholder="City" className="input-light text-xs" value={contact.city} onChange={(e) => setContact({ ...contact, city: e.target.value })} />
                  <input aria-label="State" placeholder="State" className="input-light text-xs" value={contact.state} onChange={(e) => setContact({ ...contact, state: e.target.value })} />
                  <input
                    aria-label="Pincode"
                    placeholder="Pincode"
                    maxLength={6}
                    className="input-light font-mono text-xs"
                    value={contact.pincode}
                    onChange={(e) => setContact({ ...contact, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={updateContact.isPending} className="btn-royal flex-1 text-xs">
                    {updateContact.isPending ? 'Saving…' : 'Save'}
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className="btn-ghost px-3 text-xs">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <dl className="mt-4 space-y-3">
                <Field label="Contact email" value={p.contactEmail} />
                <Field label="Contact phone" value={p.contactPhone} mono />
                <Field label="Address" value={[p.addressLine, p.city, p.state, p.pincode].filter(Boolean).join(', ')} />
              </dl>
            )}
          </section>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="at-card rounded-2xl p-5 lg:col-span-5" aria-labelledby="cr-title">
            <h2 id="cr-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <Send className="h-4 w-4 text-navy-900" /> Request a change
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-500">For legal name, GSTIN, PAN or entity type. AnexSECURE re-verifies before changing.</p>
            <form onSubmit={sendChangeRequest} className="mt-3 space-y-2.5 text-xs">
              <select aria-label="What to change" className="input-light text-xs" value={crField} onChange={(e) => setCrField(e.target.value as PartnerChangeField)}>
                {PARTNER_CHANGE_FIELDS.map((f) => (
                  <option key={f} value={f}>
                    {PARTNER_CHANGE_FIELD_LABELS[f]}
                  </option>
                ))}
              </select>
              <input aria-label="New value" placeholder="New value" maxLength={200} className="input-light text-xs" value={crValue} onChange={(e) => setCrValue(e.target.value)} />
              <textarea
                aria-label="Reason"
                placeholder="Why does it need to change? (e.g. new GST registration)"
                maxLength={500}
                rows={3}
                className="input-light text-xs"
                value={crReason}
                onChange={(e) => setCrReason(e.target.value)}
              />
              <button type="submit" disabled={changeRequest.isPending || !crValue.trim() || crReason.trim().length < 5} className="btn-royal w-full text-xs disabled:opacity-50">
                {changeRequest.isPending ? 'Sending…' : 'Send to AnexSECURE'}
              </button>
            </form>
          </section>

          <section className="at-card rounded-2xl p-5 lg:col-span-7" aria-labelledby="msg-title">
            <h2 id="msg-title" className="flex items-center gap-2 text-sm font-bold text-ink-950">
              <MessageSquare className="h-4 w-4 text-navy-900" /> Messages with AnexSECURE
            </h2>
            <div className="mt-3 max-h-[360px] space-y-2 overflow-y-auto text-xs">
              {!dossier && <Skeleton className="h-24 rounded-xl" />}
              {dossier && dossier.infoMessages.length === 0 && <p className="text-ink-500">No messages yet.</p>}
              {dossier &&
                [...dossier.infoMessages].reverse().map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border p-3 ${m.senderSide === 'PARTNER' ? 'ml-6 border-navy-900/20 bg-navy-50' : 'mr-6 border-line bg-canvas-well'}`}
                  >
                    <div className="flex justify-between gap-2 text-[10px] font-bold text-ink-500">
                      <span>{m.senderSide === 'PARTNER' ? 'You' : 'AnexSECURE'}</span>
                      <span>{new Date(m.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-ink-950">{m.message}</p>
                  </div>
                ))}
            </div>
          </section>
        </div>
      </div>
    </AdminShell>
  );
}
