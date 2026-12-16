# Gateway Offloading (in-app)

**Task:** A3
**Requirements:** US-01, US-02, US-21
**Implementation:** `app/src/shared/auth/`, `app/src/modules/accounts-wallet/api/`, `app/src/modules/biller-catalog/api/`

## Problem

The monolith needs consistent role checks on wallet and administrative endpoints without a separate API gateway service. Repeating local guards produced different failure behavior: the original catalog guard treated an absent identity as 403 and checked only a role string. The application must distinguish missing authentication (401) from an authenticated but unauthorized role (403), and must not treat client-controlled headers as verified identity.

The trusted ingress authenticates the request and places its claims in `request.user`. This task does not implement login, signature verification, or a gateway deployment. Raw `x-account-id` and `x-account-role` headers are not consumed as authentication.

## Before

The local catalog guard at commit `ab42f08` only checked a role:

```ts
if (request.user?.role !== 'ADMIN') {
  throw new ForbiddenException('Admin role is required');
}
```

Its tests supplied only a role claim. The shared A3 guard and account endpoints were already passing at that commit, but catalog still had its separate guard.

## Refactoring prompt

```text
Act as a senior NestJS engineer. Refactor PayLink's in-app Gateway Offloading authorization to reuse one shared @Roles decorator and RolesGuard across Accounts & Wallet and Biller Catalog.

Context: Node/Nest/TypeScript versions and module boundaries are fixed. Authentication is simulated; a trusted ingress verifies identity and populates request.user. The existing catalog tests prove that raw x-account-id and x-account-role headers alone must not authenticate a caller. Account and wallet admin mutations allow admin/support; biller-catalog mutations allow admin. Missing or incomplete identity must return 401; an authenticated disallowed role must return 403. Accept the schema's uppercase roles and canonical lowercase role names.

Constraints: do not add an external auth dependency, do not trust raw headers, keep domain code framework-free, preserve public catalog routes, and use only public shared/module entries.

Output: make the smallest code/test refactor, list changed files, and report exact Jest, lint, build, and dependency-boundary results. Include a short critique of security assumptions and anything intentionally left for D4.
```

## Answer

Added shared `extractGatewayIdentity`, `CurrentUser`, `@Roles(...)`, and `RolesGuard`. The guard normalizes recognized role claims, returns 401 for missing/incomplete identity, and returns 403 for unrecognized or disallowed roles. It never parses identity from client headers. Account management, customer wallet access, agent cash top-ups, and Biller Catalog now use the same guard. Customer wallet reads and card top-ups are bound to the authenticated customer account; agent cash top-ups use the authenticated agent identity rather than `x-agent-account-id`.

The refactor changed Biller Catalog from its local `AdminRoleGuard` to the shared guard and retained its public list/field endpoints. A3 checks passed: Jest, ESLint, TypeScript build, and dependency-cruiser.

## Critique

- The role guard relies on an upstream trusted ingress to populate `request.user`; it is not an identity provider and does not verify signatures itself. Until a verified ingress is configured, protected routes correctly fail closed with 401.
- Header spoofing is explicitly tested. Do not configure a proxy to pass through client-provided identity headers without replacing them with verified claims.
- Correlation IDs and request logging are separate D4 work and are not claimed as complete here.
- No extra auth library, gateway container, or domain-layer framework dependency was introduced.

## After

`@UseGuards(RolesGuard)` is shared; endpoints declare allowed roles with `@Roles('admin', 'support')` or the narrower required role. `CurrentUser` supplies the normalized account identity to the controller for audit attribution and account scoping.

The shared guard and its authorization matrix were introduced in `ab42f08`; Biller Catalog reuse and cleanup are in `fb72483`. The final role matrix, 401/403 behavior, and spoofed-header rejection are covered by `roles.guard.spec.ts`, `accounts.api.spec.ts`, `wallet.api.spec.ts`, and `biller-catalog.controller.spec.ts`.
