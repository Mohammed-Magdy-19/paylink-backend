import { Biller } from '../../domain/biller-catalog.entity';

export const BILLER_CATALOG_REPOSITORY = Symbol('BILLER_CATALOG_REPOSITORY');

export interface BillerCatalogRepository {
  findAllEnabled(serviceType?: string): Promise<readonly Biller[]>;
  findById(id: string): Promise<Biller | null>;
  findByCode(code: string): Promise<Biller | null>;
  save(biller: Biller): Promise<Biller>;
}
