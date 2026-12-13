import { BillerSwitches } from '../../src/mock-billers';

describe('BillerSwitches', () => {
  it('test_mock_switches_default_to_normal_and_instant', () => {
    const switches = BillerSwitches.fromEnv({});

    expect(switches.snapshot()).toEqual({
      delayMs: 0,
      mode: 'NORMAL',
      errorCode: null,
      duplicateCallback: false,
      autoCallback: true,
    });
  });

  it('test_mock_switches_read_defaults_from_environment', () => {
    const switches = BillerSwitches.fromEnv({
      MOCK_DELAY_MS: '250',
      MOCK_MODE: 'ERROR',
      MOCK_ERROR_CODE: 'AQ-OVERPAY',
      MOCK_DUPLICATE_CALLBACK: 'true',
      MOCK_AUTO_CALLBACK: 'false',
    });

    expect(switches.snapshot()).toEqual({
      delayMs: 250,
      mode: 'ERROR',
      errorCode: 'AQ-OVERPAY',
      duplicateCallback: true,
      autoCallback: false,
    });
  });

  it.each([
    ['MOCK_DELAY_MS', '-1'],
    ['MOCK_DELAY_MS', 'abc'],
    ['MOCK_DELAY_MS', '1.5'],
    ['MOCK_MODE', 'SLOW'],
    ['MOCK_DUPLICATE_CALLBACK', 'yes'],
    ['MOCK_AUTO_CALLBACK', '1'],
  ])('test_mock_switches_reject_invalid_environment %s=%s', (key, value) => {
    expect(() => BillerSwitches.fromEnv({ [key]: value })).toThrow(key);
  });

  it('test_mock_switches_update_changes_only_given_fields', () => {
    const switches = BillerSwitches.fromEnv({});

    switches.update({ delayMs: 500 });
    switches.update({ mode: 'DOWN' });

    expect(switches.snapshot()).toEqual({
      delayMs: 500,
      mode: 'DOWN',
      errorCode: null,
      duplicateCallback: false,
      autoCallback: true,
    });
  });

  it('test_mock_switches_update_can_clear_the_error_code_with_null', () => {
    const switches = BillerSwitches.fromEnv({ MOCK_ERROR_CODE: 'EL_ALREADY_PAID' });

    switches.update({ errorCode: null });

    expect(switches.snapshot().errorCode).toBeNull();
  });

  it('test_mock_switches_reset_restores_environment_defaults', () => {
    const switches = BillerSwitches.fromEnv({ MOCK_DELAY_MS: '100' });
    switches.update({ delayMs: 9000, mode: 'ERROR', duplicateCallback: true });

    const afterReset = switches.reset();

    expect(afterReset).toEqual({
      delayMs: 100,
      mode: 'NORMAL',
      errorCode: null,
      duplicateCallback: false,
      autoCallback: true,
    });
    expect(switches.snapshot()).toEqual(afterReset);
  });

  it('test_mock_switches_snapshot_is_a_copy', () => {
    const switches = BillerSwitches.fromEnv({});
    const copy = switches.snapshot();

    copy.delayMs = 99999;

    expect(switches.snapshot().delayMs).toBe(0);
  });
});
