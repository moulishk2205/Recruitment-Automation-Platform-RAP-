/**
 * Redaction for structured log metadata.
 *
 * RAP §12 forbids logging passwords, tokens, raw SSN, visa document contents,
 * API keys, and provider credentials. Any metadata object passed to the logger
 * is deep-scanned and matching keys are replaced with `[REDACTED]`.
 */
const SENSITIVE_KEY_PATTERN =
  /(pass(word)?|secret|token|authorization|api[_-]?key|ssn|social|ein|visa[_-]?doc|creditcard|card[_-]?number|cvv|refresh)/i;

const MAX_DEPTH = 6;

export function redact<T>(value: T, depth = 0): T {
  if (depth > MAX_DEPTH) return '[TRUNCATED]' as unknown as T;
  if (value === null || value === undefined) return value;

  if (Array.isArray(value)) {
    return value.map((v) => redact(v, depth + 1)) as unknown as T;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : redact(val, depth + 1);
    }
    return out as unknown as T;
  }

  return value;
}
