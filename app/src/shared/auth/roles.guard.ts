import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { extractGatewayIdentity } from './gateway-identity';
import { REQUIRED_ROLES } from './roles.decorator';
import type { Role } from './gateway-identity';

interface AuthenticatedRequest {
  user?: unknown;
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<readonly Role[]>(
      REQUIRED_ROLES,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const identity = extractGatewayIdentity(request.user);
    request.user = identity;

    if (!requiredRoles.includes(identity.role)) {
      throw new ForbiddenException('Role is not permitted for this endpoint');
    }
    return true;
  }
}
