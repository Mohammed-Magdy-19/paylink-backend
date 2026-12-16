export interface BillerFieldDefinition {
  readonly key: string;
  readonly label: string;
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly required: boolean;
}

export interface BillerServiceDefinition {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly serviceType: string;
  readonly minAmount: string;
  readonly maxAmount: string;
  readonly enabled: boolean;
  readonly fields: readonly BillerFieldDefinition[];
}

export interface Biller {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly protocol: string;
  readonly enabled: boolean;
  readonly supportsLiveInquiry: boolean;
  readonly services: readonly BillerServiceDefinition[];
}
