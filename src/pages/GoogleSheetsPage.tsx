import React, { useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Unlink,
  AlertTriangle,
} from 'lucide-react';
import { db, writeAuditLog } from '../db/database';
import type { AppSettings } from '../types/models';
import {
  clearSheetsAccessToken,
  consumeGoogleRedirectResult,
  formatGoogleAuthError,
  googleSignInForSheets,
  googleSignInWithRedirect,
  googleSignOut,
  initGoogleAuth,
  OWNER_GOOGLE_EMAILS_LABEL,
  refreshSheetsAccessToken,
} from '../lib/googleAuth';
import {
  createBackupSpreadsheet,
  fetchSpreadsheetMeta,
  getLocalSyncCounts,
  parseSpreadsheetId,
  SHEET_TABS,
  SheetsAuthError,
  syncAllLocalDataToSheet,
  type SyncCounts,
} from '../lib/googleSheets';
import { formatDateDDMMYYYY } from '../lib/money';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import {
  cardClass,
  ConfirmDialog,
  inputClass,
  labelClass,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../components/UI';

interface Props {
  settings: AppSettings;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const GoogleSheetsPage: React.FC<Props> = ({ settings, toast }) => {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [canTryRedirect, setCanTryRedirect] = useState(false);

  const [newSheetTitle, setNewSheetTitle] = useState('ERTIGA TAXI RENTAL - Data');
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  const [localCounts, setLocalCounts] = useState<SyncCounts | null>(null);
  const [confirmSyncOpen, setConfirmSyncOpen] = useState(false);
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false);

  useEffect(() => {
    getLocalSyncCounts().then(setLocalCounts).catch(() => undefined);

    let active = true;
    consumeGoogleRedirectResult()
      .then((res) => {
        if (!active || !res) return;
        setUser(res.user);
        setAccessToken(res.accessToken);
        setNeedsAuth(false);
        setAuthNotice(null);
        setCanTryRedirect(false);
        setIsCheckingAuth(false);
        toast('success', `Connected Google account: ${res.user.email || res.user.displayName}`);
      })
      .catch((err) => {
        if (!active) return;
        const formatted = formatGoogleAuthError(err);
        setAuthNotice(formatted.message);
        setCanTryRedirect(formatted.canTryRedirect);
        setIsCheckingAuth(false);
      });

    const unsubscribe = initGoogleAuth((signedInUser, token) => {
      if (!active) return;
      if (signedInUser) {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
      } else {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
      }
      setIsCheckingAuth(false);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [toast]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setCanTryRedirect(false);
    setApiError(null);
    try {
      const res = await googleSignInForSheets();
      setUser(res.user);
      setAccessToken(res.accessToken);
      setNeedsAuth(false);
      toast('success', `Connected Google account: ${res.user.email || res.user.displayName}`);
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
    setApiError(null);
    try {
      await googleSignInWithRedirect(user?.email);
    } catch (err) {
      const formatted = formatGoogleAuthError(err);
      setAuthNotice(formatted.message);
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await googleSignOut();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setAuthNotice(null);
    setApiError(null);
    toast('info', 'Signed out of Google Sheets.');
  };

  const ensureAccessToken = async (): Promise<string | null> => {
    if (accessToken) return accessToken;
    setAuthNotice(null);
    setCanTryRedirect(false);
    try {
      const res = await refreshSheetsAccessToken(user?.email);
      setUser(res.user);
      setAccessToken(res.accessToken);
      return res.accessToken;
    } catch (err) {
      const formatted = formatGoogleAuthError(err);
      setAuthNotice(formatted.message);
      setCanTryRedirect(formatted.canTryRedirect);
      return null;
    }
  };

  const handleRefreshAccess = async () => {
    setBusyAction('refresh');
    setAuthNotice(null);
    setCanTryRedirect(false);
    setApiError(null);
    try {
      const res = await refreshSheetsAccessToken(user?.email);
      setUser(res.user);
      setAccessToken(res.accessToken);
      toast('success', 'Google Sheets access refreshed.');
    } catch (err) {
      const formatted = formatGoogleAuthError(err);
      setAuthNotice(formatted.message);
      setCanTryRedirect(formatted.canTryRedirect);
    } finally {
      setBusyAction(null);
    }
  };

  const handleAuthExpiry = (err: unknown) => {
    if (err instanceof SheetsAuthError) {
      // Keep the user logged into their Google account — only clear the expired in-memory API token
      clearSheetsAccessToken();
      setAccessToken(null);
      setAuthNotice('Your temporary Google Sheets access expired. Click Refresh Access (or retry Save) to continue — you remain signed in.');
      return true;
    }
    return false;
  };

  const handleCreateSpreadsheet = async () => {
    setBusyAction('create');
    setApiError(null);
    try {
      const token = await ensureAccessToken();
      if (!token) return;
      const meta = await createBackupSpreadsheet(token, newSheetTitle);
      await db.settings.put({
        ...settings,
        googleSheetId: meta.spreadsheetId,
        googleSheetTitle: meta.title,
        googleSheetUrl: meta.url,
        updatedAt: new Date().toISOString(),
      });
      await writeAuditLog('backup', meta.spreadsheetId, 'GOOGLE_SHEET_CREATE', `Created Google Sheet "${meta.title}"`);
      toast('success', `Created spreadsheet "${meta.title}". Click Save All Data to sync.`);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setApiError(err instanceof Error ? err.message : 'Failed to create spreadsheet.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiError(null);
    const id = parseSpreadsheetId(sheetUrlInput);
    if (!id) {
      setApiError('Please paste a valid Google Sheets URL or Spreadsheet ID.');
      return;
    }
    setBusyAction('link');
    try {
      const token = await ensureAccessToken();
      if (!token) return;
      const meta = await fetchSpreadsheetMeta(token, id);
      await db.settings.put({
        ...settings,
        googleSheetId: meta.spreadsheetId,
        googleSheetTitle: meta.title,
        googleSheetUrl: meta.url,
        updatedAt: new Date().toISOString(),
      });
      await writeAuditLog('backup', meta.spreadsheetId, 'GOOGLE_SHEET_LINK', `Linked Google Sheet "${meta.title}"`);
      setSheetUrlInput('');
      toast('success', `Connected to "${meta.title}".`);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setApiError(err instanceof Error ? err.message : 'Unable to access that spreadsheet.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncAll = async () => {
    if (!settings.googleSheetId) return;
    setConfirmSyncOpen(false);
    setBusyAction('sync');
    setApiError(null);
    try {
      const token = await ensureAccessToken();
      if (!token) return;
      const result = await syncAllLocalDataToSheet(token, settings.googleSheetId);
      setLocalCounts(result.counts);
      await db.settings.put({
        ...settings,
        googleSheetTitle: result.meta.title,
        googleSheetUrl: result.meta.url,
        lastGoogleSheetSyncAt: result.syncedAt,
        updatedAt: result.syncedAt,
      });
      await writeAuditLog(
        'backup',
        settings.googleSheetId,
        'GOOGLE_SHEET_SYNC',
        `Synced ${result.counts.customers} customers, ${result.counts.bookings} bookings, ${result.counts.invoices} invoices, ${result.counts.payments} payments, ${result.counts.expenses} expenses`
      );
      toast('success', `All data saved to Google Sheet "${result.meta.title}".`);
    } catch (err) {
      if (!handleAuthExpiry(err)) {
        setApiError(err instanceof Error ? err.message : 'Failed to save data to Google Sheets.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnlink = async () => {
    setConfirmUnlinkOpen(false);
    await db.settings.put({
      ...settings,
      googleSheetId: undefined,
      googleSheetTitle: undefined,
      googleSheetUrl: undefined,
      lastGoogleSheetSyncAt: undefined,
      updatedAt: new Date().toISOString(),
    });
    toast('info', 'Unlinked Google Sheet. Local data and the spreadsheet itself remain untouched.');
  };

  if (isCheckingAuth) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="Google Sheets" description="Checking Google connection..." />
        <div className={`${cardClass} p-8 space-y-3`}>
          <div className="h-5 w-48 rounded bg-slate-200 dark:bg-white/10 animate-pulse" />
          <div className="h-4 w-80 max-w-full rounded bg-slate-200 dark:bg-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="animate-fade-in space-y-6">
        <PageHeader
          title="Google Sheets"
          description="Connect your Google account to save all local taxi rental records into a structured Google Sheet."
        />

        <div className={`${cardClass} p-6 sm:p-8 max-w-2xl space-y-5`}>
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
              <FileSpreadsheet className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Connect Google Sheets
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Signing in unlocks creating a spreadsheet in your Google account and saving your{' '}
                <strong>Customers, Bookings, Trips, Invoices, Payments, Expenses, Packages, Settings,</strong> and{' '}
                <strong>Audit Logs</strong> into organized tabs. Your offline local database continues to work even
                when disconnected.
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
            Owner access only ({OWNER_GOOGLE_EMAILS_LABEL}). Other Google accounts are blocked automatically. Access tokens
            stay strictly in browser memory and refresh when needed, and you will always be asked to confirm before
            saving updates.
          </p>
        </div>
      </div>
    );
  }

  const totalRecords = localCounts
    ? localCounts.customers +
      localCounts.bookings +
      localCounts.trips +
      localCounts.invoices +
      localCounts.payments +
      localCounts.expenses +
      localCounts.packages +
      localCounts.auditLogs
    : 0;

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="Google Sheets"
        description="Save and update all of your ERTIGA TAXI RENTAL data in Google Sheets."
        actions={
          <button type="button" onClick={handleSignOut} className={secondaryBtnClass}>
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        }
      />

      {/* Signed-in account bar */}
      <div className={`${cardClass} p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3`}>
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 shrink-0">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {user?.displayName || 'Owner Google Account'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {user?.email} · Owner Only
            </div>
          </div>
        </div>
        {settings.lastGoogleSheetSyncAt && (
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono shrink-0">
            Last saved: {formatDateDDMMYYYY(settings.lastGoogleSheetSyncAt)}{' '}
            {settings.lastGoogleSheetSyncAt.slice(11, 16)}
          </div>
        )}
      </div>

      {(authNotice || (!accessToken && user)) && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>
              {authNotice ||
                'You are still signed in. Google Sheets access refreshes automatically when you save, or click Refresh Access now.'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canTryRedirect && (
              <button
                type="button"
                disabled={busyAction !== null || isSigningIn}
                onClick={handleRedirectSignIn}
                className={`${secondaryBtnClass} text-xs py-1.5 px-3 border-amber-500/60 text-amber-800 dark:text-[#F5B700]`}
              >
                <span>Use Redirect</span>
              </button>
            )}
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleRefreshAccess}
              className={`${secondaryBtnClass} text-xs py-1.5 px-3 shrink-0`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
              <span>{busyAction === 'refresh' ? 'Refreshing...' : 'Refresh Access'}</span>
            </button>
          </div>
        </div>
      )}

      {apiError && (
        <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {apiError}
        </div>
      )}

      {/* Connected Sheet Card */}
      {settings.googleSheetId ? (
        <div className={`${cardClass} p-6 space-y-5`}>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Connected Spreadsheet
              </div>
              <h2 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white truncate">
                {settings.googleSheetTitle || 'Google Sheet'}
              </h2>
              <p className="mt-1 text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                ID: {settings.googleSheetId}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {settings.googleSheetUrl && (
                <a
                  href={settings.googleSheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={secondaryBtnClass}
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Open Sheet</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setConfirmUnlinkOpen(true)}
                className={secondaryBtnClass}
              >
                <Unlink className="h-4 w-4" />
                <span>Unlink</span>
              </button>
            </div>
          </div>

          {localCounts && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-200 dark:border-white/8">
              {[
                ['Customers', localCounts.customers],
                ['Bookings', localCounts.bookings],
                ['Trips', localCounts.trips],
                ['Invoices', localCounts.invoices],
                ['Payments', localCounts.payments],
                ['Expenses', localCounts.expenses],
                ['Packages', localCounts.packages],
                ['Audit Logs', localCounts.auditLogs],
              ].map(([label, count]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-white/6 px-3.5 py-2.5 flex items-baseline justify-between">
                  <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
                  <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                    {count}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={async () => {
                const fresh = await getLocalSyncCounts();
                setLocalCounts(fresh);
                setConfirmSyncOpen(true);
              }}
              className={primaryBtnClass}
            >
              <RefreshCw className={`h-4 w-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
              <span>{busyAction === 'sync' ? 'Saving to Google Sheets...' : 'Save All Data to Google Sheet'}</span>
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tabs updated: {SHEET_TABS.join(' · ')}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Create New Sheet */}
          <div className={`${cardClass} p-6 space-y-4`}>
            <div className="flex items-center gap-2.5">
              <Plus className="h-5 w-5 text-amber-700 dark:text-[#F5B700]" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Create New Google Sheet
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Automatically creates a formatted spreadsheet in your Google account with separate tabs for Customers,
              Bookings, Trips, Invoices, Payments, Expenses, Packages, Settings, and Audit Logs.
            </p>
            <div>
              <label className={labelClass}>Spreadsheet Name</label>
              <input
                type="text"
                value={newSheetTitle}
                onChange={(e) => setNewSheetTitle(e.target.value)}
                className={inputClass}
              />
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleCreateSpreadsheet}
              className={primaryBtnClass}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{busyAction === 'create' ? 'Creating...' : 'Create Spreadsheet'}</span>
            </button>
          </div>

          {/* Link Existing Sheet */}
          <form onSubmit={handleLinkExisting} className={`${cardClass} p-6 space-y-4`}>
            <div className="flex items-center gap-2.5">
              <Link2 className="h-5 w-5 text-amber-700 dark:text-[#F5B700]" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Connect Existing Google Sheet
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Paste the URL or ID of an existing spreadsheet you own or have edit access to. Missing tabs will be added
              automatically when you save.
            </p>
            <div>
              <label className={labelClass}>Google Sheet URL or ID</label>
              <input
                type="text"
                value={sheetUrlInput}
                onChange={(e) => setSheetUrlInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className={inputClass}
              />
            </div>
            <button
              type="submit"
              disabled={busyAction !== null || !sheetUrlInput.trim()}
              className={secondaryBtnClass}
            >
              <Link2 className="h-4 w-4" />
              <span>{busyAction === 'link' ? 'Connecting...' : 'Connect Spreadsheet'}</span>
            </button>
          </form>
        </div>
      )}

      {/* Explicit Confirmation Before Mutating Spreadsheet Data */}
      <ConfirmDialog
        open={confirmSyncOpen}
        title="Save All Data to Google Sheets?"
        message={`This will update the 9 tabs in "${settings.googleSheetTitle ?? 'your Google Sheet'}" with ${totalRecords} local record(s) (${localCounts?.customers ?? 0} customers, ${localCounts?.bookings ?? 0} bookings, ${localCounts?.trips ?? 0} trips, ${localCounts?.invoices ?? 0} invoices, ${localCounts?.payments ?? 0} payments, ${localCounts?.expenses ?? 0} expenses, ${localCounts?.packages ?? 0} packages, ${localCounts?.auditLogs ?? 0} audit logs) plus your business settings. Existing rows in those tabs will be replaced with your latest local records.`}
        confirmLabel="Confirm & Save"
        onCancel={() => setConfirmSyncOpen(false)}
        onConfirm={handleSyncAll}
      />

      <ConfirmDialog
        open={confirmUnlinkOpen}
        title="Unlink Google Sheet?"
        message={`Disconnect "${settings.googleSheetTitle ?? 'this Google Sheet'}" from this app? Nothing will be deleted from Google Sheets or your local database.`}
        confirmLabel="Unlink"
        onCancel={() => setConfirmUnlinkOpen(false)}
        onConfirm={handleUnlink}
      />
    </div>
  );
};
