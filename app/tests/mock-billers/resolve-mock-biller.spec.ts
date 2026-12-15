import {
  AquaCoMockModule,
  ElectroCoMockModule,
  TopUpNetMockModule,
  resolveMockBiller,
} from '../../src/mock-billers';

describe('resolveMockBiller (container entry point settings)', () => {
  it.each([
    ['electroco', ElectroCoMockModule, 4001],
    ['aquaco', AquaCoMockModule, 4002],
    ['topupnet', TopUpNetMockModule, 4003],
  ])(
    'test_mock_entry_picks_the_module_and_default_port_for_%s',
    (code, moduleClass, port) => {
      expect(resolveMockBiller({ MOCK_BILLER: code })).toEqual({
        code,
        module: moduleClass,
        port,
      });
    },
  );

  it('test_mock_entry_port_can_be_overridden_with_PORT', () => {
    expect(resolveMockBiller({ MOCK_BILLER: 'aquaco', PORT: '9100' }).port).toBe(9100);
  });

  it('test_mock_entry_requires_MOCK_BILLER', () => {
    expect(() => resolveMockBiller({})).toThrow(
      'MOCK_BILLER must be one of electroco, aquaco, topupnet',
    );
  });

  it.each(['ElectroCo', 'netco', '', ' aquaco'])(
    'test_mock_entry_rejects_the_unknown_biller_%j',
    (value) => {
      expect(() => resolveMockBiller({ MOCK_BILLER: value })).toThrow('MOCK_BILLER');
    },
  );

  it.each(['abc', '0', '-1', '65536', '80.5', ''])(
    'test_mock_entry_rejects_the_invalid_port_%j',
    (port) => {
      expect(() => resolveMockBiller({ MOCK_BILLER: 'electroco', PORT: port })).toThrow('PORT');
    },
  );
});
