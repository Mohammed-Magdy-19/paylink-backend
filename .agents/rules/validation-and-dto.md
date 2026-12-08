# Validation and DTO Rules (class-validator + class-transformer)

Applies to every DTO, controller, validator and request or response shape. Details and the tested snippets are in `docs/phase-2-plan.md` section 8.

## Two layers
1. **DTO (edge):** shape, type, format, length, unknown fields. Failure is a 422 before any payment exists.
2. **Domain (services, from configuration):** min and max amount, daily limit, velocity, blocked account, biller-specific input fields, idempotency conflict. Failure is a domain outcome (a Rejected payment with a clear reason, or 409).

Never put a business limit in a decorator. A decorator like `@IsAmountInRange({ min: 5, max: 10000 })` is forbidden: limits come from configuration (rule 5) and an over-limit payment must become Rejected (US-18).

## Money
- Amounts are strings such as "350.50". Use `MoneyString()` from `app/src/shared/validation/`. Never `number`, `@IsInt` or `parseFloat` for money.
- Convert to `Money` in the application layer by parsing the string. Do not put a money object inside a DTO.

## Global pipe (one place, `validation.config.ts`)
- `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`, `errorHttpStatusCode: 422`.
- Implicit conversion stays OFF. (`"false"` becomes `true` and passes `@IsBoolean`; money becomes a float.) Use explicit `@Type` and `@Transform` per field.
- Errors use the envelope `{ statusCode: 422, message: "Validation failed", errors: { "field.path": ["message"] } }` built by the recursive `flattenErrors`. Do not use a flat `reduce` (it loses nested errors).

## Composition
- Use `PartialType`, `PickType`, `OmitType`, `IntersectionType` from `@nestjs/swagger`, or class inheritance. Never `Object.assign(Dto.prototype, Other.prototype)`; it does not copy validators.
- Updates are `PartialType(CreateDto)`. Do not use validation groups to fake unions.

## Pitfalls to avoid
- `@ValidateNested()` needs `@IsDefined()` next to it (and `{ each: true }` for arrays), or a missing object passes.
- `@Type(() => Date)` needs `@IsDate()` or `@IsISO8601()`.
- `@Transform` handlers check `typeof value === 'string'` before calling string methods.
- No `@Expose()` on input DTOs. Use it on response DTOs only.
- IDs: `crypto.randomUUID()` (passes `@IsUUID('4')`). Do not add the `uuid` package.

## Catalog-driven fields
Biller input fields (meter number, phone number) are data in the catalog: `{ key, label, pattern, minLength, maxLength, required }`. Validate the `fields` object at runtime with `CatalogFieldValidator`: reject unknown keys, missing required keys and pattern mismatches.

## OpenAPI
Enable the `@nestjs/swagger` CLI plugin so schemas come from the DTO decorators. Document 422 on every endpoint that takes a body.

## Tests (a DTO is not done without one)
Table-driven: valid cases, one invalid case per rule, extra field rejected, whitespace trimmed, money cases (`"350.50"` ok; `"350.555"`, `"-5"`, `"1e3"` and a number rejected).