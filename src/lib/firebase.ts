// Local Unique ID / Password session token held strictly in JS memory
// (never persisted in localStorage or sessionStorage).
let localSessionToken: string | null = null;

export function setLocalSessionToken(token: string | null) {
  localSessionToken = token;
}

export function getLocalSessionToken(): string | null {
  return localSessionToken;
}

export async function logOut(): Promise<void> {
  localSessionToken = null;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!localSessionToken) {
    throw new Error('User must be signed in.');
  }
  headers.set('Authorization', `Bearer ${localSessionToken}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
