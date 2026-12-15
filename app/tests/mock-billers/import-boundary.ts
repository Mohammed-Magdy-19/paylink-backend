import { dirname, join, resolve, sep } from 'path';

export interface SourceFile {
  path: string;
  content: string;
}

const BOUNDARY_FOLDER = 'mock-billers';

// Matches: import x from 'a', import 'a', export * from 'a', import('a'), require('a').
const IMPORT_PATTERNS = [
  /\bfrom\s+['"]([^'"]+)['"]/g,
  /\bimport\s+['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function importSpecifiers(content: string): string[] {
  return IMPORT_PATTERNS.flatMap((pattern) =>
    [...content.matchAll(pattern)].map((match) => match[1]),
  );
}

function isInside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(folder + sep);
}

// Returns one readable line per broken rule (empty list = boundary intact):
//  - code outside src/mock-billers must not import anything under it;
//  - code inside src/mock-billers must not import relative paths that leave it.
// Library imports (no leading dot) are always allowed.
export function findBoundaryViolations(files: SourceFile[], srcRoot: string): string[] {
  const boundary = join(resolve(srcRoot), BOUNDARY_FOLDER);
  const violations: string[] = [];

  for (const file of files) {
    const filePath = resolve(file.path);
    const fileIsInside = isInside(filePath, boundary);
    // Always show forward slashes, so the report reads the same on Windows and Linux.
    const shownPath = filePath.slice(resolve(srcRoot).length + 1).split(sep).join('/');

    for (const specifier of importSpecifiers(file.content)) {
      if (!specifier.startsWith('.')) {
        continue;
      }
      const target = resolve(dirname(filePath), specifier);
      const targetIsInside = isInside(target, boundary);

      if (!fileIsInside && targetIsInside) {
        violations.push(`${shownPath} imports mock biller code: '${specifier}'`);
      } else if (fileIsInside && !targetIsInside) {
        violations.push(`${shownPath} imports code outside the mock biller boundary: '${specifier}'`);
      }
    }
  }

  return violations;
}
