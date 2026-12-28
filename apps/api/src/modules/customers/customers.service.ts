import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CustomerCatalog,
  CustomerDeviceDto,
  CustomerDeviceInput,
  CustomerDeviceUpdateInput,
  CustomerProfileDto,
  CustomerProfileUpdateInput,
  CustomerSiteDto,
  CustomerSiteInput,
  CustomerSiteUpdateInput,
  OPEN_TICKET_STATUSES,
  isProductLine,
  ProductLine,
  RateCardItemDto,
  SiteContactDto,
  SiteContactInput,
  TicketStatus,
} from '@anexticket/shared';
import { AppException } from '../../common/exceptions/app-exception';
import { RequestMeta } from '../../common/types/auth-principal';
import { newId } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const MAX_SITES_PER_CUSTOMER = 50;
export const MAX_DEVICES_PER_CUSTOMER = 500;
const MAX_CONTACTS_PER_SITE = 5;

const siteInclude = {
  contacts: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
  _count: { select: { devices: { where: { isActive: true } } } },
} satisfies Prisma.CustomerSiteInclude;

const deviceInclude = {
  site: { select: { label: true } },
  deviceType: { select: { id: true, code: true, name: true, serviceCategoryCode: true } },
  brand: { select: { id: true, code: true, name: true } },
} satisfies Prisma.CustomerDeviceInclude;

type SiteRow = Prisma.CustomerSiteGetPayload<{ include: typeof siteInclude }>;
type DeviceRow = Prisma.CustomerDeviceGetPayload<{ include: typeof deviceInclude }>;

function isoDate(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function parseIsoDate(v: string | undefined): Date | undefined {
  return v ? new Date(`${v}T00:00:00.000Z`) : undefined;
}

export function toContactDto(c: {
  id: string;
  name: string;
  phone: string;
  designation: string | null;
  isPrimary: boolean;
}): SiteContactDto {
  return { id: c.id, name: c.name, phone: c.phone, designation: c.designation, isPrimary: c.isPrimary };
}

export function toDeviceDto(d: DeviceRow): CustomerDeviceDto {
  return {
    id: d.id,
    siteId: d.siteId,
    siteLabel: d.site.label,
    deviceType: {
      id: d.deviceType.id,
      code: d.deviceType.code,
      name: d.deviceType.name,
      productLine: d.deviceType.serviceCategoryCode,
    },
    brand: d.brand,
    model: d.model,
    serialNo: d.serialNo,
    quantity: d.quantity,
    installDate: isoDate(d.installDate),
    warrantyTill: isoDate(d.warrantyTill),
    notes: d.notes,
  };
}

export function toRateCardDto(r: {
  id: string;
  code: string;
  name: string;
  description: string | null;
  unit: RateCardItemDto['unit'];
  pricePaise: number;
  sortOrder: number;
  isActive: boolean;
  serviceCategory: { code: string };
}): RateCardItemDto {
  return {
    id: r.id,
    productLine: r.serviceCategory.code as ProductLine,
    code: r.code,
    name: r.name,
    description: r.description,
    unit: r.unit,
    pricePaise: r.pricePaise,
    sortOrder: r.sortOrder,
    isActive: r.isActive,
  };
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Resolves the caller's customer profile id; 404 for non-customer accounts. */
  async requireCustomerId(userId: string): Promise<string> {
    const profile = await this.prisma.customerProfile.findUnique({
      where: { userId },
      select: { id: true },
    });
    if (!profile) {
      throw new AppException('CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found', HttpStatus.NOT_FOUND);
    }
    return profile.id;
  }

  // ---------------------------------------------------------------------------
  // Profile
  // ---------------------------------------------------------------------------

  async getProfile(userId: string): Promise<CustomerProfileDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { customerProfile: true },
    });
    if (!user?.customerProfile) {
      throw new AppException('CUSTOMER_PROFILE_NOT_FOUND', 'Customer profile not found', HttpStatus.NOT_FOUND);
    }
    const p = user.customerProfile;
    return {
      userId: user.id,
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      preferredLanguage: user.preferredLanguage,
      accountType: p.accountType,
      companyName: p.companyName,
      gstin: p.gstin,
      addressLine: p.addressLine,
      city: p.city,
      state: p.state,
      pincode: p.pincode,
    };
  }

  async updateProfile(
    userId: string,
    input: CustomerProfileUpdateInput,
    meta: RequestMeta,
  ): Promise<CustomerProfileDto> {
    const before = await this.getProfile(userId);
    if (input.email && input.email !== before.email) {
      const taken = await this.prisma.user.findFirst({
        where: { email: input.email, id: { not: userId } },
        select: { id: true },
      });
      if (taken) {
        throw new AppException('EMAIL_IN_USE', 'This email is already used by another account', HttpStatus.CONFLICT);
      }
    }
    const isBusiness = before.accountType === 'BUSINESS';
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: input.fullName,
        email: input.email,
        preferredLanguage: input.preferredLanguage,
        customerProfile: {
          update: {
            companyName: isBusiness ? input.companyName : undefined,
            gstin: isBusiness ? input.gstin : undefined,
            addressLine: input.addressLine,
            city: input.city,
            state: input.state,
            pincode: input.pincode,
          },
        },
      },
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_PROFILE_UPDATED',
      entity: 'customer_profile',
      entityId: userId,
      after: { fields: Object.keys(input) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getProfile(userId);
  }

  // ---------------------------------------------------------------------------
  // Sites
  // ---------------------------------------------------------------------------

  private async toSiteDto(customerId: string, sites: SiteRow[]): Promise<CustomerSiteDto[]> {
    const open = await this.prisma.ticket.groupBy({
      by: ['siteId'],
      where: {
        customerId,
        siteId: { in: sites.map((s) => s.id) },
        status: { in: OPEN_TICKET_STATUSES as TicketStatus[] },
      },
      _count: { _all: true },
    });
    const openBySite = new Map(open.map((o) => [o.siteId, o._count._all]));
    return sites.map((s) => ({
      id: s.id,
      label: s.label,
      addressLine: s.addressLine,
      landmark: s.landmark,
      city: s.city,
      district: s.district,
      state: s.state,
      pincode: s.pincode,
      latitude: s.latitude,
      longitude: s.longitude,
      isDefault: s.isDefault,
      contacts: s.contacts.map(toContactDto),
      deviceCount: s._count.devices,
      openTicketCount: openBySite.get(s.id) ?? 0,
    }));
  }

  async listSites(userId: string): Promise<CustomerSiteDto[]> {
    const customerId = await this.requireCustomerId(userId);
    const sites = await this.prisma.customerSite.findMany({
      where: { customerId, isActive: true },
      include: siteInclude,
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    return this.toSiteDto(customerId, sites);
  }

  /** Loads an active site owned by the customer; 404 otherwise (never reveals other customers' sites). */
  async requireOwnSite(customerId: string, siteId: string): Promise<SiteRow> {
    const site = await this.prisma.customerSite.findFirst({
      where: { id: siteId, customerId, isActive: true },
      include: siteInclude,
    });
    if (!site) {
      throw new AppException('SITE_NOT_FOUND', 'Site not found', HttpStatus.NOT_FOUND);
    }
    return site;
  }

  async getSite(userId: string, siteId: string): Promise<CustomerSiteDto> {
    const customerId = await this.requireCustomerId(userId);
    const site = await this.requireOwnSite(customerId, siteId);
    return (await this.toSiteDto(customerId, [site]))[0];
  }

  async createSite(userId: string, input: CustomerSiteInput, meta: RequestMeta): Promise<CustomerSiteDto> {
    const customerId = await this.requireCustomerId(userId);
    const count = await this.prisma.customerSite.count({ where: { customerId, isActive: true } });
    if (count >= MAX_SITES_PER_CUSTOMER) {
      throw new AppException('SITE_LIMIT', `You can save up to ${MAX_SITES_PER_CUSTOMER} sites`, HttpStatus.CONFLICT);
    }
    const contacts = input.contacts ?? [];
    const hasPrimary = contacts.some((c) => c.isPrimary);
    const makeDefault = count === 0 || Boolean(input.isDefault);
    const siteId = newId();

    await this.prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.customerSite.updateMany({ where: { customerId, isDefault: true }, data: { isDefault: false } });
      }
      await tx.customerSite.create({
        data: {
          id: siteId,
          customerId,
          label: input.label,
          addressLine: input.addressLine,
          landmark: input.landmark ?? null,
          city: input.city,
          district: input.district ?? null,
          state: input.state,
          pincode: input.pincode,
          latitude: input.latitude,
          longitude: input.longitude,
          isDefault: makeDefault,
          contacts: {
            create: contacts.map((c, i) => ({
              id: newId(),
              name: c.name,
              phone: c.phone,
              designation: c.designation ?? null,
              isPrimary: hasPrimary ? Boolean(c.isPrimary) : i === 0,
            })),
          },
        },
      });
    });

    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_SITE_CREATED',
      entity: 'customer_site',
      entityId: siteId,
      after: { label: input.label, pincode: input.pincode, contacts: contacts.length },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getSite(userId, siteId);
  }

  async updateSite(
    userId: string,
    siteId: string,
    input: CustomerSiteUpdateInput,
    meta: RequestMeta,
  ): Promise<CustomerSiteDto> {
    const customerId = await this.requireCustomerId(userId);
    const before = await this.requireOwnSite(customerId, siteId);
    if (input.isDefault === false && before.isDefault) {
      throw new AppException(
        'DEFAULT_SITE_REQUIRED',
        'Make another site the default instead of turning this one off',
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      if (input.isDefault) {
        await tx.customerSite.updateMany({
          where: { customerId, isDefault: true, id: { not: siteId } },
          data: { isDefault: false },
        });
      }
      await tx.customerSite.update({
        where: { id: siteId },
        data: {
          label: input.label,
          addressLine: input.addressLine,
          landmark: input.landmark,
          city: input.city,
          district: input.district,
          state: input.state,
          pincode: input.pincode,
          latitude: input.latitude,
          longitude: input.longitude,
          isDefault: input.isDefault,
        },
      });
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_SITE_UPDATED',
      entity: 'customer_site',
      entityId: siteId,
      before: { label: before.label, pincode: before.pincode },
      after: { fields: Object.keys(input) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getSite(userId, siteId);
  }

  /** Archives a site (kept for ticket history). Refused while it has open requests. */
  async archiveSite(userId: string, siteId: string, meta: RequestMeta): Promise<{ archived: true }> {
    const customerId = await this.requireCustomerId(userId);
    const site = await this.requireOwnSite(customerId, siteId);
    const open = await this.prisma.ticket.count({
      where: { siteId, status: { in: OPEN_TICKET_STATUSES as TicketStatus[] } },
    });
    if (open > 0) {
      throw new AppException(
        'SITE_HAS_OPEN_REQUESTS',
        'This site has open requests. Remove it after they are closed.',
        HttpStatus.CONFLICT,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.customerSite.update({ where: { id: siteId }, data: { isActive: false, isDefault: false } });
      await tx.customerDevice.updateMany({ where: { siteId }, data: { isActive: false } });
      if (site.isDefault) {
        const next = await tx.customerSite.findFirst({
          where: { customerId, isActive: true },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        if (next) await tx.customerSite.update({ where: { id: next.id }, data: { isDefault: true } });
      }
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_SITE_ARCHIVED',
      entity: 'customer_site',
      entityId: siteId,
      before: { label: site.label },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { archived: true };
  }

  async addContact(
    userId: string,
    siteId: string,
    input: SiteContactInput,
    meta: RequestMeta,
  ): Promise<CustomerSiteDto> {
    const customerId = await this.requireCustomerId(userId);
    const site = await this.requireOwnSite(customerId, siteId);
    if (site.contacts.length >= MAX_CONTACTS_PER_SITE) {
      throw new AppException('CONTACT_LIMIT', `Up to ${MAX_CONTACTS_PER_SITE} contacts per site`, HttpStatus.CONFLICT);
    }
    const makePrimary = site.contacts.length === 0 || Boolean(input.isPrimary);
    await this.prisma.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.siteContact.updateMany({ where: { siteId }, data: { isPrimary: false } });
      }
      await tx.siteContact.create({
        data: {
          id: newId(),
          siteId,
          name: input.name,
          phone: input.phone,
          designation: input.designation ?? null,
          isPrimary: makePrimary,
        },
      });
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'SITE_CONTACT_ADDED',
      entity: 'customer_site',
      entityId: siteId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getSite(userId, siteId);
  }

  async removeContact(
    userId: string,
    siteId: string,
    contactId: string,
    meta: RequestMeta,
  ): Promise<CustomerSiteDto> {
    const customerId = await this.requireCustomerId(userId);
    const site = await this.requireOwnSite(customerId, siteId);
    const contact = site.contacts.find((c) => c.id === contactId);
    if (!contact) {
      throw new AppException('CONTACT_NOT_FOUND', 'Contact not found', HttpStatus.NOT_FOUND);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.siteContact.delete({ where: { id: contactId } });
      if (contact.isPrimary) {
        const next = site.contacts.find((c) => c.id !== contactId);
        if (next) await tx.siteContact.update({ where: { id: next.id }, data: { isPrimary: true } });
      }
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'SITE_CONTACT_REMOVED',
      entity: 'customer_site',
      entityId: siteId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return this.getSite(userId, siteId);
  }

  // ---------------------------------------------------------------------------
  // Devices
  // ---------------------------------------------------------------------------

  async listDevices(userId: string, siteId?: string): Promise<CustomerDeviceDto[]> {
    const customerId = await this.requireCustomerId(userId);
    const devices = await this.prisma.customerDevice.findMany({
      where: { customerId, isActive: true, ...(siteId ? { siteId } : {}) },
      include: deviceInclude,
      orderBy: { createdAt: 'asc' },
    });
    return devices.map(toDeviceDto);
  }

  private async checkDeviceRefs(deviceTypeId?: string, brandId?: string): Promise<void> {
    if (deviceTypeId) {
      const t = await this.prisma.deviceType.findFirst({ where: { id: deviceTypeId, isActive: true } });
      if (!t) throw new AppException('DEVICE_TYPE_NOT_FOUND', 'Unknown device type', HttpStatus.BAD_REQUEST);
    }
    if (brandId) {
      const b = await this.prisma.brand.findFirst({ where: { id: brandId, isActive: true } });
      if (!b) throw new AppException('BRAND_NOT_FOUND', 'Unknown brand', HttpStatus.BAD_REQUEST);
    }
  }

  private checkWarranty(installDate?: string, warrantyTill?: string): void {
    if (installDate && warrantyTill && warrantyTill < installDate) {
      throw new AppException(
        'VALIDATION_ERROR',
        'Warranty end date cannot be before the install date',
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ field: 'warrantyTill', message: 'Must be on or after the install date' }],
      );
    }
  }

  async createDevice(userId: string, input: CustomerDeviceInput, meta: RequestMeta): Promise<CustomerDeviceDto> {
    const customerId = await this.requireCustomerId(userId);
    await this.requireOwnSite(customerId, input.siteId);
    await this.checkDeviceRefs(input.deviceTypeId, input.brandId);
    this.checkWarranty(input.installDate, input.warrantyTill);
    const count = await this.prisma.customerDevice.count({ where: { customerId, isActive: true } });
    if (count >= MAX_DEVICES_PER_CUSTOMER) {
      throw new AppException('DEVICE_LIMIT', `You can save up to ${MAX_DEVICES_PER_CUSTOMER} devices`, HttpStatus.CONFLICT);
    }
    const device = await this.prisma.customerDevice.create({
      data: {
        id: newId(),
        customerId,
        siteId: input.siteId,
        deviceTypeId: input.deviceTypeId,
        brandId: input.brandId ?? null,
        model: input.model ?? null,
        serialNo: input.serialNo ?? null,
        quantity: input.quantity ?? 1,
        installDate: parseIsoDate(input.installDate) ?? null,
        warrantyTill: parseIsoDate(input.warrantyTill) ?? null,
        notes: input.notes ?? null,
      },
      include: deviceInclude,
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_DEVICE_ADDED',
      entity: 'customer_device',
      entityId: device.id,
      after: { siteId: input.siteId, deviceType: device.deviceType.code, quantity: device.quantity },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return toDeviceDto(device);
  }

  async requireOwnDevice(customerId: string, deviceId: string): Promise<DeviceRow> {
    const device = await this.prisma.customerDevice.findFirst({
      where: { id: deviceId, customerId, isActive: true },
      include: deviceInclude,
    });
    if (!device) {
      throw new AppException('DEVICE_NOT_FOUND', 'Device not found', HttpStatus.NOT_FOUND);
    }
    return device;
  }

  async updateDevice(
    userId: string,
    deviceId: string,
    input: CustomerDeviceUpdateInput,
    meta: RequestMeta,
  ): Promise<CustomerDeviceDto> {
    const customerId = await this.requireCustomerId(userId);
    const before = await this.requireOwnDevice(customerId, deviceId);
    if (input.siteId) await this.requireOwnSite(customerId, input.siteId);
    await this.checkDeviceRefs(input.deviceTypeId, input.brandId);
    this.checkWarranty(
      input.installDate ?? isoDate(before.installDate) ?? undefined,
      input.warrantyTill ?? isoDate(before.warrantyTill) ?? undefined,
    );
    const device = await this.prisma.customerDevice.update({
      where: { id: deviceId },
      data: {
        siteId: input.siteId,
        deviceTypeId: input.deviceTypeId,
        brandId: input.brandId,
        model: input.model,
        serialNo: input.serialNo,
        quantity: input.quantity,
        installDate: parseIsoDate(input.installDate),
        warrantyTill: parseIsoDate(input.warrantyTill),
        notes: input.notes,
      },
      include: deviceInclude,
    });
    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_DEVICE_UPDATED',
      entity: 'customer_device',
      entityId: deviceId,
      after: { fields: Object.keys(input) },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return toDeviceDto(device);
  }

  async removeDevice(userId: string, deviceId: string, meta: RequestMeta): Promise<{ removed: true }> {
    const customerId = await this.requireCustomerId(userId);
    await this.requireOwnDevice(customerId, deviceId);
    await this.prisma.customerDevice.update({ where: { id: deviceId }, data: { isActive: false } });
    await this.audit.record({
      actorUserId: userId,
      action: 'CUSTOMER_DEVICE_REMOVED',
      entity: 'customer_device',
      entityId: deviceId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { removed: true };
  }

  // ---------------------------------------------------------------------------
  // Catalog (what a customer can book)
  // ---------------------------------------------------------------------------

  async getCatalog(): Promise<CustomerCatalog> {
    const [categories, deviceTypes, brands] = await Promise.all([
      this.prisma.serviceCategory.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: 'asc' },
        include: {
          issueTypes: { where: { isActive: true }, orderBy: { name: 'asc' } },
          rateCardItems: {
            where: { isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
            include: { serviceCategory: { select: { code: true } } },
          },
        },
      }),
      this.prisma.deviceType.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true, serviceCategoryCode: true },
      }),
      this.prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true },
      }),
    ]);
    return {
      productLines: categories.map((c) => ({
        code: c.code as ProductLine,
        name: c.name,
        description: c.description,
        issueTypes: c.issueTypes.map((i) => ({
          code: i.code,
          name: i.name,
          defaultPriority: i.defaultPriority,
        })),
        rateCard: c.rateCardItems.map(toRateCardDto),
      })),
      deviceTypes: deviceTypes.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        productLine: t.serviceCategoryCode && categories.some((c) => c.code === t.serviceCategoryCode) ? t.serviceCategoryCode : null,
      })),
      brands,
    };
  }
}
