import { AxiosError, AxiosResponse } from 'axios';
import { classifyTransportFailure } from '../../src/modules/biller-integration/infrastructure/http/transport-failure';

function networkError(code: string): AxiosError {
  return new AxiosError(`network ${code}`, code);
}

function httpError(status: number): AxiosError {
  const response = { status, data: '', headers: {}, statusText: '' } as AxiosResponse;
  return new AxiosError(`http ${status}`, 'ERR_BAD_RESPONSE', undefined, undefined, response);
}

describe('classifyTransportFailure (Q43)', () => {
  it.each(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'])(
    'test_transport_failure_%s_means_the_request_was_not_accepted',
    (code) => {
      expect(classifyTransportFailure(networkError(code))).toBe('NOT_ACCEPTED');
    },
  );

  it('test_transport_failure_http_503_means_the_request_was_not_accepted', () => {
    expect(classifyTransportFailure(httpError(503))).toBe('NOT_ACCEPTED');
  });

  it.each(['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ERR_NETWORK'])(
    'test_transport_failure_%s_may_have_reached_the_biller',
    (code) => {
      expect(classifyTransportFailure(networkError(code))).toBe('MAYBE_ACCEPTED');
    },
  );

  it.each([500, 502, 504])(
    'test_transport_failure_http_%s_may_have_reached_the_biller',
    (status) => {
      expect(classifyTransportFailure(httpError(status))).toBe('MAYBE_ACCEPTED');
    },
  );

  it('test_transport_failure_unknown_error_is_treated_as_possibly_accepted', () => {
    expect(classifyTransportFailure(new Error('boom'))).toBe('MAYBE_ACCEPTED');
    expect(classifyTransportFailure('boom')).toBe('MAYBE_ACCEPTED');
  });
});
