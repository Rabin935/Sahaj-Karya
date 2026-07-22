import DOMPurify from "isomorphic-dompurify";

/** Strips all markup — review comments / task notes are stored and rendered as plain text. */
export function sanitizePlainText(input: string): string {
  return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
}
