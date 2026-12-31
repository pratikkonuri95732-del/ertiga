import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const;
export const OWNER_GOOGLE_EMAILS = [
  'pratikkonuri95732@gmail.com',
  'angadibasavaraj445@gmail.com',
] as const;
export const OWNER_GOOGLE_EMAIL = OWNER_GOOGLE_EMAILS[0];
export const OWNER_GOOGLE_EMAILS_LABEL = OWNER_GOOGLE_EMAILS.join(', ');
export const RETURN_TO_SHEETS_KEY = 'ertiga_return_to_sheets';

export const isOwnerGoogleAccount = (email?: string | null): boolean => {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return OWNER_GOOGLE_EMAILS.some((allowed) => allowed.toLowerCase() === normalized);
};

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Keep the signed-in owner Google account session persisted until explicit Sign Out
void setPersistence(auth, browserLocalPersistence).catch(() => undefined);

const buildSheetsProvider = (loginHint?: string | null): GoogleAuthProvider => {
  const p = new GoogleAuthProvider();
  for (const scope of SHEETS_SCOPES) {
    p.addScope(scope);
  }
  if (loginHint) {
    p.setCustomParameters({
      login_hint: loginHint,
    });
  } else {
    p.setCustomParameters({
      prompt: 'select_account',
    });
  }
  return p;
};

// Keep access token strictly in browser memory — never persist in localStorage/sessionStorage
let cachedAccessToken: string | null = null;
let isSigningIn = false;

export interface FormattedAuthError {
  code: string;
  message: string;
  canTryRedirect: boolean;
}

export const formatGoogleAuthError = (err: unknown): FormattedAuthError => {
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : '';
  const rawMessage = err instanceof Error ? err.message : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  const projectId = firebaseConfig.projectId || 'your Firebase project';

  if (rawMessage.toLowerCase().includes('access denied')) {
    return { code: 'access-denied', message: rawMessage, canTryRedirect: false };
  }

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `Domain "${host}" is not authorized for Google Sign-In. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains (project: ${projectId}).`,
        canTryRedirect: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: 'Pop-up was blocked by your browser. Allow pop-ups or use "Sign in with Redirect" below.',
        canTryRedirect: true,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: 'Sign-in window was closed before finishing. Please try again or use Redirect sign-in.',
        canTryRedirect: true,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'Another sign-in window cancelled this request. Please tap Sign in again.',
        canTryRedirect: true,
      };
    case 'auth/operation-not-supported-in-this-environment':
      return {
        code,
        message: 'Pop-up sign-in is not supported in this browser mode. Please use "Sign in with Redirect" below.',
        canTryRedirect: true,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message: `Google Sign-In is disabled in Firebase Console for project ${projectId}.`,
        canTryRedirect: false,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error while connecting to Google. Please check your internet connection and retry.',
        canTryRedirect: false,
      };
    default: {
      const detail = code ? ` (${code})` : '';
      return {
        code: code || 'unknown',
        message: rawMessage
          ? `${rawMessage}${detail}`
          : `Google sign-in failed${detail}. Please try again or use Redirect sign-in.`,
        canTryRedirect: true,
      };
    }
  }
};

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
    const provider = buildSheetsProvider(loginHint);
    const result = await signInWithPopup(auth, provider);
    if (!isOwnerGoogleAccount(result.user.email)) {
      cachedAccessToken = null;
      await auth.signOut().catch(() => undefined);
      throw new Error(
        `Access denied. Only owner accounts (${OWNER_GOOGLE_EMAILS_LABEL}) are allowed to connect.`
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

export const googleSignInWithRedirect = async (
  loginHint?: string | null,
  returnSection: 'google-sheets' | 'firebase-cloud' = 'google-sheets'
): Promise<void> => {
  try {
    sessionStorage.setItem(RETURN_TO_SHEETS_KEY, returnSection);
  } catch {
    // Ignore storage restriction errors; redirect still proceeds
  }
  const provider = buildSheetsProvider(loginHint);
  await signInWithRedirect(auth, provider);
};

export const consumeGoogleRedirectResult = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  const result = await getRedirectResult(auth);
  if (!result) return null;

  if (!isOwnerGoogleAccount(result.user.email)) {
    cachedAccessToken = null;
    await auth.signOut().catch(() => undefined);
    throw new Error(
      `Access denied. Only owner accounts (${OWNER_GOOGLE_EMAILS_LABEL}) are allowed to connect.`
    );
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    return null;
  }
  cachedAccessToken = credential.accessToken;
  return { user: result.user, accessToken: cachedAccessToken };
};

export const refreshSheetsAccessToken = async (
  loginHint?: string | null
): Promise<{ user: User; accessToken: string }> => {
  return googleSignInForSheets(loginHint ?? auth.currentUser?.email ?? undefined);
};

export const getSheetsAccessToken = (): string | null => cachedAccessToken;

export const clearSheetsAccessToken = (): void => {
  cachedAccessToken = null;
};

export const googleSignOut = async (): Promise<void> => {
  await auth.signOut();
  cachedAccessToken = null;
};
