import { Permission, Role } from '@rap/shared';
import { resolvePermissions } from '@rap/auth';
import { User } from '../domain/user.entity';

/**
 * Authenticated-user view — matches the frontend's authUserSchema
 * (lib/auth/types.ts) exactly, including resolved effective permissions so the
 * backend stays the single source of truth for RBAC.
 */
export interface AuthUserView {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  roles: Role[];
  permissions: Permission[];
  organizationId: string | null;
  jobTitle: string | null;
  mfaEnabled: boolean;
}

/** Fuller admin-facing view (no secrets). */
export interface AdminUserView extends AuthUserView {
  status: string;
  phone: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toAuthUserView(user: User): AuthUserView {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    avatarUrl: user.avatarUrl,
    roles: user.roles,
    permissions: resolvePermissions(user.roles, user.permissions),
    organizationId: user.organizationId,
    jobTitle: user.jobTitle,
    mfaEnabled: user.mfaEnabled,
  };
}

export function toAdminUserView(user: User): AdminUserView {
  return {
    ...toAuthUserView(user),
    status: user.status,
    phone: user.phone,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
