import { ALL_PERMISSIONS, Permission, Role } from '@rap/shared';
import { homeRouteForRole, resolvePermissions, ROLE_PERMISSIONS } from './role-permissions';

describe('RBAC role → permission resolution', () => {
  it('grants a recruiter the expected core permissions', () => {
    const perms = resolvePermissions([Role.RECRUITER]);
    expect(perms).toContain(Permission.REQUIREMENT_CREATE);
    expect(perms).toContain(Permission.SUBMISSION_CREATE);
    expect(perms).toContain(Permission.PIPELINE_MOVE);
  });

  it('does NOT grant a recruiter RM/admin-only permissions', () => {
    const perms = resolvePermissions([Role.RECRUITER]);
    expect(perms).not.toContain(Permission.SUBMISSION_APPROVE);
    expect(perms).not.toContain(Permission.USER_MANAGE);
    expect(perms).not.toContain(Permission.COMPLIANCE_OVERRIDE);
  });

  it('grants the Resource Manager submission review + approve + override', () => {
    const perms = resolvePermissions([Role.RESOURCE_MANAGER]);
    expect(perms).toContain(Permission.SUBMISSION_REVIEW);
    expect(perms).toContain(Permission.SUBMISSION_APPROVE);
    expect(perms).toContain(Permission.COMPLIANCE_OVERRIDE);
  });

  it('grants the Account Manager the client-submit permission but not RM approval', () => {
    const perms = resolvePermissions([Role.ACCOUNT_MANAGER]);
    expect(perms).toContain(Permission.SUBMISSION_CLIENT_SUBMIT);
    expect(perms).not.toContain(Permission.SUBMISSION_APPROVE);
  });

  it('gives SUPER_ADMIN every permission', () => {
    const perms = resolvePermissions([Role.SUPER_ADMIN]);
    expect(perms.length).toBe(ALL_PERMISSIONS.length);
  });

  it('merges permissions across multiple roles', () => {
    const perms = resolvePermissions([Role.RECRUITER, Role.SUPPORT]);
    expect(perms).toContain(Permission.TICKET_MANAGE);
    expect(perms).toContain(Permission.REQUIREMENT_CREATE);
  });

  it('lets explicit per-user grants override the role map', () => {
    const perms = resolvePermissions([Role.CANDIDATE], [Permission.AUDIT_LOG_READ]);
    expect(perms).toEqual([Permission.AUDIT_LOG_READ]);
  });

  it('defines a permission set for every role', () => {
    for (const role of Object.values(Role)) {
      expect(ROLE_PERMISSIONS[role]).toBeDefined();
    }
  });

  it('limits submission history to admins and owners', () => {
    const holders = Object.values(Role).filter((role) =>
      resolvePermissions([role]).includes(Permission.SUBMISSION_HISTORY_READ),
    );
    expect(holders.sort()).toEqual([Role.ADMIN, Role.SUPER_ADMIN].sort());
  });

  it('routes roles to their landing pages (matches the frontend)', () => {
    expect(homeRouteForRole(Role.RECRUITER)).toBe('/recruiter/dashboard');
    expect(homeRouteForRole(Role.ADMIN)).toBe('/admin/dashboard');
  });
});
