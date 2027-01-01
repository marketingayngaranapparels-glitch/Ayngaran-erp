// Local Unique ID / Password session token held strictly in JS memory
// (never persisted in localStorage or sessionStorage).
// Each browser tab/device holds its own independent token so 50+ users work simultaneously.
let localSessionToken: string | null = null;

export function setLocalSessionToken(token: string | null) {
  localSessionToken = token;
}

export function getLocalSessionToken(): string | null {
  return localSessionToken;
}

export async function logOut(): Promise<void> {
  const token = localSessionToken;
  localSessionToken = null;
  if (!token) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
  } catch {
    // Ignore network error during logout cleanup
  }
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
