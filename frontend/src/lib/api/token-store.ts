/**
 * The access token lives in memory only (never localStorage — reduces the
 * blast radius of an XSS payload stealing it) and is not React state
 * because it needs to be readable from plain fetcher functions outside any
 * component. AuthProvider subscribes to stay in sync for rendering.
 */
type Listener = (token: string | null) => void;

let currentToken: string | null = null;
const listeners = new Set<Listener>();

export const tokenStore = {
  get(): string | null {
    return currentToken;
  },
  set(token: string | null) {
    currentToken = token;
    listeners.forEach((listener) => listener(token));
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
