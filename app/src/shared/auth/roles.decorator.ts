import { SetMetadata } from '@nestjs/common';
import type { Role } from './gateway-identity';

export const REQUIRED_ROLES = 'paylink:required-roles';

export function Roles(...roles: Role[]) {
  return SetMetadata(REQUIRED_ROLES, roles);
}
