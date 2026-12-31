import React, { useCallback, useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { writeAuditLog } from '../db/database';
import {
  consumeGoogleRedirectResult,
  formatGoogleAuthError,
  googleSignInForSheets,
  googleSignInWithRedirect,
  googleSignOut,
  initGoogleAuth,
  OWNER_GOOGLE_EMAILS_LABEL,
} from '../lib/googleAuth';
import {
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  formatFriendlyFirestoreError,
  testFirestoreConnection,
} from '../lib/firestoreClient';
import {
  getCloudSyncCounts,
  getFirebaseAutoSync,
  getLastFirebaseSyncAt,
  getLocalCollectionCounts,
  getWorkspaceMeta,
  pullAllFromFirestore,
  pushAllLocalToFirestore,
  setFirebaseAutoSync,
  SYNC_COLLECTIONS,
  type CloudSyncCounts,
} from '../lib/firestoreSync';
import { formatDateDDMMYYYY } from '../lib/money';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  cardClass,
  ConfirmDialog,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../components/UI';

const COLLECTION_LABELS: Record<(typeof SYNC_COLLECTIONS)[number], string> = {
  customers: 'Customers',
  vehicles: 'Vehicles',
  bookings: 'Bookings',
  trips: 'Trips',
  invoices: 'Invoices',
  payments: 'Payments',
  expenses: 'Expenses',
  packages: 'Packages',
  settings: 'Settings',
  auditLogs: 'Audit Logs',
};

interface Props {
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const FirebaseCloudPage: React.FC<Props> = ({ toast }) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [canTryRedirect, setCanTryRedirect] = useState(false);

  const [localCounts, setLocalCounts] = useState<CloudSyncCounts | null>(null);
  const [cloudCounts, setCloudCounts] = useState<CloudSyncCounts | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => getLastFirebaseSyncAt());
  const [autoSync, setAutoSync] = useState<boolean>(() => getFirebaseAutoSync());
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [busyAction, setBusyAction] = useState<'push' | 'pull' | null>(null);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [confirmPushOpen, setConfirmPushOpen] = useState(false);
  const [confirmPullOpen, setConfirmPullOpen] = useState(false);

  const refreshCounts = useCallback(async (uid?: string | null) => {
    const local = await getLocalCollectionCounts();
    setLocalCounts(local);
    if (!uid) return;
    setLoadingCloud(true);
    setCloudError(null);
    try {
      const [remote, meta] = await Promise.all([
        getCloudSyncCounts(uid),
        getWorkspaceMeta(uid),
      ]);
      setCloudCounts(remote);
      if (meta?.lastSyncedAt) {
        setLastSyncedAt(meta.lastSyncedAt);
      }
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err));
    } finally {
      setLoadingCloud(false);
    }
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    let active = true;

    consumeGoogleRedirectResult()
      .then((res) => {
        if (!active || !res) return;
        setUser(res.user);
        setAuthNotice(null);
        setCanTryRedirect(false);
        setIsCheckingAuth(false);
        void refreshCounts(res.user.uid);
        toast('success', `Connected Firebase as ${res.user.email}`);
      })
      .catch((err) => {
        if (!active) return;
        const formatted = formatGoogleAuthError(err);
        setAuthNotice(formatted.message);
        setCanTryRedirect(formatted.canTryRedirect);
        setIsCheckingAuth(false);
      });

    const unsubscribe = initGoogleAuth((signedInUser) => {
      if (!active) return;
      setUser(signedInUser);
      setIsCheckingAuth(false);
      if (signedInUser) {
        void refreshCounts(signedInUser.uid);
      } else {
        setCloudCounts(null);
        void refreshCounts(null);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshCounts, toast]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setCanTryRedirect(false);
    setCloudError(null);
    try {
      const res = await googleSignInForSheets();
      setUser(res.user);
      await refreshCounts(res.user.uid);
      toast('success', `Connected Firebase account: ${res.user.email}`);
    } catch (err) {
      const formatted = formatGoogleAuthError(err);
      setAuthNotice(formatted.message);
      setCanTryRedirect(formatted.canTryRedirect);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRedirectSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setCloudError(null);
    try {
      await googleSignInWithRedirect(user?.email, 'firebase-cloud');
    } catch (err) {
      const formatted = formatGoogleAuthError(err);
      setAuthNotice(formatted.message);
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await googleSignOut();
    setUser(null);
    setCloudCounts(null);
    setAuthNotice(null);
    setCloudError(null);
    toast('info', 'Signed out of Firebase Cloud.');
  };

  const handleToggleAutoSync = (checked: boolean) => {
    setAutoSync(checked);
    setFirebaseAutoSync(checked);
    toast(
      'info',
      checked
        ? 'Auto-sync enabled: local changes will back up to Firebase automatically.'
        : 'Auto-sync paused. Use manual Save / Restore anytime.'
    );
  };

  const handlePush = async () => {
    if (!user?.email) return;
    setConfirmPushOpen(false);
    setBusyAction('push');
    setCloudError(null);
    setProgressText('Starting Firebase backup...');
    try {
      const res = await pushAllLocalToFirestore(user.uid, user.email, setProgressText);
      setCloudCounts(res.counts);
      setLastSyncedAt(res.syncedAt);
      const local = await getLocalCollectionCounts();
      setLocalCounts(local);
      await writeAuditLog(
        'backup',
        FIREBASE_PROJECT_ID,
        'FIREBASE_PUSH',
        `Saved records to Firebase Firestore (${res.counts.customers} customers, ${res.counts.bookings} bookings, ${res.counts.invoices} invoices, ${res.counts.payments} payments, ${res.counts.expenses} expenses)`
      );
      toast(
        'success',
        res.skipped > 0
          ? `Saved to Firebase (${res.skipped} record(s) skipped due to invalid ID).`
          : 'All local data saved to Firebase Cloud.'
      );
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err));
    } finally {
      setBusyAction(null);
      setProgressText(null);
    }
  };

  const handlePull = async () => {
    if (!user?.uid) return;
    setConfirmPullOpen(false);
    setBusyAction('pull');
    setCloudError(null);
    setProgressText('Starting Firebase restore...');
    try {
      const res = await pullAllFromFirestore(user.uid, setProgressText);
      setLastSyncedAt(res.pulledAt);
      const local = await getLocalCollectionCounts();
      setLocalCounts(local);
      await writeAuditLog(
        'backup',
        FIREBASE_PROJECT_ID,
        'FIREBASE_PULL',
        `Restored records from Firebase Firestore (${res.counts.customers} customers, ${res.counts.bookings} bookings, ${res.counts.invoices} invoices, ${res.counts.payments} payments, ${res.counts.expenses} expenses)`
      );
      toast('success', 'Restored all available data from Firebase Cloud to this device.');
    } catch (err) {
      setCloudError(formatFriendlyFirestoreError(err));
    } finally {
      setBusyAction(null);
      setProgressText(null);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="Firebase Cloud" description="Checking Firebase connection..." />
        <div className={`${cardClass} p-8 space-y-3`}>
          <div className="h-5 w-48 rounded bg-slate-200 dark:bg-white/10 animate-pulse" />
          <div className="h-4 w-80 max-w-full rounded bg-slate-200 dark:bg-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="animate-fade-in space-y-6">
        <PageHeader
          title="Firebase Cloud"
          description="Securely store and restore all taxi rental records in your private Firebase Firestore database."
        />

        <div className={`${cardClass} p-6 sm:p-8 max-w-2xl space-y-5`}>
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-[#F5B700]">
              <Cloud className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Connect Firebase Database
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Sign in with your verified owner Google account to save and restore your{' '}
                <strong>Customers, Bookings, Trips, Invoices, Payments, Expenses, Packages, Settings,</strong> and{' '}
                <strong>Audit Logs</strong> across devices. Your offline mobile storage continues working anytime.
              </p>
            </div>
          </div>

          {authNotice && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{authNotice}</span>
            </div>
          )}

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <GoogleSignInButton onClick={handleSignIn} loading={isSigningIn} />
            <button
              type="button"
              disabled={isSigningIn}
              onClick={handleRedirectSignIn}
              className={`${secondaryBtnClass} text-xs py-2.5 ${
                canTryRedirect ? 'border-amber-500/60 text-amber-800 dark:text-[#F5B700]' : ''
              }`}
            >
              <span>Sign in with Redirect (Mobile)</span>
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Owner access only ({OWNER_GOOGLE_EMAILS_LABEL}). Firestore security rules block every other account.
            Receipt photos, business logo images, and your owner PIN stay strictly on this device.
          </p>
        </div>
      </div>
    );
  }

  const totalLocal = localCounts
    ? SYNC_COLLECTIONS.reduce((sum, k) => sum + (localCounts[k] || 0), 0)
    : 0;
  const totalCloud = cloudCounts
    ? SYNC_COLLECTIONS.reduce((sum, k) => sum + (cloudCounts[k] || 0), 0)
    : 0;

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="Firebase Cloud"
        description="Sync and restore your ERTIGA TAXI RENTAL database across devices via private Firestore storage."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingCloud || busyAction !== null}
              onClick={() => refreshCounts(user.uid)}
              className={secondaryBtnClass}
            >
              <RefreshCw className={`h-4 w-4 ${loadingCloud ? 'animate-spin' : ''}`} />
              <span>Refresh Counts</span>
            </button>
            <button type="button" onClick={handleSignOut} className={secondaryBtnClass}>
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </button>
          </div>
        }
      />

      {/* Connected Status Card */}
      <div className={`${cardClass} p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 shrink-0">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              Connected: {user.email}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
              {FIREBASE_PROJECT_ID} · {FIREBASE_DATABASE_ID}
            </div>
          </div>
        </div>
        {lastSyncedAt && (
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono shrink-0">
            Last sync: {formatDateDDMMYYYY(lastSyncedAt)} {lastSyncedAt.slice(11, 16)}
          </div>
        )}
      </div>

      {cloudError && (
        <div className="flex items-start gap-2 rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <span className="break-words">{cloudError}</span>
        </div>
      )}

      {progressText && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
          <span>{progressText}</span>
        </div>
      )}

      {/* Main Sync Actions */}
      <div className={`${cardClass} p-6 space-y-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Local vs Firebase Record Counts
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Device total: <strong className="font-mono text-slate-900 dark:text-white">{totalLocal}</strong>
              {' · '}
              Cloud total:{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                {loadingCloud ? '...' : totalCloud}
              </strong>
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => handleToggleAutoSync(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#F5B700] cursor-pointer"
            />
            <span>Auto-sync changes to Firebase</span>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {SYNC_COLLECTIONS.map((key) => (
            <div
              key={key}
              className="rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-1"
            >
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {COLLECTION_LABELS[key]}
              </div>
              <div className="flex items-baseline justify-between gap-2 font-mono text-sm tabular-nums">
                <span className="text-slate-900 dark:text-white font-bold" title="On this device">
                  {localCounts ? localCounts[key] : '—'}
                </span>
                <span className="text-xs text-amber-700 dark:text-[#F5B700]" title="In Firebase Cloud">
                  {loadingCloud ? '...' : cloudCounts ? `${cloudCounts[key]} cloud` : '—'}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => setConfirmPushOpen(true)}
            className={primaryBtnClass}
          >
            <CloudUpload className="h-4 w-4" />
            <span>{busyAction === 'push' ? 'Saving to Firebase...' : 'Save All Data to Firebase'}</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || totalCloud === 0}
            onClick={() => setConfirmPullOpen(true)}
            className={secondaryBtnClass}
          >
            <CloudDownload className="h-4 w-4" />
            <span>{busyAction === 'pull' ? 'Restoring...' : 'Restore from Firebase'}</span>
          </button>
        </div>
      </div>

      {/* Security & Privacy Info */}
      <div className={`${cardClass} p-5 flex items-start gap-3`}>
        <ShieldCheck className="h-5 w-5 text-amber-700 dark:text-[#F5B700] mt-0.5 shrink-0" />
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          All cloud records are isolated under your private owner path and enforced by Firestore security rules
          (verified emails <strong className="text-slate-900 dark:text-slate-200">{OWNER_GOOGLE_EMAILS_LABEL}</strong> only).
          Receipt photos, business logos, and your local PIN lock are excluded from cloud uploads to stay fast and
          within Firestore document limits — keep exporting JSON backups to preserve attached images.
        </p>
      </div>

      <ConfirmDialog
        open={confirmPushOpen}
        title="Save All Data to Firebase Cloud?"
        message={`This will upload ${totalLocal} local record(s) to your private Firebase Firestore database (${FIREBASE_PROJECT_ID}). Receipt images, logos, and PIN settings stay strictly on this device.`}
        confirmLabel="Save to Firebase"
        onCancel={() => setConfirmPushOpen(false)}
        onConfirm={handlePush}
      />

      <ConfirmDialog
        open={confirmPullOpen}
        title="Restore Data from Firebase Cloud?"
        message={`This will replace local records on this device with ${totalCloud} record(s) downloaded from Firebase Cloud (local receipt images, business logo, and PIN lock will be preserved).`}
        confirmLabel="Restore Now"
        onCancel={() => setConfirmPullOpen(false)}
        onConfirm={handlePull}
      />
    </div>
  );
};
