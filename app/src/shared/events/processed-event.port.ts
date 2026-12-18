export const PROCESSED_EVENT_STORE = Symbol('PROCESSED_EVENT_STORE');

export interface ProcessedEventStorePort {
  tryAcquire(
    eventId: string,
    consumerGroup: string,
    aggregateId: string,
    version: number,
  ): Promise<boolean>;
}
