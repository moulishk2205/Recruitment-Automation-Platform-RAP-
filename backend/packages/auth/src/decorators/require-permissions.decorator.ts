import { SetMetadata } from '@nestjs/common';
import { Permission } from '@rap/shared';
import { PERMISSIONS_KEY } from '../constants';

/**
 * Require one or more permissions to access a route. The PermissionsGuard grants
 * access when the user holds ALL listed permissions. Prefer permissions over
 * role checks (RAP §5A).
 */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
