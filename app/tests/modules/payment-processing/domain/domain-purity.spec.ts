import { readdirSync, readFileSync, statSync } from 'fs';
import { join, resolve } from 'path';

const DOMAIN_ROOT = resolve(
  __dirname,
  '../../../../src/modules/payment-processing/domain',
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

describe('Payment Processing domain purity', () => {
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
