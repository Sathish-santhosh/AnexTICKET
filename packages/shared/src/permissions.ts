import { RoleCode } from './enums';

export const PERMISSIONS = [
  // Platform & settings
  'settings:read',
  'settings:write',
  'audit:read',
  'admin_users:manage',
  // Dashboards & reports
  'dashboard:admin_read',
  'dashboard:partner_read',
  'reports:read',
  'reports:export',
  // Partners & verification
  'partner:read_all',
  'partner:read_own',
  'partner:apply',
  'partner:approve',
  'partner:suspend',
  'partner:manage_own',
  'financial:view',
  'financial:review',
  'tier:assign',
  // Engineers
  'engineer:read_own_partner',
  'engineer:manage_own_partner',
  'engineer:verify',
  // Customers & sites
  'customer:read_all',
  'customer:read_own',
  'customer:manage_own',
  // Tickets & dispatch
  'ticket:create',
  'ticket:read_all',
  'ticket:read_own',
  'ticket:read_assigned',
  'ticket:accept_offer',
  'ticket:allocate_partner',
  'ticket:assign_engineer',
  'ticket:reassign',
  'ticket:cancel',
  'ticket:complete_override',
  'ticket:execute_field',
  // Complaints
  'complaint:create',
  'complaint:read_all',
  'complaint:resolve',
  // Geo & master
  'geo:read',
] as const;

export type PermissionCode = (typeof PERMISSIONS)[number];

/**
 * Baseline RBAC matrix per doc 01 §2.1, §2.2, §7.
 * Sensitive partner financials are strictly restricted to SUPER_ADMIN,
 * VERIFICATION_OFFICER, and PARTNER_OWNER (own org only via CASL + RLS).
 */
export const ROLE_PERMISSION_MATRIX: Record<RoleCode, readonly PermissionCode[]> = {
  SUPER_ADMIN: PERMISSIONS,
  OPERATIONS_MANAGER: [
    'settings:read',
    'dashboard:admin_read',
    'reports:read',
    'reports:export',
    'partner:read_all',
    'partner:suspend',
    'engineer:verify',
    'customer:read_all',
    'ticket:read_all',
    'ticket:allocate_partner',
    'ticket:reassign',
    'ticket:cancel',
    'ticket:complete_override',
    'complaint:read_all',
    'complaint:resolve',
    // Phase 5: ops run the control centre, dashboards and exports
    'dashboard:admin_read',
    'reports:read',
    'reports:export',
    'geo:read',
  ],
  VERIFICATION_OFFICER: [
    'settings:read',
    'dashboard:admin_read',
    'reports:read',
    'partner:read_all',
    'partner:approve',
    'financial:view',
    'financial:review',
    'tier:assign',
    'engineer:verify',
    'geo:read',
  ],
  SUPPORT_AGENT: [
    'settings:read',
    'dashboard:admin_read',
    'partner:read_all',
    'customer:read_all',
    'ticket:create',
    'ticket:read_all',
    'complaint:create',
    'complaint:read_all',
    // Phase 4f: support owns complaints (design pack 02 §693)
    'complaint:resolve',
    'geo:read',
  ],
  MANAGEMENT_VIEWER: [
    'settings:read',
    'dashboard:admin_read',
    'reports:read',
    'partner:read_all',
    'ticket:read_all',
    'complaint:read_all',
    'reports:export',
    'geo:read',
  ],
  PARTNER_OWNER: [
    'settings:read',
    'dashboard:partner_read',
    'partner:read_own',
    'partner:apply',
    'partner:manage_own',
    'financial:view',
    'engineer:read_own_partner',
    'engineer:manage_own_partner',
    'ticket:read_own',
    'ticket:accept_offer',
    'ticket:assign_engineer',
    'geo:read',
  ],
  PARTNER_MANAGER: [
    'settings:read',
    'dashboard:partner_read',
    'partner:read_own',
    'engineer:read_own_partner',
    'ticket:read_own',
    'ticket:accept_offer',
    'ticket:assign_engineer',
    'geo:read',
  ],
  ENGINEER: ['settings:read', 'ticket:read_assigned', 'ticket:execute_field', 'geo:read'],
  CUSTOMER: [
    'settings:read',
    'customer:read_own',
    'customer:manage_own',
    'ticket:create',
    'ticket:read_own',
    'complaint:create',
    'geo:read',
  ],
};
