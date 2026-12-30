import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const;
export const OWNER_GOOGLE_EMAIL = 'pratikkonuri95732@gmail.com';

export const isOwnerGoogleAccount = (email?: string | null): boolean =>
  Boolean(email && email.trim().toLowerCase() === OWNER_GOOGLE_EMAIL.toLowerCase());

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Keep the signed-in owner Google account session persisted until explicit Sign Out
void setPersistence(auth, browserLocalPersistence).catch(() => undefined);

const buildSheetsProvider = (loginHint?: string | null): GoogleAuthProvider => {
  const p = new GoogleAuthProvider();
  for (const scope of SHEETS_SCOPES) {
    p.addScope(scope);
  }
  p.setCustomParameters({
    login_hint: loginHint || OWNER_GOOGLE_EMAIL,
  });
  return p;
};

// Keep access token strictly in browser memory — never persist in localStorage/sessionStorage
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export const initGoogleAuth = (
  onAuthState?: (user: User | null, token: string | null) => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (!isOwnerGoogleAccount(user.email)) {
        cachedAccessToken = null;
        void auth.signOut().catch(() => undefined);
        onAuthState?.(null, null);
        return;
      }
      if (!isSigningIn) {
        // Keep the owner logged in across reloads; token may be null until refreshed
        onAuthState?.(user, cachedAccessToken);
      }
    } else {
      cachedAccessToken = null;
      onAuthState?.(null, null);
    }
  });
};

export const googleSignInForSheets = async (
  loginHint?: string | null
): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    const provider = buildSheetsProvider(loginHint || OWNER_GOOGLE_EMAIL);
    const result = await signInWithPopup(auth, provider);
    if (!isOwnerGoogleAccount(result.user.email)) {
      cachedAccessToken = null;
      await auth.signOut().catch(() => undefined);
      throw new Error(
        `Access denied. Only the owner account (${OWNER_GOOGLE_EMAIL}) is allowed to connect.`
      );
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Sheets access token. Please try again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const refreshSheetsAccessToken = async (
  loginHint?: string | null
): Promise<{ user: User; accessToken: string }> => {
  return googleSignInForSheets(loginHint ?? OWNER_GOOGLE_EMAIL);
};

export const getSheetsAccessToken = (): string | null => cachedAccessToken;

export const clearSheetsAccessToken = (): void => {
  cachedAccessToken = null;
};

export const googleSignOut = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};
