-- Idempotent seed for PayLink runtime (config_entries, billers, services, fields, wallets, templates, demo accounts).
-- Safe to run repeatedly on startup via `npx prisma db execute --file prisma/seed.sql`.

INSERT INTO config_entries (key, value, value_type, updated_at, updated_by)
VALUES
  ('payment.single.min', '5.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('payment.single.max', '10000.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('payment.daily.basic', '5000.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('payment.daily.verified', '30000.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('fee.fixed', '2.50', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('fee.mobile.rate', '0.015', 'rate', CURRENT_TIMESTAMP, 'seed'),
  ('fee.mobile.minimum', '1.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('fee.internet.threshold', '200.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('fee.internet.low', '2.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('fee.internet.high', '4.00', 'money', CURRENT_TIMESTAMP, 'seed'),
  ('commission.agent.rate', '0.40', 'rate', CURRENT_TIMESTAMP, 'seed'),
  ('velocity.max_attempts', '5', 'integer', CURRENT_TIMESTAMP, 'seed'),
  ('velocity.window', '60', 'duration', CURRENT_TIMESTAMP, 'seed'),
  ('velocity.block', '600', 'duration', CURRENT_TIMESTAMP, 'seed'),
  ('biller.timeout', '10', 'duration', CURRENT_TIMESTAMP, 'seed'),
  ('biller.retry.first', '1', 'duration', CURRENT_TIMESTAMP, 'seed'),
  ('biller.retry.second', '5', 'duration', CURRENT_TIMESTAMP, 'seed'),
  ('biller.retry.third', '15', 'duration', CURRENT_TIMESTAMP, 'seed'),
  ('notification.retries', '3', 'integer', CURRENT_TIMESTAMP, 'seed'),
  ('idempotency.ttl', '24', 'duration', CURRENT_TIMESTAMP, 'seed')
ON CONFLICT (key) DO NOTHING;

INSERT INTO billers (code, name, protocol, enabled, supports_live_inquiry)
VALUES
  ('ELECTROCO', 'ElectroCo Electricity', 'JSON_REST', true, true),
  ('AQUACO', 'AquaCo Water', 'XML_REST', true, true),
  ('TOPUPNET', 'TopUpNet Mobile', 'ASYNC_CALLBACK', true, false),
  ('NETCO', 'NetCo Internet', 'BATCH_CSV', true, false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO biller_services (biller_id, code, name, service_type, min_amount, max_amount, enabled)
SELECT b.id, v.service_code, v.service_name, v.service_type, v.min_amount, v.max_amount, true
FROM (
  VALUES
    ('ELECTROCO', 'ELECTROCO_BILL', 'Electricity Postpaid Bill', 'ELECTRICITY', 5.00, 10000.00),
    ('AQUACO', 'AQUACO_BILL', 'Water Monthly Bill', 'WATER', 5.00, 10000.00),
    ('TOPUPNET', 'TOPUPNET_PREPAID', 'Mobile Prepaid Top-Up', 'MOBILE', 5.00, 2000.00),
    ('NETCO', 'NETCO_ADSL', 'Home Internet Subscription', 'INTERNET', 50.00, 5000.00)
) AS v(biller_code, service_code, service_name, service_type, min_amount, max_amount)
JOIN billers b ON b.code = v.biller_code
ON CONFLICT (code) DO NOTHING;

INSERT INTO biller_fields (biller_service_id, field_name, field_type, required, validation_pattern)
SELECT s.id, v.field_name, v.field_type, true, v.validation_pattern
FROM (
  VALUES
    ('ELECTROCO_BILL', 'meter_number', 'string', '^[0-9]{8,14}$'),
    ('AQUACO_BILL', 'subscription_number', 'string', '^[A-Za-z0-9-]{6,20}$'),
    ('TOPUPNET_PREPAID', 'phone_number', 'string', '^01[0125][0-9]{8}$'),
    ('NETCO_ADSL', 'line_number', 'string', '^[0-9]{8,12}$')
) AS v(service_code, field_name, field_type, validation_pattern)
JOIN biller_services s ON s.code = v.service_code
ON CONFLICT (biller_service_id, field_name) DO NOTHING;

INSERT INTO wallets (biller_id, wallet_type, currency)
SELECT b.id, 'BILLER_PAYABLE', 'EGP'
FROM billers b
WHERE NOT EXISTS (
  SELECT 1 FROM wallets w WHERE w.biller_id = b.id AND w.wallet_type = 'BILLER_PAYABLE'
);

INSERT INTO wallets (wallet_type, currency)
SELECT 'SYSTEM', 'EGP'
WHERE NOT EXISTS (
  SELECT 1 FROM wallets w WHERE w.wallet_type = 'SYSTEM' AND w.account_id IS NULL AND w.biller_id IS NULL
);

INSERT INTO notification_templates (code, channel, body_template)
VALUES
  ('PAYMENT_COMPLETED_SMS', 'SMS', 'PayLink: Payment {{reference}} of {{amount}} EGP completed.'),
  ('PAYMENT_COMPLETED_PUSH', 'PUSH', 'Payment {{reference}} ({{amount}} EGP) succeeded.'),
  ('PAYMENT_FAILED_SMS', 'SMS', 'PayLink: Payment {{reference}} of {{amount}} EGP failed ({{reason}}).'),
  ('PAYMENT_FAILED_PUSH', 'PUSH', 'Payment {{reference}} ({{amount}} EGP) failed: {{reason}}.')
ON CONFLICT (code) DO NOTHING;

INSERT INTO accounts (phone_number, name, role, verification_level, status)
VALUES
  ('+201000000001', 'Demo Customer', 'CUSTOMER', 'VERIFIED', 'ACTIVE'),
  ('+201000000002', 'Demo Agent', 'AGENT', 'VERIFIED', 'ACTIVE')
ON CONFLICT (phone_number) DO NOTHING;

INSERT INTO wallets (account_id, wallet_type, currency)
SELECT a.id, CASE WHEN a.role = 'AGENT' THEN 'AGENT' ELSE 'CUSTOMER' END, 'EGP'
FROM accounts a
WHERE a.phone_number IN ('+201000000001', '+201000000002')
  AND NOT EXISTS (
    SELECT 1 FROM wallets w WHERE w.account_id = a.id
  );

INSERT INTO ledger_entries (wallet_id, ledger_account, direction, amount, actor_id, reason)
SELECT w.id,
       CASE WHEN a.role = 'AGENT' THEN 'AGENT_WALLET' ELSE 'CUSTOMER_AVAILABLE' END,
       'CREDIT',
       10000.00,
       'seed',
       'Initial demo funding'
FROM wallets w
JOIN accounts a ON a.id = w.account_id
WHERE a.phone_number IN ('+201000000001', '+201000000002')
  AND NOT EXISTS (
    SELECT 1 FROM ledger_entries le WHERE le.wallet_id = w.id
  );
