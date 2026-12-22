import {
  allocateTicketSchema,
  partnerCandidatesQuerySchema,
  ringForDistanceKm,
} from '@anexticket/shared';
import { ineligibleReasons } from './ticket-allocation.service';

const eligibleRow = {
  partner_id: '00000000-0000-7000-8000-000000000001',
  legal_name: 'Sentinel Secure Vision Pvt Ltd',
  trade_name: 'Sentinel Vision',
  tier: 'A' as const,
  city: 'Chennai',
  pincode: '600017',
  approval_status: 'APPROVED',
  status: 'ACTIVE',
  documents_valid: true,
  max_open_tickets: 5,
  open_ticket_count: 2,
  max_radius_km: 25,
  rating_avg: 4.5,
  distance_km: 8,
  pincode_match: false,
  covers_site: true,
  has_service: true,
  verified_engineers: 2,
  blocked: false,
};

describe('allocation eligibility rules (v4.0 spec §2.2)', () => {
  it('accepts an approved, active, covering partner with capacity and a verified skilled engineer', () => {
    expect(ineligibleReasons(eligibleRow)).toEqual([]);
  });

  it('reports every failed rule', () => {
    expect(
      ineligibleReasons({
        ...eligibleRow,
        approval_status: 'PENDING_REVIEW',
        status: 'SUSPENDED',
        documents_valid: false,
        has_service: false,
        open_ticket_count: 5,
        verified_engineers: 0,
        blocked: true,
      }),
    ).toEqual([
      'NOT_APPROVED',
      'NOT_ACTIVE',
      'DOCUMENTS_INVALID',
      'NO_SERVICE_FOR_PRODUCT',
      'AT_CAPACITY',
      'NO_VERIFIED_ENGINEER',
      'BLOCKED_FOR_CUSTOMER',
    ]);
  });

  it('accepts a site by pincode, coverage circle or tier travel radius, and rejects it otherwise', () => {
    const outside = {
      ...eligibleRow,
      covers_site: false,
      pincode_match: false,
      distance_km: 30,
      max_radius_km: 25,
    };
    expect(ineligibleReasons(outside)).toEqual(['OUTSIDE_SERVICE_RADIUS']);
    expect(ineligibleReasons({ ...outside, pincode_match: true })).toEqual([]);
    expect(ineligibleReasons({ ...outside, covers_site: true })).toEqual([]);
    expect(ineligibleReasons({ ...outside, distance_km: 25 })).toEqual([]);
  });
});

describe('allocation contracts', () => {
  it('buckets distances into 10 / 25 / 50 km rings', () => {
    expect(ringForDistanceKm(0)).toBe(10);
    expect(ringForDistanceKm(10)).toBe(10);
    expect(ringForDistanceKm(10.1)).toBe(25);
    expect(ringForDistanceKm(50)).toBe(50);
    expect(ringForDistanceKm(50.1)).toBeNull();
  });

  it('validates the allocate body and the includeIneligible flag', () => {
    expect(allocateTicketSchema.safeParse({ partnerId: 'nope' }).success).toBe(false);
    expect(
      allocateTicketSchema.parse({
        partnerId: eligibleRow.partner_id,
        note: '  call first  ',
        expectedVersion: 3,
      }),
    ).toEqual({ partnerId: eligibleRow.partner_id, note: 'call first', expectedVersion: 3 });
    expect(
      allocateTicketSchema.safeParse({ partnerId: eligibleRow.partner_id, note: 'x'.repeat(501) })
        .success,
    ).toBe(false);
    expect(partnerCandidatesQuerySchema.parse({}).includeIneligible).toBe(false);
    expect(
      partnerCandidatesQuerySchema.parse({ includeIneligible: 'false' }).includeIneligible,
    ).toBe(false);
    expect(
      partnerCandidatesQuerySchema.parse({ includeIneligible: 'true' }).includeIneligible,
    ).toBe(true);
  });
});
