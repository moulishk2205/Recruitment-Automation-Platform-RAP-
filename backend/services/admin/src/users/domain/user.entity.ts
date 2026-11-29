import { Permission, Role } from '@rap/shared';

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  DISABLED = 'DISABLED',
  LOCKED = 'LOCKED',
  PENDING = 'PENDING',
}

/**
 * User domain entity (RAP §9 core concept). Independent of any ORM.
 * `passwordHash` and `mfaSecret` are sensitive and never leave the domain
 * boundary in a response DTO.
 */
export interface User {
  id: string;
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  roles: Role[];
  /** Optional per-user permission grants that override the role map. */
  permissions?: Permission[];
  status: UserStatus;
  organizationId: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  phone: string | null;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields safe to expose (everything except secrets). */
export type SafeUser = Omit<User, 'passwordHash'>;

export function toSafeUser(user: User): SafeUser {
  // Intentionally omit passwordHash.
  const { passwordHash: _omit, ...safe } = user;
  void _omit;
  return safe;
}
