import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Pool } from 'pg';
import { deployPrismaMigrations } from './prisma-migration.helper';

jest.setTimeout(120_000);

const EXPECTED_TABLES = [
  'accounts',
  'audit_records',
  'biller_callbacks',
  'biller_fields',
  'biller_services',
  'billers',
  'config_entries',
  'fee_rules',
  'idempotency_records',
  'ledger_entries',
  'notification_templates',
  'notifications',
  'outbox_events',
  'payment_state_history',
  'payments',
  'processed_events',
  'promotions',
  'reconciliation_items',
  'refund_requests',
  'retry_attempts',
  'settlement_files',
  'wallets',
].sort();

const EXPECTED_INDEXES = [
  'uq_payments_reference',
  'uq_idempotency_records_account_key',
  'ix_payments_customer_created_at',
  'ix_ledger_entries_wallet_created_at',
  'ix_ledger_entries_payment',
  'ix_payment_state_history_payment_changed',
  'ix_payments_service_created',
  'ix_payments_agent_created',
  'ix_payments_unknown',
  'ix_wallets_account',
  'ix_wallets_biller',
  'ix_biller_services_biller',
  'ix_promotions_biller_period',
  'ix_notifications_payment',
  'ix_notifications_open',
  'ix_retry_attempts_due',
  'ix_biller_callbacks_payment_received',
  'ix_settlement_files_biller_date',
  'ix_reconciliation_items_file',
  'ix_refund_requests_pending',
  'ix_audit_records_related_reference',
  'ix_audit_records_when',
];

interface IndexInfoRow {
  index_name: string;
  table_name: string;
  is_unique: boolean;
  columns: string[];
}

interface ColumnTypeRow {
  table_name: string;
  column_name: string;
  data_type: string;
  numeric_precision: number | null;
  numeric_scale: number | null;
}

interface ForeignKeyRow {
  constraint_name: string;
  delete_rule: string;
  update_rule: string;
}

describe('Database migrations (A2)', () => {
  let container: StartedPostgreSqlContainer;
  let pool: Pool;
  let dataSource: {
    query: (text: string, values?: Array<string | string[]>) => Promise<unknown[]>;
  };
  let connectionUri: string;

  beforeAll(async () => {
    try {
      container = await new PostgreSqlContainer('postgres:18-alpine').start();
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(
        `PostgreSQL testcontainer failed to start (ensure Docker is running): ${detail}`,
      );
    }

    connectionUri = container.getConnectionUri();
    deployPrismaMigrations(connectionUri);
    pool = new Pool({ connectionString: connectionUri });
    dataSource = {
      query: async (text, values) => (await pool.query(text, values)).rows,
    };
  });

  afterAll(async () => {
    await pool?.end();
    if (container) {
      await container.stop();
    }
  });

  async function truncateAllTables(): Promise<void> {
    await dataSource.query(`
      TRUNCATE TABLE
        processed_events,
        outbox_events,
        reconciliation_items,
        notifications,
        retry_attempts,
        biller_callbacks,
        refund_requests,
        idempotency_records,
        payment_state_history,
        ledger_entries,
        payments,
        settlement_files,
        promotions,
        biller_fields,
        biller_services,
        wallets,
        fee_rules,
        audit_records,
        config_entries,
        notification_templates,
        billers,
        accounts
    `);
  }

  it('test_migration_creates_20_tables', async () => {
    const rows = (await dataSource.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'
      ORDER BY table_name
    `)) as Array<{ table_name: string }>;

    const tableNames = rows.map((row) => row.table_name);
    expect(tableNames).toHaveLength(22);
    expect(tableNames).toEqual(EXPECTED_TABLES);
  });

  it('test_a2_schema_keeps_ledger_account_and_seeds_global_system_wallet', async () => {
    const ledgerColumns = (await dataSource.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'ledger_entries'
    `)) as Array<{ column_name: string }>;
    const columnNames = ledgerColumns.map((column) => column.column_name);
    expect(columnNames).toContain('ledger_account');
    expect(columnNames).not.toContain('account_type');

    const ledgerAccountCheck = (await dataSource.query(`
      SELECT pg_get_constraintdef(oid) AS definition
      FROM pg_constraint
      WHERE conrelid = 'ledger_entries'::regclass
        AND conname = 'ck_ledger_entries_ledger_account'
    `)) as Array<{ definition: string }>;
    expect(ledgerAccountCheck).toHaveLength(1);
    for (const ledgerAccount of [
      'CUSTOMER_AVAILABLE',
      'CUSTOMER_HELD',
      'BILLER_PAYABLE',
      'PAYLINK_FEE_INCOME',
      'AGENT_WALLET',
      'COMMISSION_EXPENSE',
    ]) {
      expect(ledgerAccountCheck[0].definition).toContain(ledgerAccount);
    }

    const systemWallets = (await dataSource.query(`
      SELECT id
      FROM wallets
      WHERE wallet_type = 'SYSTEM'
        AND account_id IS NULL
        AND biller_id IS NULL
    `)) as Array<{ id: string }>;
    expect(systemWallets).toHaveLength(1);
  });

  it('test_migration_creates_required_indexes', async () => {
    const requiredIndexRows = (await dataSource.query(`
      SELECT
        i.relname AS index_name,
        t.relname AS table_name,
        ix.indisunique AS is_unique,
        ARRAY(
          SELECT a.attname::text
          FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a
            ON a.attrelid = t.oid
           AND a.attnum = k.attnum
          ORDER BY k.ord
        ) AS columns
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND i.relname = ANY($1)
    `, [EXPECTED_INDEXES])) as IndexInfoRow[];

    const byName = new Map(requiredIndexRows.map((row) => [row.index_name, row]));

    for (const indexName of EXPECTED_INDEXES) {
      expect(byName.has(indexName)).toBe(true);
    }

    expect(byName.get('uq_payments_reference')).toEqual({
      index_name: 'uq_payments_reference',
      table_name: 'payments',
      is_unique: true,
      columns: ['reference'],
    });
    expect(byName.get('uq_idempotency_records_account_key')).toEqual({
      index_name: 'uq_idempotency_records_account_key',
      table_name: 'idempotency_records',
      is_unique: true,
      columns: ['account_id', 'idempotency_key'],
    });
    expect(byName.get('ix_payments_customer_created_at')).toEqual({
      index_name: 'ix_payments_customer_created_at',
      table_name: 'payments',
      is_unique: false,
      columns: ['customer_account_id', 'created_at'],
    });
    expect(byName.get('ix_ledger_entries_wallet_created_at')).toEqual({
      index_name: 'ix_ledger_entries_wallet_created_at',
      table_name: 'ledger_entries',
      is_unique: false,
      columns: ['wallet_id', 'created_at'],
    });
  });

  it('test_prisma_migrate_deploy_is_idempotent', async () => {
    const adminPool = new Pool({ connectionString: connectionUri });
    const roundtripDbName = 'paylink_roundtrip';
    await adminPool.query(`CREATE DATABASE ${roundtripDbName}`);

    const roundtripUrl = new URL(connectionUri);
    roundtripUrl.pathname = `/${roundtripDbName}`;
    const roundtripPool = new Pool({ connectionString: roundtripUrl.toString() });

    try {
      deployPrismaMigrations(roundtripUrl.toString());

      const migrationsBefore = await roundtripPool.query(`
        SELECT migration_name, finished_at
        FROM _prisma_migrations
        WHERE rolled_back_at IS NULL
        ORDER BY migration_name
      `);
      expect(migrationsBefore.rows.map((row) => row.migration_name)).toEqual([
        '0000000000000_init',
        '2026121700000_a6_audit_metadata',
        '20261217130000_d5a_outbox_and_processed_events',
      ]);
      expect(migrationsBefore.rows.every((row) => row.finished_at !== null)).toBe(true);

      deployPrismaMigrations(roundtripUrl.toString());
      const migrationsAfter = await roundtripPool.query(`
        SELECT migration_name
        FROM _prisma_migrations
        WHERE rolled_back_at IS NULL
        ORDER BY migration_name
      `);
      expect(migrationsAfter.rows.map((row) => row.migration_name)).toEqual([
        '0000000000000_init',
        '2026121700000_a6_audit_metadata',
        '20261217130000_d5a_outbox_and_processed_events',
      ]);

      const tables = await roundtripPool.query(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_type = 'BASE TABLE'
          AND table_name <> '_prisma_migrations'
      `);
      expect(tables.rows).toHaveLength(22);

      const functions = await roundtripPool.query(`
        SELECT p.proname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'prevent_modification'
      `);
      expect(functions.rows).toHaveLength(1);
    } finally {
      await roundtripPool.end();
      await adminPool.query(`DROP DATABASE ${roundtripDbName}`);
      await adminPool.end();
    }
  });

  it('test_no_stored_balance_columns', async () => {
    const rows = (await dataSource.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'wallets'
        AND column_name ILIKE '%balance%'
    `)) as Array<{ column_name: string }>;

    expect(rows).toHaveLength(0);
  });

  it('test_no_floating_point_money_types', async () => {
    const floatOrMoneyRows = (await dataSource.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND data_type IN ('real', 'double precision', 'money')
    `)) as ColumnTypeRow[];

    expect(floatOrMoneyRows).toHaveLength(0);

    const moneyColumns: Array<[string, string]> = [
      ['ledger_entries', 'amount'],
      ['biller_services', 'min_amount'],
      ['biller_services', 'max_amount'],
      ['payments', 'bill_amount'],
      ['payments', 'fee_amount'],
      ['payments', 'total_amount'],
      ['fee_rules', 'fixed_amount'],
      ['fee_rules', 'min_fee'],
      ['fee_rules', 'tier_threshold'],
      ['fee_rules', 'low_tier_fee'],
      ['fee_rules', 'high_tier_fee'],
      ['promotions', 'fee_override'],
    ];

    const columnRows = (await dataSource.query(`
      SELECT table_name, column_name, data_type, numeric_precision, numeric_scale
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `)) as ColumnTypeRow[];

    const columnMap = new Map(
      columnRows.map((row) => [`${row.table_name}.${row.column_name}`, row]),
    );

    for (const [tableName, columnName] of moneyColumns) {
      const col = columnMap.get(`${tableName}.${columnName}`);
      expect(col).toBeDefined();
      expect(col?.data_type).toBe('numeric');
      expect(col?.numeric_precision).toBe(18);
      expect(col?.numeric_scale).toBe(2);
    }
  });

  it('test_foreign_keys_never_cascade', async () => {
    const fkRows = (await dataSource.query(`
      SELECT constraint_name, delete_rule, update_rule
      FROM information_schema.referential_constraints
      WHERE constraint_schema = 'public'
    `)) as ForeignKeyRow[];

    expect(fkRows.length).toBeGreaterThan(0);
    for (const fk of fkRows) {
      expect(['RESTRICT', 'NO ACTION']).toContain(fk.delete_rule);
      expect(['RESTRICT', 'NO ACTION']).toContain(fk.update_rule);
    }
  });

  it('test_append_only_tables_reject_update_and_delete', async () => {
    try {
      const [account] = (await dataSource.query(
        `INSERT INTO accounts (phone_number, name, role) VALUES ('01000000001', 'Test User', 'CUSTOMER') RETURNING id`,
      )) as Array<{ id: string }>;
      const [biller] = (await dataSource.query(
        `INSERT INTO billers (code, name, protocol, supports_live_inquiry) VALUES ('ELEC', 'ElectroCo', 'REST_JSON', true) RETURNING id`,
      )) as Array<{ id: string }>;
      const [service] = (await dataSource.query(
        `INSERT INTO biller_services (biller_id, code, name, service_type, min_amount, max_amount) VALUES ($1, 'ELEC_BILL', 'Electricity', 'ELECTRICITY', 5.00, 10000.00) RETURNING id`,
        [biller.id],
      )) as Array<{ id: string }>;
      const [wallet] = (await dataSource.query(
        `INSERT INTO wallets (account_id, wallet_type) VALUES ($1, 'CUSTOMER') RETURNING id`,
        [account.id],
      )) as Array<{ id: string }>;
      const [payment] = (await dataSource.query(
        `INSERT INTO payments (reference, idempotency_key, customer_account_id, biller_service_id, bill_amount, fee_amount, total_amount) VALUES ('PAY-APPEND-1', 'idem-append-1', $1, $2, 350.00, 2.50, 352.50) RETURNING id`,
        [account.id, service.id],
      )) as Array<{ id: string }>;
      const [ledgerEntry] = (await dataSource.query(
        `INSERT INTO ledger_entries (wallet_id, payment_id, ledger_account, direction, amount, actor_id, reason) VALUES ($1, $2, 'CUSTOMER_AVAILABLE', 'DEBIT', 352.50, $3, 'Hold funds') RETURNING id`,
        [wallet.id, payment.id, account.id],
      )) as Array<{ id: string }>;
      const [stateHistory] = (await dataSource.query(
        `INSERT INTO payment_state_history (payment_id, from_state, to_state, event) VALUES ($1, NULL, 'Initiated', 'PAYMENT_CREATED') RETURNING id`,
        [payment.id],
      )) as Array<{ id: string }>;
      const [auditRecord] = (await dataSource.query(
        `INSERT INTO audit_records (who, action, reason, related_reference) VALUES ($1, 'LEDGER_HOLD', 'Hold funds', 'PAY-APPEND-1') RETURNING id`,
        [account.id],
      )) as Array<{ id: string }>;

      await expect(
        dataSource.query(`UPDATE ledger_entries SET reason = 'tampered' WHERE id = $1`, [
          ledgerEntry.id,
        ]),
      ).rejects.toThrow(/append-only/);
      await expect(
        dataSource.query(`DELETE FROM ledger_entries WHERE id = $1`, [ledgerEntry.id]),
      ).rejects.toThrow(/append-only/);

      await expect(
        dataSource.query(`UPDATE audit_records SET reason = 'tampered' WHERE id = $1`, [
          auditRecord.id,
        ]),
      ).rejects.toThrow(/append-only/);
      await expect(
        dataSource.query(`DELETE FROM audit_records WHERE id = $1`, [auditRecord.id]),
      ).rejects.toThrow(/append-only/);

      await expect(
        dataSource.query(
          `UPDATE payment_state_history SET event = 'TAMPERED' WHERE id = $1`,
          [stateHistory.id],
        ),
      ).rejects.toThrow(/append-only/);
      await expect(
        dataSource.query(`DELETE FROM payment_state_history WHERE id = $1`, [stateHistory.id]),
      ).rejects.toThrow(/append-only/);
    } finally {
      await truncateAllTables();
    }
  });

  it('test_check_constraints_reject_bad_rows', async () => {
    try {
      const [account] = (await dataSource.query(
        `INSERT INTO accounts (phone_number, name, role) VALUES ('01000000002', 'Constraint User', 'CUSTOMER') RETURNING id`,
      )) as Array<{ id: string }>;
      const [biller] = (await dataSource.query(
        `INSERT INTO billers (code, name, protocol, supports_live_inquiry) VALUES ('AQUA', 'AquaCo', 'SOAP_XML', true) RETURNING id`,
      )) as Array<{ id: string }>;
      const [service] = (await dataSource.query(
        `INSERT INTO biller_services (biller_id, code, name, service_type, min_amount, max_amount) VALUES ($1, 'AQUA_BILL', 'Water', 'WATER', 5.00, 10000.00) RETURNING id`,
        [biller.id],
      )) as Array<{ id: string }>;
      const [wallet] = (await dataSource.query(
        `INSERT INTO wallets (account_id, wallet_type) VALUES ($1, 'CUSTOMER') RETURNING id`,
        [account.id],
      )) as Array<{ id: string }>;
      const [payment] = (await dataSource.query(
        `INSERT INTO payments (reference, idempotency_key, customer_account_id, biller_service_id, bill_amount, fee_amount, total_amount) VALUES ('PAY-CHK-1', 'idem-chk-1', $1, $2, 100.00, 2.50, 102.50) RETURNING id`,
        [account.id, service.id],
      )) as Array<{ id: string }>;

      // 1. total_amount != bill_amount + fee_amount
      await expect(
        dataSource.query(
          `INSERT INTO payments (reference, idempotency_key, customer_account_id, biller_service_id, bill_amount, fee_amount, total_amount) VALUES ('PAY-BAD-TOTAL', 'idem-bad-total', $1, $2, 100.00, 2.50, 105.00)`,
          [account.id, service.id],
        ),
      ).rejects.toThrow();

      // 2. CUSTOMER wallet without account_id
      await expect(
        dataSource.query(
          `INSERT INTO wallets (account_id, wallet_type) VALUES (NULL, 'CUSTOMER')`,
        ),
      ).rejects.toThrow();

      // 3. Duplicate (account_id, idempotency_key)
      await dataSource.query(
        `INSERT INTO idempotency_records (account_id, idempotency_key, payload_hash, expires_at) VALUES ($1, 'dup-key-1', 'hash-1', now() + interval '1 day')`,
        [account.id],
      );
      await expect(
        dataSource.query(
          `INSERT INTO idempotency_records (account_id, idempotency_key, payload_hash, expires_at) VALUES ($1, 'dup-key-1', 'hash-2', now() + interval '1 day')`,
          [account.id],
        ),
      ).rejects.toThrow();

      // 4. Second refund_request for the same payment
      await dataSource.query(
        `INSERT INTO refund_requests (payment_id, requested_by) VALUES ($1, $2)`,
        [payment.id, account.id],
      );
      await expect(
        dataSource.query(
          `INSERT INTO refund_requests (payment_id, requested_by) VALUES ($1, $2)`,
          [payment.id, account.id],
        ),
      ).rejects.toThrow();

      // 5. ledger_entry with amount 0
      await expect(
        dataSource.query(
          `INSERT INTO ledger_entries (wallet_id, payment_id, ledger_account, direction, amount, actor_id, reason) VALUES ($1, $2, 'CUSTOMER_AVAILABLE', 'DEBIT', 0.00, $3, 'Zero amount')`,
          [wallet.id, payment.id, account.id],
        ),
      ).rejects.toThrow();

      await expect(
        dataSource.query(
          `INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason) VALUES ($1, 'UNKNOWN_ACCOUNT', 'DEBIT', 1.00, $2, 'Unknown ledger account')`,
          [wallet.id, account.id],
        ),
      ).rejects.toThrow();

      // 6. TIERED fee_rule without tier_threshold
      await expect(
        dataSource.query(
          `INSERT INTO fee_rules (service_type, fee_type, low_tier_fee, high_tier_fee) VALUES ('INTERNET', 'TIERED', 2.00, 4.00)`,
        ),
      ).rejects.toThrow();

      // 7. Unknown payment status
      await expect(
        dataSource.query(
          `INSERT INTO payments (reference, idempotency_key, customer_account_id, biller_service_id, bill_amount, fee_amount, total_amount, status) VALUES ('PAY-BAD-STATUS', 'idem-bad-status', $1, $2, 50.00, 2.50, 52.50, 'Settled')`,
          [account.id, service.id],
        ),
      ).rejects.toThrow();
    } finally {
      await truncateAllTables();
    }
  });

  it('test_open_vocabularies_accept_new_values', async () => {
    try {
      const [biller] = (await dataSource.query(
        `INSERT INTO billers (code, name, protocol, supports_live_inquiry) VALUES ('GASCO', 'GasCo', 'GRPC_NEW', true) RETURNING id, protocol`,
      )) as Array<{ id: string; protocol: string }>;
      expect(biller.protocol).toBe('GRPC_NEW');

      const [service] = (await dataSource.query(
        `INSERT INTO biller_services (biller_id, code, name, service_type, min_amount, max_amount) VALUES ($1, 'GAS_BILL', 'Gas Bill', 'GAS', 5.00, 10000.00) RETURNING id, service_type`,
        [biller.id],
      )) as Array<{ id: string; service_type: string }>;
      expect(service.service_type).toBe('GAS');
    } finally {
      await truncateAllTables();
    }
  });
});
