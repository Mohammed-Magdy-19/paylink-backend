import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { isRecord } from '../http/wire';

const SOAP_NAMESPACE = 'http://schemas.xmlsoap.org/soap/envelope/';
const AQUACO_NAMESPACE = 'http://aquaco.mock/water';

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  // Customer input goes into the XML: & < > " ' are escaped, never trusted.
  processEntities: true,
});

// Element values stay text (an invoice code like 00123 keeps its zeros) and
// namespace prefixes are dropped, so the adapter reads plain names.
const parser = new XMLParser({ removeNSPrefix: true, parseTagValue: false });

// A SOAP request for one operation, with its fields in the given order.
export function buildSoapRequest(
  operation: string,
  fields: Readonly<Record<string, string>>,
): string {
  const prefixed = Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [`aq:${name}`, value]),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>${builder.build({
    'soapenv:Envelope': {
      '@_xmlns:soapenv': SOAP_NAMESPACE,
      '@_xmlns:aq': AQUACO_NAMESPACE,
      'soapenv:Body': { [`aq:${operation}Request`]: prefixed },
    },
  })}`;
}

// The Body of a reply as plain objects, or null when the reply is not a SOAP
// envelope PayLink can trust. A reply that declares a DOCTYPE or an entity is
// refused outright: PayLink never expands entities a biller defines.
export function readSoapBody(text: unknown): Record<string, unknown> | null {
  if (typeof text !== 'string' || /<!\s*(DOCTYPE|ENTITY)/i.test(text)) {
    return null;
  }
  try {
    const document: unknown = parser.parse(text, true);
    const envelope = isRecord(document) ? document['Envelope'] : null;
    const body = isRecord(envelope) ? envelope['Body'] : null;
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}
