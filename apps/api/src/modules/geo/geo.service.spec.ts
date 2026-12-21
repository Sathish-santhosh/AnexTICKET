import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';
import { PrismaService } from '../../prisma/prisma.service';
import { GeoService } from './geo.service';

describe('GeoService (All-India Postal Lookup + PostGIS Cache)', () => {
  const originalFetch = global.fetch;

  beforeAll(() => {
    process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5434/test';
    process.env.OTP_HMAC_PEPPER ??= 'a'.repeat(32);
    process.env.CSRF_SECRET ??= 'b'.repeat(32);
    process.env.INTERNAL_SERVICE_JWT_SECRET ??= 'c'.repeat(32);
    process.env.DATA_ENCRYPTION_KEY ??= 'd'.repeat(32);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function makePrismaStub(dbRows: unknown[] = []) {
    return {
      $queryRaw: jest.fn().mockResolvedValue(dbRows),
      $executeRaw: jest.fn().mockResolvedValue(1),
    } as unknown as PrismaService;
  }

  it('rejects non-6-digit pincodes without calling external APIs', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    const svc = new GeoService(makePrismaStub());

    await expect(svc.findByPincode('5600A1')).rejects.toMatchObject({
      status: HttpStatus.BAD_REQUEST,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns cached PostGIS record without hitting India Post', async () => {
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
    const prisma = makePrismaStub([
      {
        pincode: '560001',
        officeName: 'Bangalore GPO',
        district: 'Bangalore',
        state: 'Karnataka',
        stateCode: 'KA',
        latitude: 12.9797,
        longitude: 77.5947,
      },
    ]);
    const svc = new GeoService(prisma);

    const rows = await svc.findByPincode('560001');
    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe('DB_CACHE');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fetches uncached Indian pincode live, normalizes/sorts offices, geocodes, and caches into PostGIS', async () => {
    const fetchSpy = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            Status: 'Success',
            PostOffice: [
              {
                Name: 'Vasanthanagar',
                BranchType: 'Sub Post Office',
                DeliveryStatus: 'Non-Delivery',
                District: 'Bangalore',
                Division: 'Bangalore East',
                Block: 'NA',
                State: 'Karnataka',
                Pincode: '560001',
              },
              {
                Name: 'Bangalore ',
                BranchType: 'Head Post Office',
                DeliveryStatus: 'Delivery',
                District: 'Bangalore',
                Division: 'Bangalore GPO',
                Block: 'Bangalore North',
                State: 'Karnataka',
                Pincode: '560001',
              },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ lat: '12.9797037', lon: '77.5946950' }],
      });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const prisma = makePrismaStub([]);
    const svc = new GeoService(prisma);

    const rows = await svc.findByPincode('641001');
    expect(rows).toHaveLength(2);
    // Delivery Head Post Office should sort first, trimmed
    expect(rows[0].officeName).toBe('Bangalore');
    expect(rows[0].stateCode).toBe('KA');
    expect(rows[0].latitude).toBeCloseTo(12.9797, 3);
    expect(rows[1].block).toBeNull();
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it('still returns exact India Post address when geocoder fails (no fake 0,0 written to PostGIS)', async () => {
    const fetchSpy = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [
          {
            Status: 'Success',
            PostOffice: [
              {
                Name: 'Jaipur GPO',
                BranchType: 'Head Post Office',
                DeliveryStatus: 'Delivery',
                District: 'Jaipur',
                State: 'Rajasthan',
                Pincode: '302001',
              },
            ],
          },
        ],
      })
      .mockResolvedValue({ ok: false });
    global.fetch = fetchSpy as unknown as typeof fetch;

    const prisma = makePrismaStub([]);
    const svc = new GeoService(prisma);

    const rows = await svc.findByPincode('302001');
    expect(rows).toHaveLength(1);
    expect(rows[0].stateCode).toBe('RJ');
    expect(rows[0].latitude).toBeNull();
    expect(rows[0].longitude).toBeNull();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('throws 503 POSTAL_LOOKUP_UNAVAILABLE when India Post is unreachable', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch;
    const svc = new GeoService(makePrismaStub([]));

    await expect(svc.findByPincode('700001')).rejects.toBeInstanceOf(AppException);
  });
});
