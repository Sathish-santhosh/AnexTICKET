import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../common/exceptions/app-exception';
import { PrismaService } from '../../prisma/prisma.service';

export interface PincodeRecord {
  pincode: string;
  officeName: string;
  district: string;
  state: string;
  stateCode: string;
  latitude: number;
  longitude: number;
}

@Injectable()
export class GeoService {
  constructor(private readonly prisma: PrismaService) {}

  async searchPincodes(query: string, limit = 20): Promise<PincodeRecord[]> {
    const clean = query.trim();
    const safeLimit = Math.min(50, Math.max(1, limit));
    if (!clean) {
      return this.prisma.$queryRaw<PincodeRecord[]>`
        SELECT
          "pincode",
          "office_name" AS "officeName",
          "district",
          "state",
          "state_code" AS "stateCode",
          ST_Y("location"::geometry) AS "latitude",
          ST_X("location"::geometry) AS "longitude"
        FROM "geo"."pincodes"
        ORDER BY "pincode" ASC
        LIMIT ${safeLimit}
      `;
    }

    const pattern = `%${clean}%`;
    return this.prisma.$queryRaw<PincodeRecord[]>`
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
      ORDER BY "pincode" ASC
      LIMIT ${safeLimit}
    `;
  }

  async findByPincode(pincode: string): Promise<PincodeRecord[]> {
    if (!/^\d{6}$/.test(pincode)) {
      throw new AppException('INVALID_PINCODE', 'Pincode must be a 6-digit number', HttpStatus.BAD_REQUEST);
    }
    return this.prisma.$queryRaw<PincodeRecord[]>`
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
  }
}
