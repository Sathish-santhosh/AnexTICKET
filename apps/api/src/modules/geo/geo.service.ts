import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PincodeLookupRecord } from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { loadEnv } from '../../config/env.config';
import { PrismaService } from '../../prisma/prisma.service';

export type PincodeRecord = PincodeLookupRecord;

interface IndiaPostOffice {
  Name?: string;
  BranchType?: string;
  DeliveryStatus?: string;
  District?: string;
  Division?: string;
  Block?: string;
  State?: string;
  Pincode?: string;
}

interface IndiaPostEnvelope {
  Status?: string;
  Message?: string;
  PostOffice?: IndiaPostOffice[] | null;
}

interface NominatimResult {
  lat?: string;
  lon?: string;
}

const STATE_CODE_MAP: Record<string, string> = {
  'andaman and nicobar islands': 'AN',
  'andhra pradesh': 'AP',
  'arunachal pradesh': 'AR',
  assam: 'AS',
  bihar: 'BR',
  chandigarh: 'CH',
  chhattisgarh: 'CG',
  'dadra and nagar haveli': 'DN',
  'daman and diu': 'DD',
  'dadra and nagar haveli and daman and diu': 'DN',
  delhi: 'DL',
  'nct of delhi': 'DL',
  goa: 'GA',
  gujarat: 'GJ',
  haryana: 'HR',
  'himachal pradesh': 'HP',
  'jammu and kashmir': 'JK',
  jharkhand: 'JH',
  karnataka: 'KA',
  kerala: 'KL',
  ladakh: 'LA',
  lakshadweep: 'LD',
  'madhya pradesh': 'MP',
  maharashtra: 'MH',
  manipur: 'MN',
  meghalaya: 'ML',
  mizoram: 'MZ',
  nagaland: 'NL',
  odisha: 'OD',
  orissa: 'OD',
  puducherry: 'PY',
  pondicherry: 'PY',
  punjab: 'PB',
  rajasthan: 'RJ',
  sikkim: 'SK',
  'tamil nadu': 'TN',
  telangana: 'TS',
  tripura: 'TR',
  'uttar pradesh': 'UP',
  uttarakhand: 'UK',
  uttaranchal: 'UK',
  'west bengal': 'WB',
};

const NEGATIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_CACHE_MAX_SIZE = 2000;
const INDIA_POST_TIMEOUT_MS = 5000;
const GEOCODER_TIMEOUT_MS = 4500;

@Injectable()
export class GeoService {
  private readonly logger = new Logger(GeoService.name);
  private readonly negativeCache = new Map<string, number>();
  private readonly inFlightPincode = new Map<string, Promise<PincodeRecord[]>>();

  constructor(private readonly prisma: PrismaService) {}

  async searchPincodes(query: string, limit = 20): Promise<PincodeRecord[]> {
    const clean = query.trim();
    const safeLimit = Math.min(50, Math.max(1, limit));

    if (/^\d{6}$/.test(clean)) {
      return this.findByPincode(clean);
    }

    if (!clean) {
      const rows = await this.prisma.$queryRaw<PincodeRecord[]>`
        SELECT
          "pincode",
          "office_name" AS "officeName",
          "district",
          "state",
          "state_code" AS "stateCode",
          ST_Y("location"::geometry) AS "latitude",
          ST_X("location"::geometry) AS "longitude"
        FROM "geo"."pincodes"
        ORDER BY "pincode" ASC, "office_name" ASC
        LIMIT ${safeLimit}
      `;
      return rows.map((r) => ({ ...r, source: 'DB_CACHE' as const }));
    }

    const pattern = `%${clean}%`;
    const dbRows = await this.prisma.$queryRaw<PincodeRecord[]>`
      SELECT
        "pincode",
        "office_name" AS "officeName",
        "district",
        "state",
        "state_code" AS "stateCode",
        ST_Y("location"::geometry) AS "latitude",
        ST_X("location"::geometry) AS "longitude"
      FROM "geo"."pincodes"
      WHERE "pincode" ILIKE ${pattern}
         OR "office_name" ILIKE ${pattern}
         OR "district" ILIKE ${pattern}
         OR "state" ILIKE ${pattern}
      ORDER BY "pincode" ASC, "office_name" ASC
      LIMIT ${safeLimit}
    `;

    const results: PincodeRecord[] = dbRows.map((r) => ({ ...r, source: 'DB_CACHE' as const }));

    // Supplement with live India Post post-office search for pan-India coverage
    if (
      results.length < 5 &&
      clean.length >= 3 &&
      /^[a-zA-Z0-9\s.'-]{3,60}$/.test(clean) &&
      !/^\d+$/.test(clean)
    ) {
      const liveRows = await this.fetchLivePostOfficesByName(clean, safeLimit);
      const seen = new Set(results.map((r) => `${r.pincode}::${r.officeName.toLowerCase()}`));
      for (const row of liveRows) {
        const key = `${row.pincode}::${row.officeName.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          results.push(row);
          if (results.length >= safeLimit) break;
        }
      }
    }

    return results;
  }

  async findByPincode(pincode: string): Promise<PincodeRecord[]> {
    const clean = pincode.trim();
    if (!/^\d{6}$/.test(clean)) {
      throw new AppException(
        'INVALID_PINCODE',
        'Pincode must be a 6-digit number',
        HttpStatus.BAD_REQUEST,
      );
    }

    // 1. Fast local PostGIS cache lookup
    const cached = await this.readPincodeFromDb(clean);
    if (cached.length > 0) {
      return cached;
    }

    // 2. Bounded negative cache for known-invalid pincodes
    const negExpiry = this.negativeCache.get(clean);
    if (negExpiry && negExpiry > Date.now()) {
      return [];
    }
    if (negExpiry) {
      this.negativeCache.delete(clean);
    }

    // 3. Deduplicate concurrent upstream lookups for the same pincode
    const existing = this.inFlightPincode.get(clean);
    if (existing) {
      return existing;
    }

    const promise = this.resolveAndCachePincode(clean).finally(() => {
      this.inFlightPincode.delete(clean);
    });
    this.inFlightPincode.set(clean, promise);
    return promise;
  }

  /**
   * Resolves a pincode and guarantees valid PostGIS lat/lng coordinates (for coverage zones).
   */
  async ensureGeocoded(pincode: string): Promise<PincodeRecord> {
    const records = await this.findByPincode(pincode);
    if (records.length === 0) {
      throw new AppException(
        'PINCODE_NOT_FOUND',
        `Pincode ${pincode} was not found in India Post records.`,
        HttpStatus.BAD_REQUEST,
      );
    }

    const withCoords = records.find((r) => r.latitude != null && r.longitude != null);
    if (withCoords) {
      return withCoords;
    }

    const primary = records[0];
    const coords = await this.geocodePincode(pincode, primary);
    if (!coords) {
      throw new AppException(
        'GEOCODE_UNAVAILABLE',
        `Exact map coordinates could not be resolved for pincode ${pincode} (${primary.district}, ${primary.state}). Please retry shortly.`,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const enriched = records.map((r) => ({
      ...r,
      latitude: coords.latitude,
      longitude: coords.longitude,
    }));
    await this.upsertPincodesIntoDb(enriched, coords.latitude, coords.longitude);
    return enriched[0];
  }

  private async readPincodeFromDb(pincode: string): Promise<PincodeRecord[]> {
    const rows = await this.prisma.$queryRaw<PincodeRecord[]>`
      SELECT
        "pincode",
        "office_name" AS "officeName",
        "district",
        "state",
        "state_code" AS "stateCode",
        ST_Y("location"::geometry) AS "latitude",
        ST_X("location"::geometry) AS "longitude"
      FROM "geo"."pincodes"
      WHERE "pincode" = ${pincode}
      ORDER BY "office_name" ASC
    `;
    return rows.map((r) => ({ ...r, source: 'DB_CACHE' as const }));
  }

  private async resolveAndCachePincode(pincode: string): Promise<PincodeRecord[]> {
    const env = loadEnv();
    const baseUrl = env.INDIA_POST_API_URL.replace(/\/+$/, '');

    let envelopes: IndiaPostEnvelope[];
    try {
      const res = await fetch(`${baseUrl}/pincode/${pincode}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(INDIA_POST_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      envelopes = (await res.json()) as IndiaPostEnvelope[];
    } catch (err) {
      this.logger.warn(
        `India Post lookup failed for ${pincode}: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      throw new AppException(
        'POSTAL_LOOKUP_UNAVAILABLE',
        'India Post pincode service is temporarily unreachable. Please retry or enter City and State manually.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const first = Array.isArray(envelopes) ? envelopes[0] : undefined;
    const rawOffices = first?.Status === 'Success' && Array.isArray(first.PostOffice)
      ? first.PostOffice
      : [];

    const normalized = this.normalizeOffices(rawOffices, pincode);
    if (normalized.length === 0) {
      this.setNegativeCache(pincode);
      return [];
    }

    const coords = await this.geocodePincode(pincode, normalized[0]);
    if (coords) {
      const cached = normalized.map((r) => ({
        ...r,
        latitude: coords.latitude,
        longitude: coords.longitude,
        source: 'INDIA_POST_LIVE' as const,
      }));
      try {
        await this.upsertPincodesIntoDb(cached, coords.latitude, coords.longitude);
      } catch (err) {
        this.logger.warn(
          `Failed to cache pincode ${pincode} into PostGIS: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
      return cached;
    }

    return normalized;
  }

  private async fetchLivePostOfficesByName(
    query: string,
    limit: number,
  ): Promise<PincodeRecord[]> {
    const env = loadEnv();
    const baseUrl = env.INDIA_POST_API_URL.replace(/\/+$/, '');
    try {
      const res = await fetch(`${baseUrl}/postoffice/${encodeURIComponent(query)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) return [];
      const envelopes = (await res.json()) as IndiaPostEnvelope[];
      const first = Array.isArray(envelopes) ? envelopes[0] : undefined;
      if (first?.Status !== 'Success' || !Array.isArray(first.PostOffice)) return [];
      return this.normalizeOffices(first.PostOffice).slice(0, limit);
    } catch {
      return [];
    }
  }

  private async geocodePincode(
    pincode: string,
    sample: PincodeRecord,
  ): Promise<{ latitude: number; longitude: number } | null> {
    const env = loadEnv();
    const baseUrl = env.GEOCODER_API_URL.replace(/\/+$/, '');
    const headers = {
      Accept: 'application/json',
      'User-Agent': env.GEOCODER_USER_AGENT,
    };

    const queries = [
      `${baseUrl}/search?postalcode=${pincode}&country=India&format=json&limit=1`,
      `${baseUrl}/search?q=${encodeURIComponent(`${sample.district}, ${sample.state}, India`)}&countrycodes=in&format=json&limit=1`,
    ];

    for (const url of queries) {
      try {
        const res = await fetch(url, {
          headers,
          signal: AbortSignal.timeout(GEOCODER_TIMEOUT_MS),
        });
        if (!res.ok) continue;
        const hits = (await res.json()) as NominatimResult[];
        const hit = Array.isArray(hits) ? hits[0] : undefined;
        const latitude = hit?.lat ? Number(hit.lat) : NaN;
        const longitude = hit?.lon ? Number(hit.lon) : NaN;
        if (this.isValidIndiaCoords(latitude, longitude)) {
          return { latitude, longitude };
        }
      } catch (err) {
        this.logger.warn(
          `Geocoder lookup failed for ${pincode}: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    }

    return null;
  }

  private async upsertPincodesIntoDb(
    rows: PincodeRecord[],
    latitude: number,
    longitude: number,
  ): Promise<void> {
    for (const row of rows) {
      await this.prisma.$executeRaw`
        INSERT INTO "geo"."pincodes" ("pincode", "office_name", "district", "state", "state_code", "location", "updated_at")
        VALUES (
          ${row.pincode},
          ${row.officeName.slice(0, 150)},
          ${row.district.slice(0, 100)},
          ${row.state.slice(0, 100)},
          ${row.stateCode.slice(0, 10)},
          ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
          NOW()
        )
        ON CONFLICT ("pincode", "office_name") DO UPDATE SET
          "district" = EXCLUDED."district",
          "state" = EXCLUDED."state",
          "state_code" = EXCLUDED."state_code",
          "location" = EXCLUDED."location",
          "updated_at" = NOW()
      `;
    }
  }

  private normalizeOffices(
    offices: IndiaPostOffice[],
    fallbackPincode?: string,
  ): PincodeRecord[] {
    const seen = new Set<string>();
    const list: PincodeRecord[] = [];

    for (const office of offices) {
      const pincode = (office.Pincode ?? fallbackPincode ?? '').trim();
      const officeName = (office.Name ?? '').trim();
      const district = (office.District ?? '').trim();
      const state = (office.State ?? '').trim();
      if (!/^\d{6}$/.test(pincode) || !officeName || !state) continue;

      const key = `${pincode}::${officeName.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const cleanNullable = (v?: string) => {
        const trimmed = (v ?? '').trim();
        return trimmed && trimmed.toUpperCase() !== 'NA' ? trimmed : null;
      };

      list.push({
        pincode,
        officeName,
        district: district || state,
        state,
        stateCode: this.resolveStateCode(state),
        latitude: null,
        longitude: null,
        block: cleanNullable(office.Block),
        division: cleanNullable(office.Division),
        branchType: cleanNullable(office.BranchType),
        deliveryStatus: cleanNullable(office.DeliveryStatus),
        source: 'INDIA_POST_LIVE',
      });
    }

    // Prioritize Delivery offices and Head Post Offices first for best auto-fill UX
    list.sort((a, b) => {
      const rank = (r: PincodeRecord) =>
        (r.deliveryStatus === 'Delivery' ? 0 : 2) +
        (r.branchType === 'Head Post Office' ? 0 : 1);
      const diff = rank(a) - rank(b);
      return diff !== 0 ? diff : a.officeName.localeCompare(b.officeName);
    });

    return list;
  }

  private resolveStateCode(stateName: string): string {
    const normalized = stateName
      .toLowerCase()
      .replace(/&/g, 'and')
      .replace(/\s+/g, ' ')
      .trim();
    return STATE_CODE_MAP[normalized] ?? 'IN';
  }

  private isValidIndiaCoords(lat: number, lon: number): boolean {
    return (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= 6 &&
      lat <= 38 &&
      lon >= 68 &&
      lon <= 98
    );
  }

  private setNegativeCache(pincode: string): void {
    if (this.negativeCache.size >= NEGATIVE_CACHE_MAX_SIZE) {
      const firstKey = this.negativeCache.keys().next().value;
      if (firstKey) this.negativeCache.delete(firstKey);
    }
    this.negativeCache.set(pincode, Date.now() + NEGATIVE_CACHE_TTL_MS);
  }
}
