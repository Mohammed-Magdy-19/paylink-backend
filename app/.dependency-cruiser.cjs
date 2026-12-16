/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-cross-module-deep-import',
      severity: 'error',
      comment:
        'Modules may only import other modules through their public entry (@modules/<name> -> index.ts).',
      from: {
        path: '^src/modules/([^/]+)/',
      },
      to: {
        path: '^src/modules/([^/]+)/',
        pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$'],
      },
    },
    {
      name: 'no-biller-dto-outside-biller-integration',
      severity: 'error',
      comment:
        'Biller DTOs may only be imported inside app/src/modules/biller-integration/.',
      from: {
        pathNot: '^src/modules/biller-integration/',
      },
      to: {
        path: '^src/modules/biller-integration/.*\\.dto\\.ts$',
      },
    },
    {
      name: 'no-prisma-client-outside-db-and-repositories',
      severity: 'error',
      comment:
        'The generated Prisma client is used only by shared/db and module repository adapters.',
      from: {
        pathNot: [
          '^src/shared/db/',
          '^src/modules/[^/]+/infrastructure/.*\\.repository\\.ts$',
        ],
      },
      to: {
        path: '^@prisma/client$',
      },
    },
    {
      name: 'no-prisma-adapter-outside-shared-db',
      severity: 'error',
      comment: 'The PostgreSQL driver adapter is owned by shared/db.',
      from: {
        pathNot: '^src/shared/db/',
      },
      to: {
        path: '^@prisma/adapter-pg$',
      },
    },
    // TODO(AR1): Add "domain must not import infrastructure" rule once ADR-001 defines layer folders.
  ],
  options: {
    // Analyse the TypeScript source, not the compiled output: TypeScript drops
    // type-only imports, and a biller DTO or internal type is usually only a
    // type, so without this the Anti-Corruption Layer rules would miss it.
    tsPreCompilationDeps: true,
    doNotFollow: {
      path: 'node_modules',
    },
    tsConfig: {
      fileName: 'tsconfig.json',
    },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
      mainFields: ['main', 'types', 'typings'],
    },
  },
};
