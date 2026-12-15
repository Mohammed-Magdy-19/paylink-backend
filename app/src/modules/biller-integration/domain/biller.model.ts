// Shared primitives of the canonical biller model (Anti-Corruption Layer).

// A biller code is chosen by configuration, so it is an open string and not a
// closed union: adding a biller must not change this file (US-29, NFR-4).
export type BillerCode = string;

// Customer input fields keyed by the biller catalog field key, for example
// meterNumber or phoneNumber. The catalog validates them before an adapter
// sees them (plan section 8.5); an adapter maps them to its own protocol.
export type BillerFields = Readonly<Record<string, string>>;
