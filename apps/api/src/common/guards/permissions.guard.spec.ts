import { subject } from '@casl/ability';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLE_PERMISSION_MATRIX } from '@anexticket/shared';
import { PermissionsGuard } from './permissions.guard';
import { CaslAbilityFactory } from '../../modules/auth/casl-ability.factory';

function makeContext(user: unknown, metadata: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
    ...metadata,
  } as unknown as ExecutionContext;
}

describe('RBAC PermissionsGuard (deny-by-default) & CASL', () => {
  it('denies authenticated requests on routes missing explicit RBAC policy', () => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const guard = new PermissionsGuard(reflector);
    const ctx = makeContext({ userId: 'u1', permissions: ['settings:read'] }, {});
    expect(() => guard.canActivate(ctx)).toThrow('Access denied by default policy');
  });

  it('allows public routes without user', () => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => key === 'isPublic');
    const guard = new PermissionsGuard(reflector);
    expect(guard.canActivate(makeContext(undefined, {}))).toBe(true);
  });

  it('blocks Support Agent from viewing financial documents via RBAC & CASL', () => {
    const factory = new CaslAbilityFactory();
    const supportAbility = factory.createForUser({
      userId: 's1',
      userType: 'ADMIN',
      partnerId: null,
      roles: ['SUPPORT_AGENT'],
      permissions: [...ROLE_PERMISSION_MATRIX.SUPPORT_AGENT],
      sessionEpoch: 1,
    });
    const verificationAbility = factory.createForUser({
      userId: 'v1',
      userType: 'ADMIN',
      partnerId: null,
      roles: ['VERIFICATION_OFFICER'],
      permissions: [...ROLE_PERMISSION_MATRIX.VERIFICATION_OFFICER],
      sessionEpoch: 1,
    });
    expect(supportAbility.can('viewFinancials', 'PartnerFinancial')).toBe(false);
    expect(verificationAbility.can('viewFinancials', 'PartnerFinancial')).toBe(true);
  });

  it('restricts Partner Owner financial access strictly to own partnerId', () => {
    const factory = new CaslAbilityFactory();
    const owner = factory.createForUser({
      userId: 'p1',
      userType: 'PARTNER_USER',
      partnerId: 'partner-a',
      roles: ['PARTNER_OWNER'],
      permissions: [...ROLE_PERMISSION_MATRIX.PARTNER_OWNER],
      sessionEpoch: 1,
    });
    expect(owner.can('read', subject('Partner', { id: 'partner-a' }))).toBe(true);
    expect(owner.can('read', subject('Partner', { id: 'partner-b' }))).toBe(false);
    expect(owner.can('viewFinancials', subject('PartnerFinancial', { partnerId: 'partner-a' }))).toBe(true);
    expect(owner.can('viewFinancials', subject('PartnerFinancial', { partnerId: 'partner-b' }))).toBe(false);
    expect(ROLE_PERMISSION_MATRIX.PARTNER_MANAGER).not.toContain('financial:view');
  });
});
