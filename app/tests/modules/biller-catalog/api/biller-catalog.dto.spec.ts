import { expectInvalid, expectValid } from '../../../../src/shared';
import {
  CreateBillerDto,
  InquiryDto,
  UpdateBillerDto,
} from '@modules/biller-catalog';

const VALID_CREATE_BILLER = {
  code: '  ELECTROCO  ',
  name: '  ElectroCo Electricity  ',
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

describe('Biller Catalog DTOs', () => {
  it('accepts valid CreateBillerDto and trims string fields', async () => {
    const dto = await expectValid(CreateBillerDto, VALID_CREATE_BILLER);

    expect(dto.code).toBe('ELECTROCO');
    expect(dto.name).toBe('ElectroCo Electricity');
    expect(dto.services).toHaveLength(1);
    expect(dto.services[0].fields[0].key).toBe('meterNumber');
  });

  it('rejects extra properties and invalid nested fields on CreateBillerDto', async () => {
    await expectInvalid(
      CreateBillerDto,
      { ...VALID_CREATE_BILLER, extraField: 'nope' },
      'extraField',
    );

    await expectInvalid(
      CreateBillerDto,
      {
        ...VALID_CREATE_BILLER,
        services: [
          {
            ...VALID_CREATE_BILLER.services[0],
            minAmount: 'not-money',
          },
        ],
      },
      'services.0.minAmount',
    );
  });

  it('test_update_biller_dto_allows_partial', async () => {
    const partial = await expectValid(UpdateBillerDto, {
      name: 'Updated Name',
    });
    expect(partial.name).toBe('Updated Name');
    expect(partial.code).toBeUndefined();

    await expectInvalid(
      UpdateBillerDto,
      { name: 12345 },
      'name',
    );
    await expectInvalid(
      UpdateBillerDto,
      { name: 'Valid', unknownProp: true },
      'unknownProp',
    );
  });

  it('validates InquiryDto shape (billerId UUID, fields object, no extra props)', async () => {
    const valid = await expectValid(InquiryDto, {
      billerId: '11111111-1111-4111-8111-111111111111',
      fields: { meterNumber: '1234567890' },
    });
    expect(valid.billerId).toBe('11111111-1111-4111-8111-111111111111');
    expect(valid.fields).toEqual({ meterNumber: '1234567890' });

    await expectInvalid(
      InquiryDto,
      { billerId: 'not-a-uuid', fields: {} },
      'billerId',
    );
    await expectInvalid(
      InquiryDto,
      { billerId: '11111111-1111-4111-8111-111111111111', fields: 'bad' },
      'fields',
    );
    await expectInvalid(
      InquiryDto,
      {
        billerId: '11111111-1111-4111-8111-111111111111',
        fields: {},
        extra: 'nope',
      },
      'extra',
    );
  });
});
