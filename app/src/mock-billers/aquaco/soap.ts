import { XMLBuilder, XMLParser } from 'fast-xml-parser';

const SOAP_NAMESPACE = 'http://schemas.xmlsoap.org/soap/envelope/';
const AQUACO_NAMESPACE = 'http://aquaco.mock/water';

// parseTagValue false keeps every element value as text, so "120.00" is never
// turned into the number 120 (money rule: exact decimal text, never a float).
const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });
const builder = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@_' });

export interface SoapRequest {
  // The request element name without its "Request" suffix, e.g. "PayWaterBill".
  operation: string;
  fields: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Returns null when the body is not a well-formed SOAP envelope holding one
// "<Operation>Request" element. The XML is validated before it is read.
export function parseSoapRequest(raw: unknown): SoapRequest | null {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return null;
  }

  let document: unknown;
  try {
    document = parser.parse(raw, true);
  } catch {
    return null;
  }

  const envelope = isRecord(document) ? document['Envelope'] : undefined;
  const body = isRecord(envelope) ? envelope['Body'] : undefined;
  if (!isRecord(body)) {
    return null;
  }

  const entry = Object.entries(body).find(([name]) => name.endsWith('Request'));
  if (!entry) {
    return null;
  }
  const [name, content] = entry;
  return {
    operation: name.slice(0, -'Request'.length),
    fields: isRecord(content) ? content : {},
  };
}

function envelope(body: Record<string, unknown>): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    builder.build({
      'soapenv:Envelope': {
        '@_xmlns:soapenv': SOAP_NAMESPACE,
        '@_xmlns:aq': AQUACO_NAMESPACE,
        'soapenv:Body': body,
      },
    })
  );
}

function withPrefix(fields: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [`aq:${name}`, value]));
}

// Values are escaped by the builder, so echoed request text cannot break the XML.
export function soapResponse(operation: string, fields: Record<string, string>): string {
  return envelope({ [`aq:${operation}Response`]: withPrefix(fields) });
}

export function soapFault(
  faultCode: 'Client' | 'Server',
  errorCode: string,
  errorDetail: string,
): string {
  return envelope({
    'soapenv:Fault': {
      faultcode: `soapenv:${faultCode}`,
      faultstring: errorDetail,
      detail: withPrefix({ ErrorCode: errorCode, ErrorDetail: errorDetail }),
    },
  });
}
