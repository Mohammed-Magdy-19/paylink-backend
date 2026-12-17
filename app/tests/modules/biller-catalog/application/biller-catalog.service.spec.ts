import {
  BillerCatalogService,
  BillerDisabledError,
  BillerNotFoundError,
  CatalogFieldValidator,
  CatalogValidationError,
  CreateBillerCommand,
  DuplicateBillerCodeError,
  InvalidServiceAmountRangeError,
} from '@modules/biller-catalog';
import { InMemoryBillerCatalogRepository } from '../../../../src/modules/biller-catalog/infrastructure/in-memory-biller-catalog.repository';

function createService(): BillerCatalogService {
  return new BillerCatalogService(
    new InMemoryBillerCatalogRepository(),
    new CatalogFieldValidator(),
  );
}

const ELECTROCO_INPUT: CreateBillerCommand = {
  code: 'ELECTROCO',
  name: 'ElectroCo Electricity',
  protocol: 'REST_JSON',
  supportsLiveInquiry: true,
  services: [
    {
      code: 'ELEC_BILL',
      name: 'Electricity Bill',
      serviceType: 'ELECTRICITY',
      minAmount: '5.00',
      maxAmount: '10000.00',
      fields: [
        {
          key: 'meterNumber',
          label: 'Meter Number',
          pattern: '^[0-9]{10}$',
          minLength: 10,
          maxLength: 10,
          required: true,
        },
      ],
    },
  ],
};

describe('BillerCatalogService (application)', () => {
  it('creates billers, lists only enabled billers, and rejects duplicate codes', async () => {
    const service = createService();

    const electro = await service.createBiller(ELECTROCO_INPUT);
    expect(electro.id).toBeDefined();
    expect(electro.enabled).toBe(true);

    await expect(service.createBiller(ELECTROCO_INPUT)).rejects.toThrow(
      DuplicateBillerCodeError,
    );

    const listed = await service.listBillers();
    expect(listed).toHaveLength(1);
    expect(listed[0].code).toBe('ELECTROCO');
  });

  it('retrieves required fields for an enabled biller and rejects missing or disabled billers', async () => {
    const service = createService();
    const created = await service.createBiller(ELECTROCO_INPUT);

    const services = await service.getRequiredFields(created.id);
    expect(services).toHaveLength(1);
    expect(services[0].fields).toEqual([
      {
        key: 'meterNumber',
        label: 'Meter Number',
        pattern: '^[0-9]{10}$',
        minLength: 10,
        maxLength: 10,
        required: true,
      },
    ]);

    await expect(
      service.getRequiredFields('00000000-0000-0000-0000-000000000000'),
    ).rejects.toThrow(BillerNotFoundError);

    await service.disableBiller(created.id);
    expect(await service.listBillers()).toHaveLength(0);
    await expect(service.getRequiredFields(created.id)).rejects.toThrow(
      BillerDisabledError,
    );
  });

  it('partially updates a biller while preserving omitted properties and updates runtime validation', async () => {
    const service = createService();
    const created = await service.createBiller(ELECTROCO_INPUT);

    const updatedNameOnly = await service.updateBiller(created.id, {
      name: 'ElectroCo Egypt',
    });

    expect(updatedNameOnly.name).toBe('ElectroCo Egypt');
    expect(updatedNameOnly.code).toBe('ELECTROCO');
    expect(updatedNameOnly.protocol).toBe('REST_JSON');
    expect(updatedNameOnly.services).toHaveLength(1);

    // Update field definition to require 12 digits + optional phone
    await service.updateBiller(created.id, {
      services: [
        {
          code: 'ELEC_BILL',
          name: 'Electricity Bill',
          serviceType: 'ELECTRICITY',
          minAmount: '5.00',
          maxAmount: '10000.00',
          fields: [
            {
              key: 'meterNumber',
              label: 'Meter Number',
              pattern: '^[0-9]{12}$',
              minLength: 12,
              maxLength: 12,
              required: true,
            },
            {
              key: 'customerPhone',
              label: 'Customer Phone',
              pattern: '^01[0-9]{9}$',
              required: false,
            },
          ],
        },
      ],
    });

    // Old 10-digit meter now fails against updated catalog definition
    await expect(
      service.validateServiceFields(created.id, 'ELEC_BILL', {
        meterNumber: '1234567890',
      }),
    ).rejects.toThrow(CatalogValidationError);

    // New 12-digit meter passes
    const valid = await service.validateServiceFields(created.id, 'ELEC_BILL', {
      meterNumber: '123456789012',
    });
    expect(valid).toEqual({ meterNumber: '123456789012' });
  });

  it('rejects service definitions where minAmount exceeds maxAmount', async () => {
    const service = createService();

    await expect(
      service.createBiller({
        ...ELECTROCO_INPUT,
        code: 'BAD_RANGE',
        services: [
          {
            ...ELECTROCO_INPUT.services[0],
            minAmount: '500.00',
            maxAmount: '100.00',
          },
        ],
      }),
    ).rejects.toThrow(InvalidServiceAmountRangeError);
  });
});
