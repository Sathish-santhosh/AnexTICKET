import { AbilityBuilder, createMongoAbility, MongoAbility, ForcedSubject } from '@casl/ability';
import { Injectable } from '@nestjs/common';
import { AuthenticatedPrincipal } from '../../common/types/auth-principal';

export interface PartnerSubject {
  id: string;
}

export interface PartnerFinancialSubject {
  partnerId: string;
}

export type AppAction =
  | 'manage'
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'viewFinancials';

export type AppSubject =
  | 'Partner'
  | 'PartnerFinancial'
  | 'Engineer'
  | 'Ticket'
  | 'AuditLog'
  | 'AppSetting'
  | 'all'
  | (PartnerSubject & ForcedSubject<'Partner'>)
  | (PartnerFinancialSubject & ForcedSubject<'PartnerFinancial'>);

export type AppAbility = MongoAbility<[AppAction, AppSubject]>;

/**
 * Record-level ownership authorization using CASL (defence-in-depth behind RBAC
 * and in front of PostgreSQL Row-Level Security).
 */
@Injectable()
export class CaslAbilityFactory {
  createForUser(principal: AuthenticatedPrincipal): AppAbility {
    const { can, cannot, build } = new AbilityBuilder<AppAbility>(createMongoAbility);
    const perms = new Set(principal.permissions);

    if (principal.roles.includes('SUPER_ADMIN')) {
      can('manage', 'all');
      return build();
    }

    if (perms.has('settings:read')) {
      can('read', 'AppSetting');
    }
    if (perms.has('settings:write')) {
      can('update', 'AppSetting');
    }
    if (perms.has('audit:read')) {
      can('read', 'AuditLog');
    }
    if (perms.has('partner:read_all')) {
      can('read', 'Partner');
    } else if (perms.has('partner:read_own') && principal.partnerId) {
      can('read', 'Partner', { id: principal.partnerId });
    }

    // Sensitive financial visibility (Verification Officer + Super Admin + own Partner Owner)
    if (perms.has('financial:view')) {
      if (principal.userType === 'ADMIN') {
        can('viewFinancials', 'PartnerFinancial');
      } else if (principal.partnerId) {
        can('viewFinancials', 'PartnerFinancial', { partnerId: principal.partnerId });
      }
    } else {
      cannot('viewFinancials', 'PartnerFinancial');
    }

    if (perms.has('partner:approve')) {
      can('approve', 'Partner');
    }

    return build();
  }
}
