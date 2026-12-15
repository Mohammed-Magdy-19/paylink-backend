import { DataSource, DataSourceOptions } from 'typeorm';

// DATABASE_URL must be set at runtime (same variable used by AppModule), e.g.:
// postgres://user:password@localhost:5432/paylink
export function buildDataSourceOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [],
    migrations: [`${__dirname.replace(/\\/g, '/')}/migrations/*{.ts,.js}`],
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    migrationsRun: false,
    logging: false,
  };
}

export const AppDataSource = new DataSource(
  buildDataSourceOptions(process.env.DATABASE_URL ?? ''),
);
