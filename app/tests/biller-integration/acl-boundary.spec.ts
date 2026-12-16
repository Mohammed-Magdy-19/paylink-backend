import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// These tests run the repo's real dependency-cruiser configuration on small
// throwaway source trees, to prove the Anti-Corruption Layer rules actually
// reject a leak. lint:boundaries only shows that today's tree is clean.

const APP_ROOT = resolve(__dirname, '..', '..');
const CLI = join(
  APP_ROOT,
  'node_modules',
  'dependency-cruiser',
  'bin',
  'dependency-cruise.mjs',
);
const CONFIG = join(APP_ROOT, '.dependency-cruiser.cjs');

const BILLER_DTO = 'src/modules/biller-integration/electroco.dto.ts';
const BILLER_INDEX = 'src/modules/biller-integration/index.ts';

interface Violation {
  readonly rule: string;
  readonly from: string;
  readonly to: string;
}

const created: string[] = [];

function violationsOf(files: Record<string, string>): Violation[] {
  const root = mkdtempSync(join(tmpdir(), 'paylink-acl-'));
  created.push(root);
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: { module: 'commonjs', target: 'es2022' },
      include: ['src'],
    }),
  );
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }

  const output = execFileSync(
    process.execPath,
    [CLI, 'src', '--config', CONFIG, '--output-type', 'json'],
    { cwd: root, encoding: 'utf8' },
  );
  const report = JSON.parse(output) as {
    summary: {
      violations: {
        rule: { name: string };
        from: string;
        to: string;
      }[];
    };
  };
  return report.summary.violations.map((v) => ({
    rule: v.rule.name,
    from: v.from,
    to: v.to,
  }));
}

function ruleNames(violations: Violation[]): string[] {
  return violations.map((v) => v.rule);
}

describe('Biller Integration Anti-Corruption Layer boundary', () => {
  jest.setTimeout(60000);

  afterAll(() => {
    for (const dir of created) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('test_biller_dto_not_imported_outside_integration', () => {
    const valueImport = violationsOf({
      [BILLER_DTO]: 'export class ElectroCoDto { meter = ""; }',
      [BILLER_INDEX]: 'export const entry = 1;',
      'src/modules/payments/pay.ts':
        "import { ElectroCoDto } from '../biller-integration/electroco.dto';\nexport const dto = new ElectroCoDto();",
    });
    const typeOnlyImport = violationsOf({
      [BILLER_DTO]: 'export interface ElectroCoDto { meter: string }',
      [BILLER_INDEX]: 'export const entry = 1;',
      'src/modules/payments/pay.ts':
        "import { ElectroCoDto } from '../biller-integration/electroco.dto';\nexport type Dto = ElectroCoDto;",
    });

    expect(ruleNames(valueImport)).toContain(
      'no-biller-dto-outside-biller-integration',
    );
    expect(ruleNames(typeOnlyImport)).toContain(
      'no-biller-dto-outside-biller-integration',
    );
  });

  it('test_biller_dto_may_be_used_inside_the_integration_module', () => {
    const violations = violationsOf({
      [BILLER_DTO]: 'export interface ElectroCoDto { meter: string }',
      [BILLER_INDEX]:
        "import { ElectroCoDto } from './electroco.dto';\nexport type Mapped = ElectroCoDto;",
      'src/modules/biller-integration/infrastructure/mapper.ts':
        "import { ElectroCoDto } from '../electroco.dto';\nexport type M = ElectroCoDto;",
    });

    expect(violations).toEqual([]);
  });

  it('test_other_modules_may_import_biller_integration_through_its_index', () => {
    const violations = violationsOf({
      [BILLER_INDEX]: 'export const entry = 1;',
      'src/modules/payments/pay.ts':
        "import { entry } from '../biller-integration';\nexport const e = entry;",
    });

    expect(violations).toEqual([]);
  });

  it('test_other_modules_cannot_deep_import_biller_integration_internals', () => {
    const files = {
      'src/modules/biller-integration/domain/biller.model.ts':
        'export const model = 1;\nexport interface BillerModel { id: string }',
      [BILLER_INDEX]: 'export const entry = 1;',
    };
    const valueImport = violationsOf({
      ...files,
      'src/modules/payments/pay.ts':
        "import { model } from '../biller-integration/domain/biller.model';\nexport const m = model;",
    });
    const typeOnlyImport = violationsOf({
      ...files,
      'src/modules/payments/pay.ts':
        "import { BillerModel } from '../biller-integration/domain/biller.model';\nexport type M = BillerModel;",
    });

    expect(ruleNames(valueImport)).toContain('no-cross-module-deep-import');
    expect(ruleNames(typeOnlyImport)).toContain('no-cross-module-deep-import');
  });
});
