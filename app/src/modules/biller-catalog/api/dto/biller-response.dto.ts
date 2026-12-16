import {
  Biller,
  BillerFieldDefinition,
  BillerServiceDefinition,
} from '../../domain/biller-catalog.entity';

export interface BillerFieldResponseDto {
  readonly key: string;
  readonly label: string;
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly required: boolean;
}

export interface BillerServiceResponseDto {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly serviceType: string;
  readonly minAmount: string;
  readonly maxAmount: string;
  readonly enabled: boolean;
  readonly fields: readonly BillerFieldResponseDto[];
}

export interface BillerResponseDto {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly protocol: string;
  readonly enabled: boolean;
  readonly supportsLiveInquiry: boolean;
  readonly services: readonly BillerServiceResponseDto[];
}

export function toBillerFieldResponseDto(
  field: BillerFieldDefinition,
): BillerFieldResponseDto {
  return {
    key: field.key,
    label: field.label,
    ...(field.pattern !== undefined ? { pattern: field.pattern } : {}),
    ...(field.minLength !== undefined ? { minLength: field.minLength } : {}),
    ...(field.maxLength !== undefined ? { maxLength: field.maxLength } : {}),
    required: field.required,
  };
}

export function toBillerServiceResponseDto(
  service: BillerServiceDefinition,
): BillerServiceResponseDto {
  return {
    id: service.id,
    code: service.code,
    name: service.name,
    serviceType: service.serviceType,
    minAmount: service.minAmount,
    maxAmount: service.maxAmount,
    enabled: service.enabled,
    fields: service.fields.map(toBillerFieldResponseDto),
  };
}

export function toBillerResponseDto(biller: Biller): BillerResponseDto {
  return {
    id: biller.id,
    code: biller.code,
    name: biller.name,
    protocol: biller.protocol,
    enabled: biller.enabled,
    supportsLiveInquiry: biller.supportsLiveInquiry,
    services: biller.services.map(toBillerServiceResponseDto),
  };
}
