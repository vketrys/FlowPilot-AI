import { CustomDecorator, SetMetadata } from '@nestjs/common';
import { Role } from '@flowpilot/contracts';

export const REQUIRED_ROLES_KEY = 'flowpilot:required_roles';

export const RequireRoles = (...roles: Role[]): CustomDecorator<string> =>
  SetMetadata(REQUIRED_ROLES_KEY, roles);
