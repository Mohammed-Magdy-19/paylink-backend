export { Money } from './money/money';
export { DomainError } from './errors/domain-error';
export { ErrorCode } from './errors/error-code';
export { customerMessageFor } from './errors/customer-messages';
export {
  ConfigService,
  CONFIG_KEYS,
  CONFIG_STORE,
  InMemoryConfigStore,
  PostgresConfigStore,
} from './config';
export type {
  ConfigKey,
  ConfigKeyDefinition,
  ConfigKeyOfType,
  ConfigValueType,
  ConfigEntry,
  ConfigStore,
} from './config';
export { flattenErrors } from './validation/flatten-errors';
export { createValidationPipe } from './validation/validation.config';
export {
  IsEgyptianPhone,
  MoneyString,
  Trim,
} from './validation/decorators';
export {
  expectInvalid,
  expectValid,
} from './validation/dto-test.helper';
export { CurrentUser, extractGatewayIdentity } from './auth/gateway-identity';
export type {
  AuthenticatedIdentity,
  GatewayIdentity,
  Role,
} from './auth/gateway-identity';
export { Roles } from './auth/roles.decorator';
export { RolesGuard } from './auth/roles.guard';
export {
  createGatewayIdentityMiddleware,
  signGatewayToken,
  verifyGatewayToken,
} from './auth/gateway-identity.middleware';
export {
  CORRELATION_ID_HEADER,
  createCorrelationIdMiddleware,
  createLoggingModule,
  type LoggingModuleOptions,
} from './logging/logging.module';
export {
  createOpenApiDocument,
  mountOpenApiEndpoints,
} from './openapi/openapi.setup';
