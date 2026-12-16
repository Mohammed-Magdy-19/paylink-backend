import { Injectable } from '@nestjs/common';
import { BillerCatalogRepository } from '../application/ports/biller-catalog.repository.port';
import { Biller } from '../domain/biller-catalog.entity';

@Injectable()
export class InMemoryBillerCatalogRepository implements BillerCatalogRepository {
  private readonly billersById = new Map<string, Biller>();

  async findAllEnabled(serviceType?: string): Promise<readonly Biller[]> {
    const enabled = Array.from(this.billersById.values()).filter(
      (biller) => biller.enabled,
    );

    if (!serviceType) {
      return enabled;
    }

    return enabled.filter((biller) =>
      biller.services.some(
        (service) => service.enabled && service.serviceType === serviceType,
      ),
    );
  }

  async findById(id: string): Promise<Biller | null> {
    return this.billersById.get(id) ?? null;
  }

  async findByCode(code: string): Promise<Biller | null> {
    for (const biller of this.billersById.values()) {
      if (biller.code === code) {
        return biller;
      }
    }
    return null;
  }

  async save(biller: Biller): Promise<Biller> {
    this.billersById.set(biller.id, biller);
    return biller;
  }
}
