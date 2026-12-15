import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAppendOnlyGuards1700000000002 implements MigrationInterface {
  public name = 'AddAppendOnlyGuards1700000000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_modification()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'Table % is append-only; % operations are not allowed', TG_TABLE_NAME, TG_OP;
      END;
      $$;
    `);

    await queryRunner.query(`
      CREATE TRIGGER tr_ledger_entries_append_only
      BEFORE UPDATE OR DELETE ON ledger_entries
      FOR EACH ROW
      EXECUTE FUNCTION prevent_modification();
    `);

    await queryRunner.query(`
      CREATE TRIGGER tr_audit_records_append_only
      BEFORE UPDATE OR DELETE ON audit_records
      FOR EACH ROW
      EXECUTE FUNCTION prevent_modification();
    `);

    await queryRunner.query(`
      CREATE TRIGGER tr_payment_state_history_append_only
      BEFORE UPDATE OR DELETE ON payment_state_history
      FOR EACH ROW
      EXECUTE FUNCTION prevent_modification();
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS tr_payment_state_history_append_only ON payment_state_history;`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS tr_audit_records_append_only ON audit_records;`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS tr_ledger_entries_append_only ON ledger_entries;`,
    );
    await queryRunner.query(`DROP FUNCTION IF EXISTS prevent_modification();`);
  }
}
