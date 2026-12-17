import type { ProcessedEventStorePort } from '../application/ports/processed-event.port';

export class InMemoryProcessedEventStore implements ProcessedEventStorePort {
  private readonly seenEventIds = new Set<string>();
  private readonly latestVersionByAggregate = new Map<string, number>();

  async tryAcquire(
    eventId: string,
    consumerGroup: string,
    aggregateId: string,
    version: number,
  ): Promise<boolean> {
    const eventKey = `${consumerGroup}:${eventId}`;
    if (this.seenEventIds.has(eventKey)) {
      return false;
    }

    const aggregateKey = `${consumerGroup}:${aggregateId}`;
    const latestVersion = this.latestVersionByAggregate.get(aggregateKey) ?? 0;
    if (version <= latestVersion) {
      return false;
    }

    this.seenEventIds.add(eventKey);
    this.latestVersionByAggregate.set(aggregateKey, version);
    return true;
  }
}
