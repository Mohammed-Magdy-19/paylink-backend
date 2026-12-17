import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';
import {
  BillerFieldDefinition,
  CatalogFieldValidator,
  CatalogValidationError,
  InvalidFieldDefinitionError,
} from '@modules/biller-catalog';

const DOMAIN_ROOT = resolve(
  __dirname,
  '../../../../src/modules/biller-catalog/domain',
);

const FORBIDDEN_IMPORT_PATTERNS = [
  /@nestjs\//,
  /@prisma\//,
  /['"]typeorm['"]/,
  /['"]axios['"]/,
  /['"]cockatiel['"]/,
  /['"]decimal\.js['"]/,
  /['"]dinero\.js['"]/,
  /\.\.\/infrastructure/,
  /\.\.\/application/,
  /\.\.\/api/,
];

function collectTsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      return collectTsFiles(fullPath);
    }
    return fullPath.endsWith('.ts') ? [fullPath] : [];
  });
}

describe('CatalogFieldValidator (domain)', () => {
  const validator = new CatalogFieldValidator();

  const definitions: readonly BillerFieldDefinition[] = [
    {
      key: 'meterNumber',
      label: 'Meter Number',
      pattern: '^[0-9]{10,12}$',
      minLength: 10,
      maxLength: 12,
      required: true,
    },
    {
      key: 'customerPhone',
      label: 'Customer Phone',
      pattern: '^01[0-9]{9}$',
      minLength: 11,
      maxLength: 11,
      required: false,
    },
  ];

  it('accepts valid required and optional fields', () => {
    const validated = validator.validate(definitions, {
      meterNumber: '12345678901',
      customerPhone: '01012345678',
    });

    expect(validated).toEqual({
      meterNumber: '12345678901',
      customerPhone: '01012345678',
    });
  });

  it('accepts omitted optional fields', () => {
    const validated = validator.validate(definitions, {
      meterNumber: '1234567890',
    });

    expect(validated).toEqual({
      meterNumber: '1234567890',
    });
  });

  it('test_catalog_fields_reject_unknown_and_missing_keys', () => {
    try {
      validator.validate(definitions, {
        unknownField: 'abc',
      });
      throw new Error('Expected CatalogValidationError');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CatalogValidationError);
      if (error instanceof CatalogValidationError) {
        expect(error.errors).toHaveProperty('unknownField');
        expect(error.errors).toHaveProperty('meterNumber');
      }
    }
  });

  it('rejects values failing pattern, minLength, maxLength, or non-string type', () => {
    try {
      validator.validate(definitions, {
        meterNumber: 'abc123',
        customerPhone: '010123456789999',
      });
      throw new Error('Expected CatalogValidationError');
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(CatalogValidationError);
      if (error instanceof CatalogValidationError) {
        expect(error.errors).toHaveProperty('meterNumber');
        expect(error.errors).toHaveProperty('customerPhone');
      }
    }

    expect(() =>
      validator.validate(definitions, {
        meterNumber: 1234567890,
      }),
    ).toThrow(CatalogValidationError);

    expect(() =>
      validator.validate(definitions, {
        meterNumber: '   ',
      }),
    ).toThrow(CatalogValidationError);
  });

  it('rejects non-object fields payloads safely', () => {
    for (const invalidPayload of [null, undefined, 'string', 123, []]) {
      expect(() => validator.validate(definitions, invalidPayload)).toThrow(
        CatalogValidationError,
      );
    }
  });

  it('rejects malformed catalog field definitions (invalid regex or minLength > maxLength)', () => {
    expect(() =>
      validator.validate(
        [
          {
            key: 'meterNumber',
            label: 'Meter Number',
            pattern: '[unclosed(',
            required: true,
          },
        ],
        { meterNumber: '1234567890' },
      ),
    ).toThrow(InvalidFieldDefinitionError);

    expect(() =>
      validator.validate(
        [
          {
            key: 'meterNumber',
            label: 'Meter Number',
            minLength: 10,
            maxLength: 5,
            required: true,
          },
        ],
        { meterNumber: '1234567890' },
      ),
    ).toThrow(InvalidFieldDefinitionError);
  });

  it('domain layer has no framework or infrastructure imports', () => {
    const files = collectTsFiles(DOMAIN_ROOT);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const filePath of files) {
      const content = readFileSync(filePath, 'utf8');
      for (const pattern of FORBIDDEN_IMPORT_PATTERNS) {
        if (pattern.test(content)) {
          violations.push(`${filePath}: matched ${pattern.toString()}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
