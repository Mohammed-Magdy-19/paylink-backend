import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIndexes1700000000001 implements MigrationInterface {
  public name = 'CreateIndexes1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Required indexes (R3, R4; R1 and R2 are unique constraints in CreateInitialTables).
    await queryRunner.query(`
      CREATE INDEX ix_payments_customer_created_at
        ON payments (customer_account_id, created_at);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_ledger_entries_wallet_created_at
        ON ledger_entries (wallet_id, created_at);
    `);

    // Query-driven indexes.
    await queryRunner.query(`
      CREATE INDEX ix_ledger_entries_payment
        ON ledger_entries (payment_id)
        WHERE payment_id IS NOT NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX ix_payment_state_history_payment_changed
        ON payment_state_history (payment_id, changed_at);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_payments_service_created
        ON payments (biller_service_id, created_at);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_payments_agent_created
        ON payments (agent_account_id, created_at)
        WHERE agent_account_id IS NOT NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX ix_payments_unknown
        ON payments (created_at)
        WHERE status = 'Unknown';
    `);
    await queryRunner.query(`
      CREATE INDEX ix_wallets_account
        ON wallets (account_id);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_wallets_biller
        ON wallets (biller_id)
        WHERE biller_id IS NOT NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX ix_biller_services_biller
        ON biller_services (biller_id);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_promotions_biller_period
        ON promotions (biller_id, starts_at, ends_at);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_notifications_payment
        ON notifications (payment_id);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_notifications_open
        ON notifications (status, created_at)
        WHERE status IN ('PENDING', 'UNDELIVERED');
    `);
    await queryRunner.query(`
      CREATE INDEX ix_retry_attempts_due
        ON retry_attempts (scheduled_at)
        WHERE executed_at IS NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX ix_biller_callbacks_payment_received
        ON biller_callbacks (payment_id, received_at);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_settlement_files_biller_date
        ON settlement_files (biller_id, settlement_date);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_reconciliation_items_file
        ON reconciliation_items (settlement_file_id);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_refund_requests_pending
        ON refund_requests (created_at)
        WHERE status = 'PENDING';
    `);
    await queryRunner.query(`
      CREATE INDEX ix_audit_records_related_reference
        ON audit_records (related_reference);
    `);
    await queryRunner.query(`
      CREATE INDEX ix_audit_records_when
        ON audit_records (when_utc);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS ix_audit_records_when;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_audit_records_related_reference;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_refund_requests_pending;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_reconciliation_items_file;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_settlement_files_biller_date;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_biller_callbacks_payment_received;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_retry_attempts_due;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_notifications_open;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_notifications_payment;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_promotions_biller_period;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_biller_services_biller;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_wallets_biller;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_wallets_account;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_payments_unknown;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_payments_agent_created;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_payments_service_created;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_payment_state_history_payment_changed;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_ledger_entries_payment;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_ledger_entries_wallet_created_at;`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_payments_customer_created_at;`);
  }
}
