import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { SourceFile, findBoundaryViolations } from './import-boundary';

const SRC_ROOT = resolve(__dirname, '../../src');

function collectSourceFiles(dir: string): SourceFile[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return collectSourceFiles(path);
    }
    return path.endsWith('.ts') ? [{ path, content: readFileSync(path, 'utf8') }] : [];
  });
}

describe('import boundary scanner', () => {
  const root = '/repo/app/src';
  const file = (relative: string, content: string): SourceFile => ({
    path: `${root}/${relative}`,
    content,
  });

  it('flags a file outside the boundary that imports a mock biller path', () => {
    const violations = findBoundaryViolations(
      [file('modules/payments/pay.service.ts', "import { x } from '../../mock-billers/electroco/electroco.dto';")],
      root,
    );

    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('modules/payments/pay.service.ts');
  });

  it('flags the mock biller public entry point too, because no module may use mock types', () => {
    const violations = findBoundaryViolations(
      [file('shared/x.ts', "import { ElectroCoMockModule } from '../mock-billers';")],
      root,
    );

    expect(violations).toHaveLength(1);
  });

  it('flags dynamic import and require of a mock biller path', () => {
    const violations = findBoundaryViolations(
      [
        file('modules/a.ts', "const m = await import('../mock-billers/index');"),
        file('modules/b.ts', "const m = require('../mock-billers/main');"),
      ],
      root,
    );

    expect(violations).toHaveLength(2);
  });

  it('flags a mock biller file that imports an application module or shared code', () => {
    const violations = findBoundaryViolations(
      [
        file('mock-billers/electroco/a.ts', "import { Money } from '../../shared/money';"),
        file('mock-billers/aquaco/b.ts', "import { Tx } from '../../modules/payments/tx.entity';"),
      ],
      root,
    );

    expect(violations).toHaveLength(2);
  });

  it('allows imports inside the boundary and library imports', () => {
    const violations = findBoundaryViolations(
      [
        file('mock-billers/electroco/a.ts', "import { Controller } from '@nestjs/common';\nimport { s } from '../switches/biller-switches';"),
        file('mock-billers/index.ts', "export { x } from './electroco/a';"),
        file('modules/payments/pay.service.ts', "import { Injectable } from '@nestjs/common';\nimport { y } from './pay.dto';"),
      ],
      root,
    );

    expect(violations).toEqual([]);
  });

  it('does not treat a similarly named folder as the boundary', () => {
    const violations = findBoundaryViolations(
      [file('modules/a.ts', "import { x } from '../mock-billers-other/x';")],
      root,
    );

    expect(violations).toEqual([]);
  });
});

describe('mock biller module boundary (ADR-005)', () => {
  const sources = collectSourceFiles(SRC_ROOT);

  it('test_mock_biller_types_not_imported_outside_boundary', () => {
    const outside = sources.filter((f) => !f.path.startsWith(join(SRC_ROOT, 'mock-billers')));
    expect(outside.length).toBeGreaterThan(0);

    const violations = findBoundaryViolations(outside, SRC_ROOT);

    expect(violations).toEqual([]);
  });

  it('test_mock_billers_import_nothing_from_application_modules', () => {
    const inside = sources.filter((f) => f.path.startsWith(join(SRC_ROOT, 'mock-billers')));
    expect(inside.length).toBeGreaterThan(0);

    const violations = findBoundaryViolations(inside, SRC_ROOT);

    expect(violations).toEqual([]);
  });
});
