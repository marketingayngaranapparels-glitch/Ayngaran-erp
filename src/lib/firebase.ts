import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

// Local username/password session token held strictly in memory (never in localStorage/sessionStorage)
let localSessionToken: string | null = null;

export function setLocalSessionToken(token: string | null) {
  localSessionToken = token;
}

export function getLocalSessionToken(): string | null {
  return localSessionToken;
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export async function logOut(): Promise<void> {
  localSessionToken = null;
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (localSessionToken) {
    headers.set('Authorization', `Bearer ${localSessionToken}`);
  } else {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) {
      throw new Error('User must be signed in.');
    }
    const token = await user.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
