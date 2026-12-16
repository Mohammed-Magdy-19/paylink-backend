import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import * as publicEntry from '../../src/modules/biller-integration';

const SRC = join(__dirname, '..', '..', 'src');
const MODULE_DIR = join(SRC, 'modules', 'biller-integration');

function sourceFilesOutside(dir: string, skip: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (path === skip) {
      continue;
    }
    if (statSync(path).isDirectory()) {
      files.push(...sourceFilesOutside(path, skip));
    } else if (path.endsWith('.ts')) {
      files.push(path);
    }
  }
  return files;
}

describe('Biller Integration public entry', () => {
  it('test_public_entry_exports_exactly_the_frozen_runtime_surface', () => {
    expect(Object.keys(publicEntry).sort()).toEqual([
      'BILLER_ADAPTER_FACTORY',
      'BILLER_ERROR_CODES',
      'BILLER_REFUSAL_REASONS',
      'BillerError',
      'BillerIntegrationModule',
      'FakeBillerAdapter',
      'isBillerErrorCode',
      'isBillerRefusalReason',
    ]);
  });

  it('test_public_entry_does_not_export_the_registry_factory_implementation', () => {
    expect(Object.keys(publicEntry)).not.toContain(
      'RegistryBillerAdapterFactory',
    );
  });

  it('test_no_source_file_outside_the_module_deep_imports_it', () => {
    const offenders = sourceFilesOutside(SRC, MODULE_DIR)
      .filter((file) =>
        /from\s+['"][^'"]*modules\/biller-integration\/[^'"]+['"]/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => relative(SRC, file).split(sep).join('/'));

    expect(offenders).toEqual([]);
  });

  it('test_no_canonical_model_file_uses_the_dto_suffix', () => {
    const dtoFiles = sourceFilesOutside(MODULE_DIR, '')
      .filter((file) => file.endsWith('.dto.ts'))
      .map((file) => relative(MODULE_DIR, file));
    const modelFiles = sourceFilesOutside(MODULE_DIR, '').filter((file) =>
      file.endsWith('.model.ts'),
    );

    expect(dtoFiles).toEqual([]);
    expect(modelFiles.length).toBeGreaterThan(0);
  });
});
