import { SetMetadata } from '@nestjs/common';
import { Role } from '@rap/shared';
import { ROLES_KEY } from '../constants';

/**
 * Require one of the listed roles. Coarser than @RequirePermissions; use for
 * flow-level gates (e.g. only RESOURCE_MANAGER may reach the RM review action)
 * where a role is the natural unit.
 */
export const RequireRoles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
