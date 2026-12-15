import { Body, Controller, INestApplication, Post } from '@nestjs/common';
import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsDefined,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  createValidationPipe,
  expectInvalid,
  expectValid,
  IsEgyptianPhone,
  MoneyString,
  Trim,
} from '../../src/shared';

class BillerFieldsDto {
  @IsString({ message: 'accountNumber must be a string' })
  accountNumber!: string;
}

class PayBillDto {
  @MoneyString()
  amount!: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => BillerFieldsDto)
  fields!: BillerFieldsDto;
}

class RequiredNestedDto {
  @IsDefined()
  @ValidateNested()
  @Type(() => BillerFieldsDto)
  nested!: BillerFieldsDto;
}

class DateDto {
  @Type(() => Date)
  @IsDate()
  submittedAt!: Date;
}

class MoneyDto {
  @MoneyString()
  amount!: string;
}

class TrimDto {
  @Trim()
  @IsString()
  value!: string;
}

class PhoneDto {
  @IsEgyptianPhone()
  phone!: string;
}

class BooleanDto {
  @IsBoolean()
  enabled!: boolean;
}

class CreateBillerDto {
  @IsString()
  name!: string;
}

class UpdateBillerDto extends PartialType(CreateBillerDto) {}

@Controller('validation')
class ValidationTestController {
  @Post()
  validatePayBill(@Body() body: PayBillDto): PayBillDto {
    return body;
  }
}

async function observe<T>(
  operation: () => Promise<T>,
): Promise<
  | { kind: 'value'; value: T }
  | { kind: 'error'; error: unknown }
> {
  try {
    return { kind: 'value', value: await operation() };
  } catch (error) {
    return { kind: 'error', error };
  }
}

describe('shared validation kit', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ValidationTestController],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('test_pay_bill_dto_rejects_money_as_number', async () => {
    const outcome = await observe(() =>
      expectInvalid(
        PayBillDto,
        { amount: 350.5, fields: { accountNumber: '123' } },
        'amount',
      ),
    );

    expect(outcome.kind).toBe('value');
  });

  it('test_pay_bill_dto_rejects_extra_field', async () => {
    const outcome = await observe(() =>
      expectInvalid(
        PayBillDto,
        {
          amount: '350.50',
          fields: { accountNumber: '123' },
          extra: true,
        },
        'extra',
      ),
    );

    expect(outcome.kind).toBe('value');
  });

  it('test_validation_error_envelope_has_nested_paths', async () => {
    const response = await request(app.getHttpServer())
      .post('/validation')
      .send({ amount: '350.50', fields: { accountNumber: 23 } })
      .expect(422);

    expect(response.body).toEqual({
      statusCode: 422,
      message: 'Validation failed',
      errors: {
        'fields.accountNumber': ['accountNumber must be a string'],
      },
    });
  });

  it('test_update_biller_dto_allows_partial', async () => {
    const outcome = await observe(() => expectValid(UpdateBillerDto, {}));

    expect(outcome.kind).toBe('value');
    if (outcome.kind === 'value') {
      expect(outcome.value).toBeInstanceOf(UpdateBillerDto);
    }
  });

  it('rejects a missing nested object when it is required', async () => {
    const outcome = await observe(() =>
      expectInvalid(RequiredNestedDto, {}, 'nested'),
    );

    expect(outcome.kind).toBe('value');
  });

  it('rejects an invalid Date after explicit transformation', async () => {
    const outcome = await observe(() =>
      expectInvalid(DateDto, { submittedAt: 'garbage' }, 'submittedAt'),
    );

    expect(outcome.kind).toBe('value');
  });

  it.each([
    ['350.50', true],
    ['350', true],
    [' 12.5 ', true],
    ['0.00', true],
    ['350.555', false],
    ['-5', false],
    ['1e3', false],
    ['', false],
    [350.5, false],
  ])('validates money input %p', async (amount, valid) => {
    const outcome = valid
      ? await observe(() => expectValid(MoneyDto, { amount }))
      : await observe(() => expectInvalid(MoneyDto, { amount }, 'amount'));

    expect(outcome.kind).toBe('value');
    if (valid && outcome.kind === 'value') {
      expect(outcome.value.amount).toBe(
        typeof amount === 'string' ? amount.trim() : amount,
      );
    }
  });

  it('trims surrounding whitespace and preserves non-string input', async () => {
    const valid = await observe(() =>
      expectValid(TrimDto, { value: '  customer  ' }),
    );
    const invalid = await observe(() =>
      expectInvalid(TrimDto, { value: 12 }, 'value'),
    );

    expect(valid.kind).toBe('value');
    if (valid.kind === 'value') {
      expect(valid.value.value).toBe('customer');
    }
    expect(invalid.kind).toBe('value');
  });

  it.each([
    ['01012345678', true],
    ['01234567890', true],
    ['0101234567', false],
    ['+201012345678', false],
    ['02012345678', false],
  ])('validates Egyptian phone input %s', async (phone, valid) => {
    const outcome = valid
      ? await observe(() => expectValid(PhoneDto, { phone }))
      : await observe(() => expectInvalid(PhoneDto, { phone }, 'phone'));

    expect(outcome.kind).toBe('value');
  });

  it('does not implicitly convert the string "false" to a boolean', async () => {
    const outcome = await observe(() =>
      expectInvalid(BooleanDto, { enabled: 'false' }, 'enabled'),
    );

    expect(outcome.kind).toBe('value');
  });

  it('serves the 422 envelope through the validation pipe factory', async () => {
    const response = await request(app.getHttpServer())
      .post('/validation')
      .send({ amount: 350.5, fields: { accountNumber: '123' } })
      .expect(422);

    expect(response.body).toEqual({
      statusCode: 422,
      message: 'Validation failed',
      errors: {
        amount: expect.any(Array),
      },
    });
  });
});
