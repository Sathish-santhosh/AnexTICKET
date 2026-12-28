import 'dotenv/config';
import { hash } from '@node-rs/argon2';
import {
  PartnerApprovalStatus,
  PartnerStatus,
  PrismaClient,
  PriorityLevel,
  SlaCalendarType,
  UserStatus,
  UserType,
} from '@prisma/client';
import { PERMISSIONS, PRODUCT_LINE_SHORT_LABELS, ROLE_PERMISSION_MATRIX, RoleCode } from '@anexticket/shared';
import { computeAuditRowHash, encryptSecret } from '../src/common/crypto/crypto.util';
import { newId } from '../src/common/utils/uuid';

const prisma = new PrismaClient();

const ROLE_META: Record<RoleCode, { name: string; description: string; scope: UserType }> = {
  SUPER_ADMIN: {
    name: 'Super Admin',
    description: 'Platform settings, admin users, policies, final approvals, and audit logs',
    scope: UserType.ADMIN,
  },
  OPERATIONS_MANAGER: {
    name: 'Operations Manager',
    description: 'Monitor requests, handle unassigned/escalated jobs, reassign, suspend partners',
    scope: UserType.ADMIN,
  },
  VERIFICATION_OFFICER: {
    name: 'Verification Officer',
    description: 'Review partner applications, documents, financials, and assign tiers',
    scope: UserType.ADMIN,
  },
  SUPPORT_AGENT: {
    name: 'Support Agent',
    description: 'Customer/partner queries, timelines, complaint intake (no financial docs)',
    scope: UserType.ADMIN,
  },
  MANAGEMENT_VIEWER: {
    name: 'Management Viewer',
    description: 'Read-only access to dashboards and reports',
    scope: UserType.ADMIN,
  },
  PARTNER_OWNER: {
    name: 'Partner Owner',
    description: 'Full access to own partner company, financials, users, engineers, and tickets',
    scope: UserType.PARTNER_USER,
  },
  PARTNER_MANAGER: {
    name: 'Partner Manager / Dispatcher',
    description: 'Accept/reject offers, assign engineers, and track partner tickets',
    scope: UserType.PARTNER_USER,
  },
  ENGINEER: {
    name: 'Field Engineer',
    description: 'Execute assigned field visits, upload evidence, and verify completion OTP',
    scope: UserType.ENGINEER,
  },
  CUSTOMER: {
    name: 'Customer',
    description: 'Manage sites/devices, raise CCTV service requests, confirm completion, rate',
    scope: UserType.CUSTOMER,
  },
};

const SEED_DEV_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'AnexTicket@2027!';
// Deterministic base32 TOTP secret for LOCAL DEVELOPMENT ONLY (never use in production!)
const SEED_ADMIN_TOTP_SECRET =
  process.env.SEED_ADMIN_TOTP_SECRET || 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const DATA_ENCRYPTION_KEY =
  process.env.DATA_ENCRYPTION_KEY ||
  'dev-only-replace-with-64-hex-chars-data-enc-key-0123456789abcdef';

async function main() {
  console.log('Seeding AnexTicket Phase 1 foundation data...');

  // 1. Permissions
  const permissionMap = new Map<string, string>();
  for (const code of PERMISSIONS) {
    const existing = await prisma.permission.findUnique({ where: { code } });
    const record =
      existing ??
      (await prisma.permission.create({
        data: {
          id: newId(),
          code,
          description: `Permission: ${code}`,
        },
      }));
    permissionMap.set(code, record.id);
  }

  // 2. Roles & Role-Permission links
  const roleMap = new Map<RoleCode, string>();
  for (const [code, meta] of Object.entries(ROLE_META) as [RoleCode, (typeof ROLE_META)[RoleCode]][]) {
    const existing = await prisma.role.findUnique({ where: { code } });
    const role =
      existing ??
      (await prisma.role.create({
        data: {
          id: newId(),
          code,
          name: meta.name,
          description: meta.description,
          scope: meta.scope,
          isSystem: true,
        },
      }));
    roleMap.set(code, role.id);

    for (const permCode of ROLE_PERMISSION_MATRIX[code]) {
      const permissionId = permissionMap.get(permCode);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }

  // 3. Service categories & issue types (AnexGATE / AnexSECURE multi-product catalog)
  const categories = [
    {
      code: 'CCTV',
      name: 'CCTV & Surveillance',
      description: 'IP/HD cameras, DVR/NVR repair, storage replacement, new point installation',
      sortOrder: 1,
      issues: [
        { code: 'CCTV_ALL_CAMERAS_DOWN', name: 'All cameras down', priority: PriorityLevel.CRITICAL },
        { code: 'CCTV_RECORDING_STOPPED', name: 'DVR/NVR not recording', priority: PriorityLevel.HIGH },
        { code: 'CCTV_SINGLE_CAMERA_OFFLINE', name: 'Single camera offline', priority: PriorityLevel.NORMAL },
        { code: 'CCTV_BLURRY_VIDEO', name: 'Blurry / distorted video', priority: PriorityLevel.NORMAL },
        { code: 'CCTV_POWER_SUPPLY_FAULT', name: 'SMPS / power supply fault', priority: PriorityLevel.HIGH },
        { code: 'CCTV_NEW_INSTALL', name: 'New camera point installation', priority: PriorityLevel.LOW },
      ],
    },
    {
      code: 'IAS',
      name: 'Intrusion Alarm System',
      description: 'Burglar alarm panels, PIR and door sensors, glass-break detectors, sirens and keypads',
      sortOrder: 2,
      issues: [
        { code: 'IAS_PANEL_DOWN', name: 'Alarm panel offline / not arming', priority: PriorityLevel.CRITICAL },
        { code: 'IAS_SIREN_FAULT', name: 'Siren / hooter not working', priority: PriorityLevel.HIGH },
        { code: 'IAS_FALSE_ALARM', name: 'Frequent false alarms', priority: PriorityLevel.HIGH },
        { code: 'IAS_SENSOR_FAULT', name: 'PIR / door contact / glass-break sensor fault', priority: PriorityLevel.NORMAL },
        { code: 'IAS_NEW_INSTALL', name: 'New zone / sensor installation', priority: PriorityLevel.LOW },
      ],
    },
    {
      code: 'ACS',
      name: 'Access Control & Time Attendance',
      description: 'Biometric and card readers, door controllers, EM locks, boom barriers and attendance terminals',
      sortOrder: 3,
      issues: [
        { code: 'ACS_DOOR_LOCKED_OUT', name: 'Door not opening / users locked out', priority: PriorityLevel.CRITICAL },
        { code: 'ACS_READER_FAULT', name: 'Biometric / card reader not responding', priority: PriorityLevel.HIGH },
        { code: 'ACS_LOCK_FAULT', name: 'EM lock / door controller fault', priority: PriorityLevel.HIGH },
        { code: 'ACS_ATTENDANCE_SYNC', name: 'Attendance data not syncing', priority: PriorityLevel.NORMAL },
        { code: 'ACS_USER_ENROLMENT', name: 'User enrolment / access rights update', priority: PriorityLevel.LOW },
      ],
    },
    {
      code: 'AFAS',
      name: 'Fire Alarm System',
      description: 'Fire alarm panels, smoke and heat detectors, manual call points, hooters and loop wiring',
      sortOrder: 4,
      issues: [
        { code: 'AFAS_PANEL_FAULT', name: 'Fire alarm panel fault / trouble signal', priority: PriorityLevel.CRITICAL },
        { code: 'AFAS_DETECTOR_FAULT', name: 'Smoke / heat detector fault', priority: PriorityLevel.HIGH },
        { code: 'AFAS_FALSE_ALARM', name: 'False fire alarm', priority: PriorityLevel.HIGH },
        { code: 'AFAS_HOOTER_MCP', name: 'Hooter / manual call point not working', priority: PriorityLevel.HIGH },
        { code: 'AFAS_PREVENTIVE_CHECK', name: 'Preventive maintenance / fire safety check', priority: PriorityLevel.LOW },
      ],
    },
  ];

  for (const cat of categories) {
    const existing = await prisma.serviceCategory.findUnique({ where: { code: cat.code } });
    const category =
      existing ??
      (await prisma.serviceCategory.create({
        data: {
          id: newId(),
          code: cat.code,
          name: cat.name,
          shortName: PRODUCT_LINE_SHORT_LABELS[cat.code] ?? null,
          description: cat.description,
          sortOrder: cat.sortOrder,
        },
      }));

    for (const issue of cat.issues) {
      await prisma.issueType.upsert({
        where: { code: issue.code },
        update: { name: issue.name, defaultPriority: issue.priority },
        create: {
          id: newId(),
          serviceCategoryId: category.id,
          code: issue.code,
          name: issue.name,
          defaultPriority: issue.priority,
        },
      });
    }
  }

  // Deactivate retired product lines (v3 CCTV-only codes and the v4 network lines).
  // Rows stay so old tickets keep their history; they just cannot be picked any more.
  const retiredLines = ['REPAIR', 'INSTALLATION', 'MAINTENANCE', 'ROUTER', 'FIREWALL', 'OT_SHIELD'];
  await prisma.serviceCategory.updateMany({
    where: { code: { in: retiredLines } },
    data: { isActive: false },
  });
  await prisma.issueType.updateMany({
    where: { serviceCategory: { code: { in: retiredLines } } },
    data: { isActive: false },
  });
  await prisma.rateCardItem.updateMany({
    where: { serviceCategory: { code: { in: retiredLines } } },
    data: { isActive: false },
  });
  await prisma.issueType.updateMany({
    where: {
      code: {
        in: [
          'ALL_CAMERAS_DOWN',
          'RECORDING_STOPPED',
          'SINGLE_CAMERA_OFFLINE',
          'BLURRY_VIDEO',
          'POWER_SUPPLY_FAULT',
          'NEW_SITE_INSTALL',
          'ADD_CAMERA_POINT',
          'MOBILE_APP_SETUP',
          'ROUTINE_CHECKUP',
          'ANGLE_ADJUSTMENT',
          'HDD_REPLACEMENT',
        ],
      },
    },
    data: { isActive: false },
  });

  // 4. Device types (tagged with their product line) & OEM brands
  for (const [code, name, line] of [
    ['CAMERA_IP', 'IP / Dome / Bullet Camera', 'CCTV'],
    ['CAMERA_PTZ', 'PTZ Camera', 'CCTV'],
    ['DVR_NVR', 'DVR / NVR Recorder', 'CCTV'],
    ['IAS_CONTROL_PANEL', 'Intrusion Alarm Control Panel', 'IAS'],
    ['IAS_KEYPAD', 'Alarm Keypad', 'IAS'],
    ['IAS_MOTION_SENSOR', 'PIR / Motion Sensor', 'IAS'],
    ['IAS_DOOR_CONTACT', 'Magnetic Door / Window Contact', 'IAS'],
    ['IAS_GLASS_BREAK', 'Glass-break Detector', 'IAS'],
    ['IAS_SIREN', 'Siren / Strobe', 'IAS'],
    ['ACS_BIOMETRIC', 'Biometric / Face Reader', 'ACS'],
    ['ACS_CARD_READER', 'RFID / Card Reader', 'ACS'],
    ['ACS_CONTROLLER', 'Door Access Controller', 'ACS'],
    ['ACS_EM_LOCK', 'EM Lock / Electric Strike', 'ACS'],
    ['ACS_TA_TERMINAL', 'Time Attendance Terminal', 'ACS'],
    ['ACS_BARRIER', 'Boom Barrier / Turnstile', 'ACS'],
    ['AFAS_CONTROL_PANEL', 'Fire Alarm Control Panel', 'AFAS'],
    ['AFAS_SMOKE_DETECTOR', 'Smoke Detector', 'AFAS'],
    ['AFAS_HEAT_DETECTOR', 'Heat Detector', 'AFAS'],
    ['AFAS_MCP', 'Manual Call Point', 'AFAS'],
    ['AFAS_HOOTER', 'Hooter / Sounder Strobe', 'AFAS'],
    ['AFAS_RESPONSE_INDICATOR', 'Response Indicator', 'AFAS'],
    ['SMPS_UPS', 'Power Supply (SMPS / UPS)', null],
    ['CABLING', 'Structured Cabling & Fiber', null],
  ] as const) {
    await prisma.deviceType.upsert({
      where: { code },
      update: { name, serviceCategoryCode: line, isActive: true },
      create: { id: newId(), code, name, serviceCategoryCode: line },
    });
  }
  await prisma.deviceType.updateMany({
    where: { code: { in: ['ROUTER', 'SWITCH_MANAGED', 'WIFI_AP', 'FIREWALL_NGFW', 'OT_SHIELD_GATEWAY', 'OT_SENSOR'] } },
    data: { isActive: false },
  });

  for (const [code, name] of [
    ['ANEXGATE', 'AnexGATE'],
    ['ANEXSECURE', 'AnexSECURE'],
    ['HIKVISION', 'Hikvision'],
    ['CP_PLUS', 'CP Plus'],
    ['DAHUA', 'Dahua'],
    ['HONEYWELL', 'Honeywell'],
    ['BOSCH', 'Bosch'],
    ['SIEMENS', 'Siemens'],
    ['NOTIFIER', 'Notifier'],
    ['RAVEL', 'Ravel'],
    ['DSC', 'DSC'],
    ['TEXECOM', 'Texecom'],
    ['ZKTECO', 'ZKTeco'],
    ['ESSL', 'eSSL'],
    ['MATRIX', 'Matrix'],
    ['OTHER', 'Other / Generic'],
  ] as const) {
    await prisma.brand.upsert({
      where: { code },
      update: { name },
      create: { id: newId(), code, name },
    });
  }

  // 5. Priority-based SLA policies (doc 01 §5.7, doc 02 §10)
  const slaPolicies = [
    {
      priority: PriorityLevel.CRITICAL,
      assignWithinMinutes: 60,
      reachWithinMinutes: 240,
      completeWithinMinutes: 480,
      reminderAfterMinutes: 60,
      escalateAfterMinutes: 120,
      calendar: SlaCalendarType.ALWAYS_24X7,
    },
    {
      priority: PriorityLevel.HIGH,
      assignWithinMinutes: 120,
      reachWithinMinutes: 480,
      completeWithinMinutes: 1440,
      reminderAfterMinutes: 240,
      escalateAfterMinutes: 480,
      calendar: SlaCalendarType.ALWAYS_24X7,
    },
    {
      priority: PriorityLevel.NORMAL,
      assignWithinMinutes: 240,
      reachWithinMinutes: 1440,
      completeWithinMinutes: 2880,
      reminderAfterMinutes: 1440,
      escalateAfterMinutes: 2880,
      calendar: SlaCalendarType.BUSINESS_HOURS,
    },
    {
      priority: PriorityLevel.LOW,
      assignWithinMinutes: 480,
      reachWithinMinutes: 2880,
      completeWithinMinutes: 4320,
      reminderAfterMinutes: 2880,
      escalateAfterMinutes: 4320,
      calendar: SlaCalendarType.BUSINESS_HOURS,
    },
  ];

  for (const policy of slaPolicies) {
    await prisma.slaPolicy.upsert({
      where: { priority: policy.priority },
      update: policy,
      create: { id: newId(), ...policy },
    });
  }

  // 6. Configurable dispatch waves (10 / 25 / 50 km; 10 / 15 / 20 min; 5 partners/wave)
  const waves = [
    { waveNo: 1, minRadiusKm: 0, maxRadiusKm: 10, maxPartners: 5, windowMinutes: 10 },
    { waveNo: 2, minRadiusKm: 10, maxRadiusKm: 25, maxPartners: 5, windowMinutes: 15 },
    { waveNo: 3, minRadiusKm: 25, maxRadiusKm: 50, maxPartners: 5, windowMinutes: 20 },
  ];
  for (const wave of waves) {
    await prisma.dispatchPolicy.upsert({
      where: { waveNo: wave.waveNo },
      update: wave,
      create: { id: newId(), ...wave },
    });
  }

  // 7. National & Tamil Nadu pilot-city sample holidays (2027)
  const holidays = [
    { date: new Date('2027-01-14'), stateCode: 'TN', name: 'Pongal' },
    { date: new Date('2027-01-26'), stateCode: 'ALL', name: 'Republic Day' },
    { date: new Date('2027-04-14'), stateCode: 'TN', name: 'Tamil New Year' },
    { date: new Date('2027-08-15'), stateCode: 'ALL', name: 'Independence Day' },
    { date: new Date('2027-10-02'), stateCode: 'ALL', name: 'Gandhi Jayanti' },
  ];
  for (const h of holidays) {
    await prisma.holidayCalendar.upsert({
      where: { date_stateCode: { date: h.date, stateCode: h.stateCode } },
      update: { name: h.name },
      create: { id: newId(), ...h },
    });
  }

  // 8. Notification templates (English baseline; ta/hi added in Phase 5)
  const templates = [
    {
      code: 'OTP_LOGIN',
      channel: 'SMS',
      language: 'en',
      dltTemplateId: 'PENDING_DLT_REGISTRATION',
      subject: null,
      body: 'Your AnexSECURE (AnexTicket) verification code is {{otp}}. Valid for 5 minutes. Do not share it with anyone.',
    },
    {
      code: 'TICKET_RECEIVED_CUSTOMER',
      channel: 'SMS',
      language: 'en',
      dltTemplateId: 'PENDING_DLT_REGISTRATION',
      subject: null,
      body: 'AnexSECURE received your support request {{ticketNo}} ({{productLine}}). Our team is reviewing and will assign a certified engineer shortly.',
    },
    {
      code: 'PARTNER_APPROVED',
      channel: 'EMAIL',
      language: 'en',
      dltTemplateId: null,
      subject: 'Your AnexTicket Authorized Partner account is approved',
      body: 'Congratulations! Your company {{companyName}} is approved as an authorized AnexGATE field partner (Tier {{tier}}).',
    },
    // Phase 3 customer request notifications (white-label: AnexSECURE only, never partner names)
    {
      code: 'TICKET_RECEIVED_CUSTOMER',
      channel: 'EMAIL',
      language: 'en',
      dltTemplateId: null,
      subject: 'AnexSECURE request {{ticketNo}} received',
      body: 'Hello {{customerName}},\n\nAnexSECURE received your support request {{ticketNo}} ({{productLine}}: {{issueName}}). Our team is reviewing it and will assign a certified engineer shortly.\n\nTrack it any time in your AnexSECURE account.',
    },
    {
      code: 'TICKET_STATUS_CUSTOMER',
      channel: 'SMS',
      language: 'en',
      dltTemplateId: 'PENDING_DLT_REGISTRATION',
      subject: null,
      body: 'AnexSECURE request {{ticketNo}}: {{statusLabel}}.',
    },
    {
      code: 'TICKET_STATUS_CUSTOMER',
      channel: 'EMAIL',
      language: 'en',
      dltTemplateId: null,
      subject: 'AnexSECURE request {{ticketNo}}: {{statusLabel}}',
      body: 'Hello {{customerName}},\n\nYour AnexSECURE request {{ticketNo}} was updated: {{statusLabel}}.{{noteLine}}\n\nTrack it any time in your AnexSECURE account.',
    },
    // Phase 4a partner desk alert (internal: partners know AnexSECURE, customers never see partners)
    {
      code: 'TICKET_ALLOCATED_PARTNER',
      channel: 'SMS',
      language: 'en',
      dltTemplateId: 'PENDING_DLT_REGISTRATION',
      subject: null,
      body: 'AnexSECURE allocated service request {{ticketNo}} ({{productLine}}, {{priority}}) in {{city}} {{pincode}} to you. Assign a verified engineer in the Service Desk.',
    },
    {
      code: 'TICKET_ALLOCATED_PARTNER',
      channel: 'EMAIL',
      language: 'en',
      dltTemplateId: null,
      subject: 'New AnexSECURE service request {{ticketNo}} ({{priority}})',
      body: 'AnexSECURE has allocated service request {{ticketNo}} to your company.\n\nProduct: {{productLine}}\nIssue: {{issueName}}\nPriority: {{priority}}\nLocation: {{city}} {{pincode}}\n\nOpen the Authorized Service Desk to assign a verified engineer.',
    },
    // Phase 4b field engineer alert (engineers carry the AnexSECURE identity)
    {
      code: 'TICKET_ASSIGNED_ENGINEER',
      channel: 'SMS',
      language: 'en',
      dltTemplateId: 'PENDING_DLT_REGISTRATION',
      subject: null,
      body: 'AnexSECURE job {{ticketNo}} ({{productLine}}, {{priority}}) in {{city}} {{pincode}} is assigned to you. Open the AnexSECURE engineer app for details.',
    },
    {
      code: 'TICKET_ASSIGNED_ENGINEER',
      channel: 'EMAIL',
      language: 'en',
      dltTemplateId: null,
      subject: 'New AnexSECURE job {{ticketNo}} ({{priority}})',
      body: 'A new AnexSECURE job is assigned to you.\n\nJob: {{ticketNo}}\nProduct: {{productLine}}\nIssue: {{issueName}}\nPriority: {{priority}}\nLocation: {{city}} {{pincode}}\n\nOpen the AnexSECURE engineer app for the site address and customer contact.',
    },
    // Phase 4c customer completion OTP (white-label: AnexSECURE only)
    {
      code: 'TICKET_COMPLETION_OTP_CUSTOMER',
      channel: 'SMS',
      language: 'en',
      dltTemplateId: 'PENDING_DLT_REGISTRATION',
      subject: null,
      body: 'AnexSECURE: service for request {{ticketNo}} is done. To confirm, share OTP {{otp}} with the engineer or enter it in the AnexSECURE portal. Valid 24 hours. Do not share it if the work is not done.',
    },
    {
      code: 'TICKET_COMPLETION_OTP_CUSTOMER',
      channel: 'EMAIL',
      language: 'en',
      dltTemplateId: null,
      subject: 'Confirm your AnexSECURE service {{ticketNo}}',
      body: 'Hi {{customerName}},\n\nOur engineer has finished the work on your request {{ticketNo}} ({{issueName}}).\n\nYour completion code: {{otp}}\n\nShare it with the engineer on site, or enter it in the AnexSECURE portal under the request. The code is valid for 24 hours.\n\nIf the work is not done, do not share the code. Reply to this email or call AnexSECURE support.\n\nTeam AnexSECURE',
    },
  ];
  for (const tpl of templates) {
    await prisma.notificationTemplate.upsert({
      where: {
        code_channel_language_version: {
          code: tpl.code,
          channel: tpl.channel,
          language: tpl.language,
          version: 1,
        },
      },
      update: { body: tpl.body, subject: tpl.subject },
      create: { id: newId(), version: 1, ...tpl },
    });
  }

  // 9. App settings (tier limits, business hours, dispatch weights, platform rules)
  const appSettings = [
    {
      key: 'tier_limits',
      description: 'Default max concurrent open requests and coverage radius by tier (doc 01 §5.2)',
      value: {
        A: { maxOpenTickets: 30, maxRadiusKm: 50 },
        B: { maxOpenTickets: 15, maxRadiusKm: 25 },
        C: { maxOpenTickets: 5, maxRadiusKm: 10, reviewAfterMonths: 3 },
      },
    },
    {
      key: 'business_hours',
      description: 'Default business calendar for Normal & Low priority SLA clocks (IST)',
      value: {
        timezone: 'Asia/Kolkata',
        startHour: 8,
        endHour: 20,
        workingDays: [1, 2, 3, 4, 5, 6],
      },
    },
    {
      key: 'dispatch_weights',
      description: 'Weighted partner ranking formula coefficients (doc 02 §8.2)',
      value: {
        distance: 0.4,
        rating: 0.2,
        acceptance: 0.15,
        capacity: 0.15,
        tier: 0.1,
      },
    },
    {
      key: 'ticket_rules',
      description: 'Admin-first triage, geofence, OTP, reopen, and auto-complete policy knobs (v4.0)',
      value: {
        allocationMode: 'ADMIN_FIRST_ALLOCATION',
        customerWhiteLabelBrand: 'AnexSECURE',
        hidePartnerIdentityFromCustomer: true,
        reachedRadiusMeters: 300,
        completionOtpExpiryMinutes: 30,
        completionOtpMaxAttempts: 5,
        autoCompleteAfterHours: 72,
        closureWindowHours: 72,
        reopenWindowDays: 7,
        reopenPartnerResponseHours: 4,
      },
    },
  ];
  for (const s of appSettings) {
    await prisma.appSetting.upsert({
      where: { key: s.key },
      update: { value: s.value, description: s.description },
      create: s,
    });
  }

  // 9b. Default rate card (paise). Starter prices for local use only: the business team
  // must confirm real prices in Admin > Settings > Rate card before the pilot.
  const rateCard: Array<[string, string, string, string, 'VISIT' | 'HOUR' | 'ITEM', number, number]> = [
    ['CCTV', 'CCTV_VISIT', 'Site visit and diagnosis', 'Engineer visit, fault diagnosis and up to 30 minutes of work', 'VISIT', 49900, 1],
    ['CCTV', 'CCTV_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 39900, 2],
    ['CCTV', 'CCTV_CAMERA_POINT', 'New camera point', 'Mounting, cabling up to 20 m and configuration (camera extra)', 'ITEM', 89900, 3],
    ['IAS', 'IAS_VISIT', 'Site visit and diagnosis', 'Engineer visit, alarm panel and zone health check', 'VISIT', 49900, 1],
    ['IAS', 'IAS_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 39900, 2],
    ['IAS', 'IAS_SENSOR_POINT', 'New sensor point', 'Mounting, wiring and zone programming (sensor extra)', 'ITEM', 69900, 3],
    ['ACS', 'ACS_VISIT', 'Site visit and diagnosis', 'Engineer visit, reader, lock and controller check', 'VISIT', 59900, 1],
    ['ACS', 'ACS_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 49900, 2],
    ['ACS', 'ACS_DOOR_SETUP', 'New door setup', 'Reader, lock and exit switch install with controller wiring (hardware extra)', 'ITEM', 149900, 3],
    ['AFAS', 'AFAS_VISIT', 'Site visit and diagnosis', 'Engineer visit, fire panel and loop health check', 'VISIT', 59900, 1],
    ['AFAS', 'AFAS_LABOUR_HOUR', 'Additional labour', 'Each extra hour after the first 30 minutes', 'HOUR', 49900, 2],
    ['AFAS', 'AFAS_DETECTOR_POINT', 'New detector point', 'Mounting, loop wiring and panel programming (detector extra)', 'ITEM', 79900, 3],
  ];
  for (const [categoryCode, code, name, description, unit, pricePaise, sortOrder] of rateCard) {
    const category = await prisma.serviceCategory.findUnique({ where: { code: categoryCode } });
    if (!category) continue;
    await prisma.rateCardItem.upsert({
      where: { code },
      // Never overwrite prices an admin has already changed
      update: {},
      create: { id: newId(), serviceCategoryId: category.id, code, name, description, unit, pricePaise, sortOrder },
    });
  }

  // 10. Sample Chennai pincodes in PostGIS geo.pincodes (idempotent)
  const pincodes = [
    ['600001', 'Chennai GPO', 'Chennai', 'Tamil Nadu', 'TN', 13.0895, 80.2877],
    ['600004', 'Mylapore', 'Chennai', 'Tamil Nadu', 'TN', 13.0339, 80.2619],
    ['600017', 'T Nagar', 'Chennai', 'Tamil Nadu', 'TN', 13.0418, 80.2341],
    ['600020', 'Adyar', 'Chennai', 'Tamil Nadu', 'TN', 13.0012, 80.2565],
    ['600040', 'Anna Nagar', 'Chennai', 'Tamil Nadu', 'TN', 13.085, 80.2101],
    ['600042', 'Velachery', 'Chennai', 'Tamil Nadu', 'TN', 12.9815, 80.218],
    ['600096', 'Perungudi', 'Chennai', 'Tamil Nadu', 'TN', 12.9654, 80.2461],
    ['600119', 'Sholinganallur', 'Chennai', 'Tamil Nadu', 'TN', 12.901, 80.2279],
    ['641001', 'Coimbatore HO', 'Coimbatore', 'Tamil Nadu', 'TN', 11.0168, 76.9558],
    ['560001', 'Bengaluru GPO', 'Bengaluru Urban', 'Karnataka', 'KA', 12.9716, 77.5946],
    ['400001', 'Mumbai GPO', 'Mumbai', 'Maharashtra', 'MH', 18.9322, 72.8264],
  ] as const;

  for (const [pincode, office, district, state, stateCode, lat, lon] of pincodes) {
    await prisma.$executeRaw`
      INSERT INTO "geo"."pincodes" ("pincode", "office_name", "district", "state", "state_code", "location")
      VALUES (${pincode}, ${office}, ${district}, ${state}, ${stateCode}, ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography)
      ON CONFLICT ("pincode", "office_name") DO NOTHING
    `;
  }

  // 11. Demo accounts & sample partners (non-production ONLY)
  if (process.env.NODE_ENV !== 'production') {
    const passwordHash = await hash(SEED_DEV_PASSWORD, {
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    const encryptedAdminTotp = encryptSecret(SEED_ADMIN_TOTP_SECRET, DATA_ENCRYPTION_KEY);

    // Admin demo accounts start unenrolled so first-time login shows the scannable 2FA QR code
    // (mandatory enrollment happens before issuing any access token).
    await upsertDemoUser({
      email: 'admin@anexticket.local',
      phone: '+919000000001',
      fullName: 'AnexTicket Super Admin',
      userType: UserType.ADMIN,
      roleCode: 'SUPER_ADMIN',
      passwordHash,
      mfaEnabled: false,
      totpSecretEnc: undefined,
    });

    // Verification Officer (admin sub-role — pre-enrolled for non-interactive tests if needed)
    await upsertDemoUser({
      email: 'verify@anexticket.local',
      phone: '+919000000002',
      fullName: 'Priya Nair (Verification)',
      userType: UserType.ADMIN,
      roleCode: 'VERIFICATION_OFFICER',
      passwordHash,
      mfaEnabled: true,
      totpSecretEnc: encryptedAdminTotp,
    });

    // Support Agent (cannot access financial documents)
    await upsertDemoUser({
      email: 'support@anexticket.local',
      phone: '+919000000003',
      fullName: 'Karthik Rao (Support)',
      userType: UserType.ADMIN,
      roleCode: 'SUPPORT_AGENT',
      passwordHash,
      mfaEnabled: true,
      totpSecretEnc: encryptedAdminTotp,
    });

    // Operations Manager (request triage queue, cancel; partner allocation from Phase 4)
    await upsertDemoUser({
      email: 'ops@anexticket.local',
      phone: '+919000000004',
      fullName: 'Meena Iyer (Operations)',
      userType: UserType.ADMIN,
      roleCode: 'OPERATIONS_MANAGER',
      passwordHash,
      mfaEnabled: true,
      totpSecretEnc: encryptedAdminTotp,
    });

    // Two Partner companies (used for testing PostgreSQL RLS isolation!)
    const partnerA = await upsertPartner(
      '33AABCS1429B1Z5',
      'Sentinel Secure Vision Pvt Ltd',
      'Sentinel Vision',
      'A',
      30,
      50,
    );
    const partnerB = await upsertPartner(
      '33AAFCK9012M1Z2',
      'Kavach Eye Technologies LLP',
      'Kavach Eye',
      'B',
      15,
      25,
    );

    const partnerAOwner = await upsertDemoUser({
      email: 'partner@anexticket.local',
      phone: '+919000000010',
      fullName: 'Arjun Menon',
      userType: UserType.PARTNER_USER,
      roleCode: 'PARTNER_OWNER',
      passwordHash,
      mfaEnabled: false,
    });
    await prisma.partnerUser.upsert({
      where: { userId: partnerAOwner.id },
      update: { partnerId: partnerA.id, isOwner: true },
      create: {
        id: newId(),
        partnerId: partnerA.id,
        userId: partnerAOwner.id,
        title: 'Managing Director',
        isOwner: true,
      },
    });

    const partnerBOwner = await upsertDemoUser({
      email: 'partner2@anexticket.local',
      phone: '+919000000011',
      fullName: 'Deepa Sundaram',
      userType: UserType.PARTNER_USER,
      roleCode: 'PARTNER_OWNER',
      passwordHash,
      mfaEnabled: false,
    });
    await prisma.partnerUser.upsert({
      where: { userId: partnerBOwner.id },
      update: { partnerId: partnerB.id, isOwner: true },
      create: {
        id: newId(),
        partnerId: partnerB.id,
        userId: partnerBOwner.id,
        title: 'Designated Partner',
        isOwner: true,
      },
    });

    // Engineer (OTP login)
    await upsertDemoUser({
      email: null,
      phone: '+919000000020',
      fullName: 'Suresh Kumar',
      userType: UserType.ENGINEER,
      roleCode: 'ENGINEER',
      passwordHash: null,
      mfaEnabled: false,
    });

    // Customer (OTP login)
    const demoCustomer = await upsertDemoUser({
      email: 'customer@anexticket.local',
      phone: '+919000000030',
      fullName: 'Meera Krishnan',
      userType: UserType.CUSTOMER,
      roleCode: 'CUSTOMER',
      passwordHash: null,
      mfaEnabled: false,
    });
    // Phase 3 customer screens need a profile; registered customers get one at signup
    await prisma.customerProfile.upsert({
      where: { userId: demoCustomer.id },
      update: {},
      create: {
        id: newId(),
        userId: demoCustomer.id,
        accountType: 'INDIVIDUAL',
        addressLine: '12, Anna Salai, Teynampet',
        city: 'Chennai',
        state: 'Tamil Nadu',
        pincode: '600018',
        acceptedTermsAt: new Date(),
      },
    });

    // Phase 4a allocation demo (idempotent):
    //  - Sentinel Vision (Tier A): T Nagar coverage 25 km, CCTV + IAS, one verified CCTV engineer -> eligible
    //  - Kavach Eye (Tier B): Velachery coverage 10 km, CCTV, no verified engineer -> shown as ineligible
    await prisma.partner.updateMany({
      where: { id: partnerA.id, pincode: null },
      data: { city: 'Chennai', state: 'Tamil Nadu', pincode: '600017' },
    });
    await prisma.partner.updateMany({
      where: { id: partnerB.id, pincode: null },
      data: { city: 'Chennai', state: 'Tamil Nadu', pincode: '600042' },
    });
    const demoCoverage = [
      { partnerId: partnerA.id, pincode: '600017', label: 'T Nagar', radiusKm: 25, latitude: 13.0418, longitude: 80.2341 },
      { partnerId: partnerB.id, pincode: '600042', label: 'Velachery', radiusKm: 10, latitude: 12.9815, longitude: 80.218 },
    ];
    for (const c of demoCoverage) {
      await prisma.partnerCoverage.upsert({
        where: { partnerId_pincode: { partnerId: c.partnerId, pincode: c.pincode } },
        update: {},
        create: { id: newId(), ...c },
      });
    }
    const demoServices = [
      { partnerId: partnerA.id, serviceCategoryCode: 'CCTV', experienceYears: 8 },
      { partnerId: partnerA.id, serviceCategoryCode: 'IAS', experienceYears: 5 },
      { partnerId: partnerB.id, serviceCategoryCode: 'CCTV', experienceYears: 4 },
    ];
    for (const s of demoServices) {
      await prisma.partnerService.upsert({
        where: { partnerId_serviceCategoryCode: { partnerId: s.partnerId, serviceCategoryCode: s.serviceCategoryCode } },
        update: {},
        create: { id: newId(), ...s },
      });
    }
    const demoEngineerUser = await prisma.user.findUnique({ where: { phone: '+919000000020' } });
    if (demoEngineerUser) {
      const engineer = await prisma.engineer.upsert({
        where: { userId: demoEngineerUser.id },
        update: {},
        create: {
          id: newId(),
          partnerId: partnerA.id,
          userId: demoEngineerUser.id,
          anexEngineerId: 'AXE-DEMO0001',
          fullName: demoEngineerUser.fullName,
          phone: '+919000000020',
          verificationStatus: 'VERIFIED',
          verifiedAt: new Date(),
        },
      });
      await prisma.engineerSkill.upsert({
        where: { engineerId_serviceCategoryCode: { engineerId: engineer.id, serviceCategoryCode: 'CCTV' } },
        update: {},
        create: { id: newId(), partnerId: engineer.partnerId, engineerId: engineer.id, serviceCategoryCode: 'CCTV' },
      });
    }

    // Genesis audit record (if table empty)
    const auditCount = await prisma.auditLog.count();
    if (auditCount === 0) {
      const createdAt = new Date();
      const prevHash = '0'.repeat(64);
      const rowHash = computeAuditRowHash(prevHash, {
        actorUserId: null,
        action: 'SYSTEM_SEED_INITIALIZED',
        entity: 'system',
        entityId: 'phase-1-foundation',
        reason: 'Initial AnexTicket Phase 1 master data and RBAC seeded',
        createdAtIso: createdAt.toISOString(),
      });
      await prisma.auditLog.create({
        data: {
          actorUserId: null,
          action: 'SYSTEM_SEED_INITIALIZED',
          entity: 'system',
          entityId: 'phase-1-foundation',
          after: { version: '0.1.0', rolesSeeded: Object.keys(ROLE_META).length },
          reason: 'Initial AnexTicket Phase 1 master data and RBAC seeded',
          prevHash,
          rowHash,
          createdAt,
        },
      });
    }
  }

  console.log('Seed complete.');
  if (process.env.NODE_ENV !== 'production') {
    console.log('Local demo credentials (non-prod only):');
    console.log(`  Admin:   admin@anexticket.local   (First login displays scannable 2FA QR code!)`);
    console.log(`  Verify:  verify@anexticket.local  (TOTP secret: ${SEED_ADMIN_TOTP_SECRET})`);
    console.log(`  Support: support@anexticket.local (TOTP secret: ${SEED_ADMIN_TOTP_SECRET})`);
    console.log(`  Ops:     ops@anexticket.local     (TOTP secret: ${SEED_ADMIN_TOTP_SECRET})`);
    console.log('  Partner: partner@anexticket.local');
    console.log('  Customer OTP phone: +919000000030');
    console.log('  Engineer OTP phone: +919000000020');
  }

  async function upsertPartner(
    gstin: string,
    legalName: string,
    tradeName: string,
    tier: string,
    maxOpenTickets: number,
    maxRadiusKm: number,
  ) {
    const existing = await prisma.partner.findUnique({ where: { gstin } });
    if (existing) return existing;
    return prisma.partner.create({
      data: {
        id: newId(),
        gstin,
        legalName,
        tradeName,
        entityType: 'PRIVATE_LIMITED',
        approvalStatus: PartnerApprovalStatus.APPROVED,
        status: PartnerStatus.ACTIVE,
        tier,
        maxOpenTickets,
        maxRadiusKm,
        documentsValid: true,
      },
    });
  }

  async function upsertDemoUser(params: {
    email: string | null;
    phone: string | null;
    fullName: string;
    userType: UserType;
    roleCode: RoleCode;
    passwordHash: string | null;
    mfaEnabled: boolean;
    totpSecretEnc?: string;
  }) {
    const existing = params.email
      ? await prisma.user.findUnique({ where: { email: params.email } })
      : params.phone
        ? await prisma.user.findUnique({ where: { phone: params.phone } })
        : null;

    const user =
      existing ??
      (await prisma.user.create({
        data: {
          id: newId(),
          email: params.email,
          phone: params.phone,
          fullName: params.fullName,
          userType: params.userType,
          passwordHash: params.passwordHash,
          status: UserStatus.ACTIVE,
          mfaEnabled: params.mfaEnabled,
          totpSecretEnc: params.totpSecretEnc ?? null,
        },
      }));

    const roleId = roleMap.get(params.roleCode);
    if (roleId) {
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId } },
        update: {},
        create: { userId: user.id, roleId },
      });
    }
    return user;
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
