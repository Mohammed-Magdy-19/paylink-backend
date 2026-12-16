-- A2 DDL copied from the original PostgreSQL migrations.

CREATE TABLE accounts (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        phone_number VARCHAR(20) NOT NULL,
        name VARCHAR(255) NOT NULL,
        role VARCHAR(64) NOT NULL,
        verification_level VARCHAR(64) NOT NULL DEFAULT 'BASIC',
        status VARCHAR(64) NOT NULL DEFAULT 'ACTIVE',
        blocked_until TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_accounts PRIMARY KEY (id),
        CONSTRAINT uq_accounts_phone_number UNIQUE (phone_number),
        CONSTRAINT ck_accounts_role CHECK (role IN ('CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT')),
        CONSTRAINT ck_accounts_verification_level CHECK (verification_level IN ('BASIC', 'VERIFIED')),
        CONSTRAINT ck_accounts_status CHECK (status IN ('ACTIVE', 'BLOCKED'))
      );

CREATE TABLE billers (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        code VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        protocol VARCHAR(64) NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT true,
        supports_live_inquiry BOOLEAN NOT NULL,
        CONSTRAINT pk_billers PRIMARY KEY (id),
        CONSTRAINT uq_billers_code UNIQUE (code)
      );

CREATE TABLE notification_templates (
        code VARCHAR(64) NOT NULL,
        channel VARCHAR(64) NOT NULL,
        body_template TEXT NOT NULL,
        CONSTRAINT pk_notification_templates PRIMARY KEY (code)
      );

CREATE TABLE config_entries (
        "key" VARCHAR(64) NOT NULL,
        value TEXT NOT NULL,
        value_type VARCHAR(64) NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_by VARCHAR(64) NOT NULL,
        CONSTRAINT pk_config_entries PRIMARY KEY ("key")
      );

CREATE TABLE audit_records (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        who VARCHAR(64) NOT NULL,
        when_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
        action VARCHAR(64) NOT NULL,
        reason TEXT NOT NULL,
        related_reference VARCHAR(64) NOT NULL,
        before_value TEXT NULL,
        after_value TEXT NULL,
        CONSTRAINT pk_audit_records PRIMARY KEY (id)
      );

CREATE TABLE fee_rules (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        service_type VARCHAR(64) NOT NULL,
        fee_type VARCHAR(64) NOT NULL,
        fixed_amount NUMERIC(18,2) NULL,
        percentage_rate NUMERIC(8,6) NULL,
        min_fee NUMERIC(18,2) NULL,
        tier_threshold NUMERIC(18,2) NULL,
        low_tier_fee NUMERIC(18,2) NULL,
        high_tier_fee NUMERIC(18,2) NULL,
        CONSTRAINT pk_fee_rules PRIMARY KEY (id),
        CONSTRAINT ck_fee_rules_fee_type CHECK (fee_type IN ('FIXED', 'PERCENTAGE', 'TIERED')),
        CONSTRAINT ck_fee_rules_fixed_amount CHECK (fixed_amount IS NULL OR fixed_amount >= 0),
        CONSTRAINT ck_fee_rules_percentage_rate CHECK (percentage_rate IS NULL OR (percentage_rate >= 0 AND percentage_rate <= 1)),
        CONSTRAINT ck_fee_rules_min_fee CHECK (min_fee IS NULL OR min_fee >= 0),
        CONSTRAINT ck_fee_rules_tier_threshold CHECK (tier_threshold IS NULL OR tier_threshold >= 0),
        CONSTRAINT ck_fee_rules_low_tier_fee CHECK (low_tier_fee IS NULL OR low_tier_fee >= 0),
        CONSTRAINT ck_fee_rules_high_tier_fee CHECK (high_tier_fee IS NULL OR high_tier_fee >= 0),
        CONSTRAINT ck_fee_rules_shape CHECK (
          (fee_type = 'FIXED' AND fixed_amount IS NOT NULL)
          OR (fee_type = 'PERCENTAGE' AND percentage_rate IS NOT NULL)
          OR (
            fee_type = 'TIERED'
            AND tier_threshold IS NOT NULL
            AND low_tier_fee IS NOT NULL
            AND high_tier_fee IS NOT NULL
          )
        )
      );

CREATE TABLE wallets (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        account_id UUID NULL,
        biller_id UUID NULL,
        wallet_type VARCHAR(64) NOT NULL,
        currency VARCHAR(3) NOT NULL DEFAULT 'EGP',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_wallets PRIMARY KEY (id),
        CONSTRAINT fk_wallets_account_id FOREIGN KEY (account_id)
          REFERENCES accounts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_wallets_biller_id FOREIGN KEY (biller_id)
          REFERENCES billers (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_wallets_wallet_type CHECK (wallet_type IN ('CUSTOMER', 'AGENT', 'SYSTEM')),
        CONSTRAINT ck_wallets_currency CHECK (currency = 'EGP'),
        CONSTRAINT ck_wallets_owner CHECK (wallet_type = 'SYSTEM' OR account_id IS NOT NULL),
        CONSTRAINT ck_wallets_biller_system CHECK (biller_id IS NULL OR wallet_type = 'SYSTEM')
      );

CREATE TABLE biller_services (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        code VARCHAR(64) NOT NULL,
        name VARCHAR(255) NOT NULL,
        service_type VARCHAR(64) NOT NULL,
        min_amount NUMERIC(18,2) NOT NULL,
        max_amount NUMERIC(18,2) NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT true,
        CONSTRAINT pk_biller_services PRIMARY KEY (id),
        CONSTRAINT fk_biller_services_biller_id FOREIGN KEY (biller_id)
          REFERENCES billers (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT uq_biller_services_code UNIQUE (code),
        CONSTRAINT ck_biller_services_amount_range CHECK (min_amount >= 0 AND max_amount >= min_amount)
      );

CREATE TABLE biller_fields (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        biller_service_id UUID NOT NULL,
        field_name VARCHAR(64) NOT NULL,
        field_type VARCHAR(64) NOT NULL,
        required BOOLEAN NOT NULL DEFAULT true,
        validation_pattern TEXT NULL,
        CONSTRAINT pk_biller_fields PRIMARY KEY (id),
        CONSTRAINT fk_biller_fields_biller_service_id FOREIGN KEY (biller_service_id)
          REFERENCES biller_services (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT uq_biller_fields_service_name UNIQUE (biller_service_id, field_name)
      );

CREATE TABLE promotions (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        fee_override NUMERIC(18,2) NOT NULL DEFAULT 0.00,
        starts_at TIMESTAMPTZ NOT NULL,
        ends_at TIMESTAMPTZ NOT NULL,
        active BOOLEAN NOT NULL DEFAULT true,
        CONSTRAINT pk_promotions PRIMARY KEY (id),
        CONSTRAINT fk_promotions_biller_id FOREIGN KEY (biller_id)
          REFERENCES billers (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_promotions_fee_override CHECK (fee_override >= 0),
        CONSTRAINT ck_promotions_period CHECK (ends_at > starts_at)
      );

CREATE TABLE settlement_files (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        biller_id UUID NOT NULL,
        settlement_date DATE NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_settlement_files PRIMARY KEY (id),
        CONSTRAINT fk_settlement_files_biller_id FOREIGN KEY (biller_id)
          REFERENCES billers (id) ON DELETE RESTRICT ON UPDATE RESTRICT
      );

CREATE TABLE payments (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        reference VARCHAR(64) NOT NULL,
        idempotency_key VARCHAR(64) NOT NULL,
        customer_account_id UUID NOT NULL,
        agent_account_id UUID NULL,
        biller_service_id UUID NOT NULL,
        bill_amount NUMERIC(18,2) NOT NULL,
        fee_amount NUMERIC(18,2) NOT NULL,
        total_amount NUMERIC(18,2) NOT NULL,
        status VARCHAR(64) NOT NULL DEFAULT 'Initiated',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_payments PRIMARY KEY (id),
        CONSTRAINT uq_payments_reference UNIQUE (reference),
        CONSTRAINT fk_payments_customer_account_id FOREIGN KEY (customer_account_id)
          REFERENCES accounts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_payments_agent_account_id FOREIGN KEY (agent_account_id)
          REFERENCES accounts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_payments_biller_service_id FOREIGN KEY (biller_service_id)
          REFERENCES biller_services (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_payments_bill_amount CHECK (bill_amount > 0),
        CONSTRAINT ck_payments_fee_amount CHECK (fee_amount >= 0),
        CONSTRAINT ck_payments_total CHECK (total_amount = bill_amount + fee_amount),
        CONSTRAINT ck_payments_status CHECK (
          status IN (
            'Initiated',
            'FundsHeld',
            'SentToBiller',
            'Completed',
            'Failed',
            'Unknown',
            'Refunded',
            'Rejected'
          )
        )
      );

CREATE TABLE ledger_entries (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        wallet_id UUID NOT NULL,
        payment_id UUID NULL,
        ledger_account VARCHAR(64) NOT NULL,
        direction VARCHAR(64) NOT NULL,
        amount NUMERIC(18,2) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        actor_id VARCHAR(64) NOT NULL,
        reason TEXT NOT NULL,
        CONSTRAINT pk_ledger_entries PRIMARY KEY (id),
        CONSTRAINT fk_ledger_entries_wallet_id FOREIGN KEY (wallet_id)
          REFERENCES wallets (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_ledger_entries_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_ledger_entries_ledger_account CHECK (
          ledger_account IN (
            'CUSTOMER_AVAILABLE',
            'CUSTOMER_HELD',
            'BILLER_PAYABLE',
            'PAYLINK_FEE_INCOME',
            'AGENT_WALLET',
            'COMMISSION_EXPENSE'
          )
        ),
        CONSTRAINT ck_ledger_entries_direction CHECK (direction IN ('DEBIT', 'CREDIT')),
        CONSTRAINT ck_ledger_entries_amount CHECK (amount > 0)
      );

CREATE TABLE payment_state_history (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        from_state VARCHAR(64) NULL,
        to_state VARCHAR(64) NOT NULL,
        event VARCHAR(64) NOT NULL,
        reason TEXT NULL,
        changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_payment_state_history PRIMARY KEY (id),
        CONSTRAINT fk_payment_state_history_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_payment_state_history_from_state CHECK (
          from_state IS NULL
          OR from_state IN (
            'Initiated',
            'FundsHeld',
            'SentToBiller',
            'Completed',
            'Failed',
            'Unknown',
            'Refunded',
            'Rejected'
          )
        ),
        CONSTRAINT ck_payment_state_history_to_state CHECK (
          to_state IN (
            'Initiated',
            'FundsHeld',
            'SentToBiller',
            'Completed',
            'Failed',
            'Unknown',
            'Refunded',
            'Rejected'
          )
        )
      );

CREATE TABLE idempotency_records (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        account_id UUID NOT NULL,
        idempotency_key VARCHAR(64) NOT NULL,
        payload_hash VARCHAR(128) NOT NULL,
        payment_id UUID NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        CONSTRAINT pk_idempotency_records PRIMARY KEY (id),
        CONSTRAINT fk_idempotency_records_account_id FOREIGN KEY (account_id)
          REFERENCES accounts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_idempotency_records_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT uq_idempotency_records_account_key UNIQUE (account_id, idempotency_key),
        CONSTRAINT ck_idempotency_records_expires_at CHECK (expires_at > created_at)
      );

CREATE TABLE refund_requests (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        requested_by UUID NOT NULL,
        status VARCHAR(64) NOT NULL DEFAULT 'PENDING',
        reviewed_by UUID NULL,
        reason TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_refund_requests PRIMARY KEY (id),
        CONSTRAINT fk_refund_requests_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT uq_refund_requests_payment UNIQUE (payment_id),
        CONSTRAINT fk_refund_requests_requested_by FOREIGN KEY (requested_by)
          REFERENCES accounts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_refund_requests_reviewed_by FOREIGN KEY (reviewed_by)
          REFERENCES accounts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_refund_requests_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
        CONSTRAINT ck_refund_requests_reviewer CHECK (status = 'PENDING' OR reviewed_by IS NOT NULL)
      );

CREATE TABLE biller_callbacks (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        biller_reference VARCHAR(128) NOT NULL,
        external_status VARCHAR(64) NOT NULL,
        payload_hash VARCHAR(128) NOT NULL,
        received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        processed BOOLEAN NOT NULL DEFAULT false,
        CONSTRAINT pk_biller_callbacks PRIMARY KEY (id),
        CONSTRAINT fk_biller_callbacks_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT
      );

CREATE TABLE retry_attempts (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        attempt_number INTEGER NOT NULL,
        scheduled_at TIMESTAMPTZ NOT NULL,
        executed_at TIMESTAMPTZ NULL,
        outcome VARCHAR(64) NULL,
        CONSTRAINT pk_retry_attempts PRIMARY KEY (id),
        CONSTRAINT fk_retry_attempts_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_retry_attempts_attempt_number CHECK (attempt_number >= 1),
        CONSTRAINT uq_retry_attempts_payment_attempt UNIQUE (payment_id, attempt_number)
      );

CREATE TABLE notifications (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        payment_id UUID NOT NULL,
        template_code VARCHAR(64) NOT NULL,
        channel VARCHAR(64) NOT NULL,
        recipient VARCHAR(255) NOT NULL,
        status VARCHAR(64) NOT NULL DEFAULT 'PENDING',
        retry_count INTEGER NOT NULL DEFAULT 0,
        sent_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT pk_notifications PRIMARY KEY (id),
        CONSTRAINT fk_notifications_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_notifications_template_code FOREIGN KEY (template_code)
          REFERENCES notification_templates (code) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_notifications_status CHECK (status IN ('PENDING', 'SENT', 'UNDELIVERED')),
        CONSTRAINT ck_notifications_retry_count CHECK (retry_count >= 0)
      );

CREATE TABLE reconciliation_items (
        id UUID NOT NULL DEFAULT gen_random_uuid(),
        settlement_file_id UUID NOT NULL,
        payment_id UUID NULL,
        external_reference VARCHAR(128) NOT NULL,
        match_status VARCHAR(64) NOT NULL,
        resolution_note TEXT NULL,
        CONSTRAINT pk_reconciliation_items PRIMARY KEY (id),
        CONSTRAINT fk_reconciliation_items_settlement_file_id FOREIGN KEY (settlement_file_id)
          REFERENCES settlement_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT fk_reconciliation_items_payment_id FOREIGN KEY (payment_id)
          REFERENCES payments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
        CONSTRAINT ck_reconciliation_items_match_status CHECK (
          match_status IN ('MATCHED', 'MISMATCH', 'MISSING_IN_FILE', 'MISSING_IN_PAYLINK')
        )
      );

CREATE INDEX ix_payments_customer_created_at
        ON payments (customer_account_id, created_at);

CREATE INDEX ix_ledger_entries_wallet_created_at
        ON ledger_entries (wallet_id, created_at);

CREATE INDEX ix_ledger_entries_payment
        ON ledger_entries (payment_id)
        WHERE payment_id IS NOT NULL;

CREATE INDEX ix_payment_state_history_payment_changed
        ON payment_state_history (payment_id, changed_at);

CREATE INDEX ix_payments_service_created
        ON payments (biller_service_id, created_at);

CREATE INDEX ix_payments_agent_created
        ON payments (agent_account_id, created_at)
        WHERE agent_account_id IS NOT NULL;

CREATE INDEX ix_payments_unknown
        ON payments (created_at)
        WHERE status = 'Unknown';

CREATE INDEX ix_wallets_account
        ON wallets (account_id);

CREATE INDEX ix_wallets_biller
        ON wallets (biller_id)
        WHERE biller_id IS NOT NULL;

CREATE INDEX ix_biller_services_biller
        ON biller_services (biller_id);

CREATE INDEX ix_promotions_biller_period
        ON promotions (biller_id, starts_at, ends_at);

CREATE INDEX ix_notifications_payment
        ON notifications (payment_id);

CREATE INDEX ix_notifications_open
        ON notifications (status, created_at)
        WHERE status IN ('PENDING', 'UNDELIVERED');

CREATE INDEX ix_retry_attempts_due
        ON retry_attempts (scheduled_at)
        WHERE executed_at IS NULL;

CREATE INDEX ix_biller_callbacks_payment_received
        ON biller_callbacks (payment_id, received_at);

CREATE INDEX ix_settlement_files_biller_date
        ON settlement_files (biller_id, settlement_date);

CREATE INDEX ix_reconciliation_items_file
        ON reconciliation_items (settlement_file_id);

CREATE INDEX ix_refund_requests_pending
        ON refund_requests (created_at)
        WHERE status = 'PENDING';

CREATE INDEX ix_audit_records_related_reference
        ON audit_records (related_reference);

CREATE INDEX ix_audit_records_when
        ON audit_records (when_utc);

CREATE OR REPLACE FUNCTION prevent_modification()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'Table % is append-only; % operations are not allowed', TG_TABLE_NAME, TG_OP;
      END;
      $$;

CREATE TRIGGER tr_ledger_entries_append_only
      BEFORE UPDATE OR DELETE ON ledger_entries
      FOR EACH ROW
      EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER tr_audit_records_append_only
      BEFORE UPDATE OR DELETE ON audit_records
      FOR EACH ROW
      EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER tr_payment_state_history_append_only
      BEFORE UPDATE OR DELETE ON payment_state_history
      FOR EACH ROW
      EXECUTE FUNCTION prevent_modification();

-- Global SYSTEM wallet used as the card top-up funding source.
INSERT INTO wallets (wallet_type) VALUES ('SYSTEM');
