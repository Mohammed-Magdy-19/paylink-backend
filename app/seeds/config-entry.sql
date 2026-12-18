-- move into the A2 migration or seed step once A2 is merged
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

-- promotion.start_date and promotion.end_date are allow-listed but intentionally have no active values.
