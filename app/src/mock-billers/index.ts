// Public entry of the mock billers (ADR-005). They are an external system for
// the application: nothing under src/modules or src/shared may import from here.
export { AquaCoMockModule } from './aquaco/aquaco-mock.module';
export { configureMockApp } from './configure-mock-app';
export { ElectroCoMockModule } from './electroco/electroco-mock.module';
export { MOCK_BILLER_CODES, MockBillerCode, isMockBillerCode } from './mock-biller-code';
export { MockCoreModule } from './mock-core.module';
export { MockBillerRuntime, resolveMockBiller } from './resolve-mock-biller';
export {
  BILLER_MODES,
  BillerMode,
  BillerSwitches,
  DEFAULT_SWITCH_VALUES,
  SwitchUpdate,
  SwitchValues,
} from './switches/biller-switches';
export { FailureSwitchMiddleware } from './switches/failure-switch.middleware';
export { TopUpNetMockModule } from './topupnet/topupnet-mock.module';
