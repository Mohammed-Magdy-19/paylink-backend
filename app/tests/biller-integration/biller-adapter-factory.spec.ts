import { ErrorCode } from '../../src/shared';
import { BillerError } from '../../src/modules/biller-integration/domain/biller-error';
import { RegistryBillerAdapterFactory } from '../../src/modules/biller-integration/application/registry-biller-adapter-factory';
import { capture } from '../shared/test-outcome';
import { stubAdapter } from './stub-biller-adapter';

describe('RegistryBillerAdapterFactory', () => {
  it('test_factory_resolves_the_adapter_registered_for_a_biller_code', () => {
    const electro = stubAdapter('ELECTROCO');
    const aqua = stubAdapter('AQUACO');
    const factory = new RegistryBillerAdapterFactory([electro, aqua]);

    expect(capture(() => factory.resolve('ELECTROCO'))).toEqual({
      kind: 'value',
      value: electro,
    });
    expect(capture(() => factory.resolve('AQUACO'))).toEqual({
      kind: 'value',
      value: aqua,
    });
  });

  it('test_factory_returns_the_same_instance_on_every_resolve', () => {
    const electro = stubAdapter('ELECTROCO');
    const factory = new RegistryBillerAdapterFactory([electro]);

    const first = capture(() => factory.resolve('ELECTROCO'));
    const second = capture(() => factory.resolve('ELECTROCO'));

    expect(first.kind).toBe('value');
    expect(second.kind).toBe('value');
    if (first.kind === 'value' && second.kind === 'value') {
      expect(first.value).toBe(second.value);
    }
  });

  it('test_factory_unknown_biller_code_is_biller_unavailable', () => {
    const factory = new RegistryBillerAdapterFactory([
      stubAdapter('ELECTROCO'),
    ]);

    const outcome = capture(() => factory.resolve('NOSUCHBILLER'));

    expect(outcome.kind).toBe('error');
    if (outcome.kind === 'error') {
      expect(outcome.error).toBeInstanceOf(BillerError);
      const error = outcome.error as BillerError;
      expect(error.code).toBe(ErrorCode.BILLER_UNAVAILABLE);
      expect(error.billerCode).toBe('NOSUCHBILLER');
      expect(error.operation).toBe('resolve');
    }
  });

  it('test_factory_with_no_adapters_resolves_nothing', () => {
    const factory = new RegistryBillerAdapterFactory([]);

    const outcome = capture(() => factory.resolve('ELECTROCO'));

    expect(outcome.kind).toBe('error');
    if (outcome.kind === 'error') {
      expect((outcome.error as BillerError).code).toBe(
        ErrorCode.BILLER_UNAVAILABLE,
      );
    }
  });

  it('test_factory_is_case_sensitive_so_a_wrong_case_code_is_unknown', () => {
    const factory = new RegistryBillerAdapterFactory([
      stubAdapter('ELECTROCO'),
    ]);

    const outcome = capture(() => factory.resolve('electroco'));

    expect(outcome.kind).toBe('error');
  });

  it('test_factory_rejects_two_adapters_with_the_same_biller_code', () => {
    const outcome = capture(
      () =>
        new RegistryBillerAdapterFactory([
          stubAdapter('ELECTROCO'),
          stubAdapter('ELECTROCO'),
        ]),
    );

    expect(outcome.kind).toBe('error');
    if (outcome.kind === 'error') {
      expect(outcome.error).toBeInstanceOf(Error);
      expect((outcome.error as Error).message).toContain('ELECTROCO');
    }
  });

  it.each(['', '   '])(
    'test_factory_rejects_an_adapter_with_an_empty_biller_code (%p)',
    (code) => {
      const outcome = capture(
        () => new RegistryBillerAdapterFactory([stubAdapter(code)]),
      );

      expect(outcome.kind).toBe('error');
    },
  );

  it('test_factory_does_not_see_adapters_added_after_construction', () => {
    const adapters = [stubAdapter('ELECTROCO')];
    const factory = new RegistryBillerAdapterFactory(adapters);
    adapters.push(stubAdapter('AQUACO'));

    const outcome = capture(() => factory.resolve('AQUACO'));

    expect(outcome.kind).toBe('error');
  });
});
