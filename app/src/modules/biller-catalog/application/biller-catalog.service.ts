import { Inject, Injectable } from '@nestjs/common';
import { Money } from '../../../shared';
import {
  Biller,
  BillerServiceDefinition,
} from '../domain/biller-catalog.entity';
import {
  BillerDisabledError,
  BillerNotFoundError,
  DuplicateBillerCodeError,
  InvalidServiceAmountRangeError,
} from '../domain/biller-catalog.errors';
import { CatalogFieldValidator } from '../domain/catalog-field-validator';
import {
  BILLER_CATALOG_REPOSITORY,
  BillerCatalogRepository,
} from './ports/biller-catalog.repository.port';

export interface CreateBillerFieldCommand {
  readonly key: string;
  readonly label: string;
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly required: boolean;
}

export interface CreateBillerServiceCommand {
  readonly code: string;
  readonly name: string;
  readonly serviceType: string;
  readonly minAmount: string;
  readonly maxAmount: string;
  readonly enabled?: boolean;
  readonly fields: readonly CreateBillerFieldCommand[];
}

export interface CreateBillerCommand {
  readonly code: string;
  readonly name: string;
  readonly protocol: string;
  readonly supportsLiveInquiry: boolean;
  readonly enabled?: boolean;
  readonly services: readonly CreateBillerServiceCommand[];
}

export type UpdateBillerCommand = Partial<CreateBillerCommand>;

@Injectable()
export class BillerCatalogService {
  constructor(
    @Inject(BILLER_CATALOG_REPOSITORY)
    private readonly repository: BillerCatalogRepository,
    private readonly fieldValidator: CatalogFieldValidator,
  ) {}

  async listBillers(serviceType?: string): Promise<readonly Biller[]> {
    return this.repository.findAllEnabled(serviceType);
  }

  async getRequiredFields(
    billerId: string,
  ): Promise<readonly BillerServiceDefinition[]> {
    const biller = await this.getEnabledBillerOrThrow(billerId);
    return biller.services.filter((service) => service.enabled);
  }

  async createBiller(command: CreateBillerCommand): Promise<Biller> {
    const existing = await this.repository.findByCode(command.code);
    if (existing) {
      throw new DuplicateBillerCodeError(command.code);
    }

    const services = this.buildServices(command.services);
    const biller: Biller = {
      id: globalThis.crypto.randomUUID(),
      code: command.code,
      name: command.name,
      protocol: command.protocol,
      enabled: command.enabled ?? true,
      supportsLiveInquiry: command.supportsLiveInquiry,
      services,
    };

    return this.repository.save(biller);
  }

  async updateBiller(
    billerId: string,
    command: UpdateBillerCommand,
  ): Promise<Biller> {
    const existing = await this.repository.findById(billerId);
    if (!existing) {
      throw new BillerNotFoundError(billerId);
    }

    if (command.code !== undefined && command.code !== existing.code) {
      const codeOwner = await this.repository.findByCode(command.code);
      if (codeOwner && codeOwner.id !== existing.id) {
        throw new DuplicateBillerCodeError(command.code);
      }
    }

    const services =
      command.services !== undefined
        ? this.buildServices(command.services)
        : existing.services;

    const updated: Biller = {
      id: existing.id,
      code: command.code ?? existing.code,
      name: command.name ?? existing.name,
      protocol: command.protocol ?? existing.protocol,
      enabled: command.enabled ?? existing.enabled,
      supportsLiveInquiry:
        command.supportsLiveInquiry ?? existing.supportsLiveInquiry,
      services,
    };

    return this.repository.save(updated);
  }

  async disableBiller(billerId: string): Promise<Biller> {
    const existing = await this.repository.findById(billerId);
    if (!existing) {
      throw new BillerNotFoundError(billerId);
    }

    const disabled: Biller = {
      ...existing,
      enabled: false,
    };

    return this.repository.save(disabled);
  }

  async validateServiceFields(
    billerId: string,
    serviceCode: string,
    fields: unknown,
  ): Promise<Record<string, string>> {
    const biller = await this.getEnabledBillerOrThrow(billerId);
    const service = biller.services.find(
      (candidate) => candidate.enabled && candidate.code === serviceCode,
    );
    if (!service) {
      throw new BillerNotFoundError(`${billerId}:${serviceCode}`);
    }

    return this.fieldValidator.validate(service.fields, fields);
  }

  private async getEnabledBillerOrThrow(billerId: string): Promise<Biller> {
    const biller = await this.repository.findById(billerId);
    if (!biller) {
      throw new BillerNotFoundError(billerId);
    }
    if (!biller.enabled) {
      throw new BillerDisabledError(billerId);
    }
    return biller;
  }

  private buildServices(
    inputs: readonly CreateBillerServiceCommand[],
  ): readonly BillerServiceDefinition[] {
    return inputs.map((service) => {
      const min = Money.fromString(service.minAmount);
      const max = Money.fromString(service.maxAmount);
      if (min.greaterThan(max)) {
        throw new InvalidServiceAmountRangeError(service.code);
      }

      this.fieldValidator.assertValidDefinitions(service.fields);
      return {
        id: globalThis.crypto.randomUUID(),
        code: service.code,
        name: service.name,
        serviceType: service.serviceType,
        minAmount: min.toString(),
        maxAmount: max.toString(),
        enabled: service.enabled ?? true,
        fields: service.fields.map((field) => ({ ...field })),
      };
    });
  }
}
