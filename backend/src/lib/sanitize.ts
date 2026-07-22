import DOMPurify from "isomorphic-dompurify";

/** Strips all markup — review comments / task notes are stored and rendered as plain text. */
export function sanitizePlainText(input: string): string {
  return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
}

const INJECTION_KEY_PATTERN = /^\$|\./;

/**
 * Recursively strips any object key beginning with "$" or containing "."
 * from parsed JSON (req.body/req.query). These are the operator/path
 * syntax used by MongoDB-style query languages ($ne, $gt, "a.b") and have
 * no legitimate use as a field name anywhere in this API's request bodies
 * or query strings — a key matching this shape only ever appears when a
 * client is attempting operator injection.
 *
 * This is defense-in-depth, not the primary control: per-route Zod schemas
 * (see middleware/validate.ts) are what actually reject a client-supplied
 * object where a scalar is expected, regardless of how its keys are named.
 */
export function stripInjectionKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripInjectionKeys(item)) as unknown as T;
  }

  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (INJECTION_KEY_PATTERN.test(key)) continue;
      clean[key] = stripInjectionKeys(val);
    }
    return clean as T;
  }

  return value;
}
