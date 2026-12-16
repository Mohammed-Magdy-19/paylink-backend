import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';

export type Role = 'customer' | 'agent' | 'admin' | 'support';

export interface GatewayIdentity {
  readonly accountId: string;
  readonly role: string;
}

export interface AuthenticatedIdentity {
  readonly accountId: string;
  readonly role: Role;
}

export function extractGatewayIdentity(claims: unknown): AuthenticatedIdentity {
  if (typeof claims !== 'object' || claims === null) {
    throw new UnauthorizedException('Gateway identity is required');
  }

  const identity = claims as Record<string, unknown>;
  const accountId = nonEmptyString(identity.accountId) ?? nonEmptyString(identity.sub);
  const rawRole = nonEmptyString(identity.role);

  if (!accountId || !rawRole) {
    throw new UnauthorizedException('Gateway identity is incomplete');
  }

  const role = normalizeRole(rawRole);
  if (!role) {
    throw new ForbiddenException('Gateway role is not recognized');
  }

  return { accountId, role };
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedIdentity => {
    const request = context.switchToHttp().getRequest<{ user?: unknown }>();
    return extractGatewayIdentity(request.user);
  },
);

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function normalizeRole(value: string): Role | undefined {
  switch (value.toLowerCase()) {
    case 'customer':
      return 'customer';
    case 'agent':
      return 'agent';
    case 'admin':
      return 'admin';
    case 'support':
      return 'support';
    default:
      return undefined;
  }
}
