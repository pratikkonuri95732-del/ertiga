import React, { useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { AlertTriangle, Database, Download, History, Upload } from 'lucide-react';
import { db, DB_SCHEMA_VERSION, writeAuditLog } from '../db/database';
import type { AppSettings, BackupPayload } from '../types/models';
import { downloadCsv, downloadJson } from '../lib/export';
import { formatDateDDMMYYYY, todayISO } from '../lib/money';
import {
  cardClass,
  ConfirmDialog,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../components/UI';

const REQUIRED_STORES = [
  'customers',
  'vehicles',
  'bookings',
  'trips',
  'invoices',
  'payments',
  'expenses',
  'packages',
  'settings',
  'auditLogs',
] as const;

export const BackupPage: React.FC<{
  settings: AppSettings;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}> = ({ settings, toast }) => {
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const vehicles = useLiveQuery(() => db.vehicles.toArray(), []) ?? [];
  const bookings = useLiveQuery(() => db.bookings.toArray(), []) ?? [];
  const trips = useLiveQuery(() => db.trips.toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];
  const packages = useLiveQuery(() => db.packages.toArray(), []) ?? [];
  const auditLogs = useLiveQuery(() => db.auditLogs.orderBy('timestamp').reverse().limit(25).toArray(), []) ?? [];

  const [pendingBackup, setPendingBackup] = useState<{
    payload: BackupPayload;
    duplicates: Record<string, number>;
    restoreMode: 'merge' | 'replace';
  } | null>(null);
  const [importError, setImportError] = useState('');
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false);

  const handleExportFullJson = async () => {
    const allSettings = await db.settings.toArray();
    const allLogs = await db.auditLogs.toArray();
    const now = new Date().toISOString();
    const payload: BackupPayload = {
      app: 'ERTIGA TAXI RENTAL',
      schemaVersion: DB_SCHEMA_VERSION,
      exportedAt: now,
      counts: {
        customers: customers.length,
        vehicles: vehicles.length,
        bookings: bookings.length,
        trips: trips.length,
        invoices: invoices.length,
        payments: payments.length,
        expenses: expenses.length,
        packages: packages.length,
        auditLogs: allLogs.length,
      },
      data: {
        customers,
        vehicles,
        bookings,
        trips,
        invoices,
        payments,
        expenses,
        packages,
        settings: allSettings,
        auditLogs: allLogs,
      },
    };
    downloadJson(`ertiga-taxi-backup-${todayISO()}.json`, payload);
    await db.settings.put({ ...settings, lastBackupDate: now, updatedAt: now });
    await writeAuditLog('backup', 'full-json', 'EXPORT', `Exported full JSON backup (${customers.length} customers, ${invoices.length} invoices)`);
    toast('success', 'Full database JSON backup downloaded.');
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setImportError('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<BackupPayload>;
      if (parsed.app !== 'ERTIGA TAXI RENTAL' || !parsed.data || typeof parsed.data !== 'object') {
        throw new Error('Invalid backup file format. Expected an ERTIGA TAXI RENTAL JSON backup.');
      }
      for (const store of REQUIRED_STORES) {
        if (!Array.isArray(parsed.data[store])) {
          throw new Error(`Backup validation failed: missing "${store}" array.`);
        }
      }

      const payload = parsed as BackupPayload;
      const duplicates: Record<string, number> = {
        customers: payload.data.customers.filter((c) => customers.some((ex) => ex.id === c.id)).length,
        vehicles: payload.data.vehicles.filter((v) => vehicles.some((ex) => ex.id === v.id)).length,
        bookings: payload.data.bookings.filter((b) => bookings.some((ex) => ex.id === b.id)).length,
        invoices: payload.data.invoices.filter((i) => invoices.some((ex) => ex.id === i.id)).length,
        payments: payload.data.payments.filter((p) => payments.some((ex) => ex.id === p.id)).length,
        expenses: payload.data.expenses.filter((x) => expenses.some((ex) => ex.id === x.id)).length,
      };

      setPendingBackup({ payload, duplicates, restoreMode: 'merge' });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse backup JSON.');
    }
  };

  const executeRestore = async () => {
    if (!pendingBackup) return;
    const { payload, restoreMode } = pendingBackup;
    try {
      await db.transaction(
        'rw',
        [
          db.customers,
          db.vehicles,
          db.bookings,
          db.trips,
          db.invoices,
          db.payments,
          db.expenses,
          db.packages,
          db.settings,
          db.auditLogs,
        ],
        async () => {
          if (restoreMode === 'replace') {
            await Promise.all([
              db.customers.clear(),
              db.vehicles.clear(),
              db.bookings.clear(),
              db.trips.clear(),
              db.invoices.clear(),
              db.payments.clear(),
              db.expenses.clear(),
              db.packages.clear(),
              db.auditLogs.clear(),
            ]);
          }
          if (payload.data.customers.length) await db.customers.bulkPut(payload.data.customers);
          if (payload.data.vehicles.length) await db.vehicles.bulkPut(payload.data.vehicles);
          if (payload.data.bookings.length) await db.bookings.bulkPut(payload.data.bookings);
          if (payload.data.trips.length) await db.trips.bulkPut(payload.data.trips);
          if (payload.data.invoices.length) await db.invoices.bulkPut(payload.data.invoices);
          if (payload.data.payments.length) await db.payments.bulkPut(payload.data.payments);
          if (payload.data.expenses.length) await db.expenses.bulkPut(payload.data.expenses);
          if (payload.data.packages.length) await db.packages.bulkPut(payload.data.packages);
          if (payload.data.auditLogs.length) await db.auditLogs.bulkPut(payload.data.auditLogs);
          if (restoreMode === 'replace' && payload.data.settings.length) {
            await db.settings.bulkPut(payload.data.settings);
          }
        }
      );
      await writeAuditLog(
        'backup',
        'restore',
        restoreMode === 'replace' ? 'RESTORE_REPLACE' : 'RESTORE_MERGE',
        `Restored backup exported ${formatDateDDMMYYYY(payload.exportedAt)} (${restoreMode} mode)`
      );
      toast('success', `Backup restored successfully (${restoreMode} mode).`);
      setPendingBackup(null);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const exportCustomersCsv = () => {
    downloadCsv(
      `ertiga-customers-${todayISO()}.csv`,
      ['ID', 'Name', 'Mobile', 'Email', 'Address', 'City', 'State', 'PIN', 'Registered', 'Archived'],
      customers.map((c) => [
        c.id,
        c.fullName,
        c.mobile,
        c.email || '',
        c.address,
        c.city,
        c.state,
        c.pinCode,
        formatDateDDMMYYYY(c.registrationDate),
        c.archived ? 'Yes' : 'No',
      ])
    );
    toast('success', 'Customer CSV exported.');
  };

  const exportInvoicesCsv = () => {
    downloadCsv(
      `ertiga-invoices-${todayISO()}.csv`,
      ['Invoice No.', 'Booking ID', 'Invoice Date', 'Customer', 'Mobile', 'Route', 'Total KM', 'Total Bill', 'Received', 'Balance', 'Status'],
      invoices.map((i) => [
        i.invoiceNumber,
        i.bookingId,
        formatDateDDMMYYYY(i.invoiceDate),
        i.customerSnapshot.fullName,
        i.customerSnapshot.mobile,
        `${i.pickupLocation} to ${i.dropLocation}`,
        i.billing.totalKm.toFixed(2),
        i.totalBill.toFixed(2),
        i.amountReceived.toFixed(2),
        i.remainingBalance.toFixed(2),
        i.paymentStatus,
      ])
    );
    toast('success', 'Invoice CSV exported.');
  };

  const exportPaymentsCsv = () => {
    downloadCsv(
      `ertiga-payments-${todayISO()}.csv`,
      ['Receipt ID', 'Date', 'Invoice No.', 'Customer', 'Entry Type', 'Method', 'Reference', 'Amount'],
      payments.map((p) => [
        p.id,
        formatDateDDMMYYYY(p.paymentDate),
        p.invoiceNumber,
        p.customerNameSnapshot,
        p.entryType,
        p.method,
        p.referenceNumber || '',
        (p.entryType === 'Refund' ? -p.amount : p.amount).toFixed(2),
      ])
    );
    toast('success', 'Payment CSV exported.');
  };

  const totalDupCount = pendingBackup
    ? Object.values(pendingBackup.duplicates).reduce((s, n) => s + n, 0)
    : 0;

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title="Backup & Restore"
        description="Export full JSON backups, restore records safely with duplicate detection, and download CSV tables."
      />

      {/* Important Local Storage Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-100">
        <AlertTriangle className="h-5 w-5 mt-0.5 shrink-0 text-amber-700 dark:text-[#F5B700]" />
        <p className="leading-relaxed">
          <strong>Important:</strong> All data is stored locally inside this device&apos;s local browser storage (localStorage). If you
          clear browser data, uninstall the browser, or switch devices, your records will be lost unless you keep
          regular JSON backups. Last backup:{' '}
          <strong className="font-mono">
            {settings.lastBackupDate ? formatDateDDMMYYYY(settings.lastBackupDate) : 'Never backed up'}
          </strong>
          .
        </p>
      </div>

      {/* Record Counts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['Customers', customers.length],
          ['Bookings', bookings.length],
          ['Invoices', invoices.length],
          ['Payments', payments.length],
          ['Expenses', expenses.length],
          ['Packages', packages.length],
          ['Audit Logs', auditLogs.length],
        ].map(([label, count]) => (
          <div key={String(label)} className={`${cardClass} p-3.5 flex items-baseline justify-between`}>
            <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
            <span className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">{count}</span>
          </div>
        ))}
      </div>

      {/* Full Backup & Restore Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className={`${cardClass} p-5 space-y-4`}>
          <div className="flex items-center gap-2.5">
            <Database className="h-5 w-5 text-amber-700 dark:text-[#F5B700]" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Full Database Backup (JSON)</h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Downloads every customer, vehicle, booking, trip, invoice, payment, expense, package, setting, and audit log
            in a single portable file.
          </p>
          <button type="button" onClick={handleExportFullJson} className={primaryBtnClass}>
            <Download className="h-4 w-4" />
            <span>Export Full Backup JSON</span>
          </button>
        </div>

        <div className={`${cardClass} p-5 space-y-4`}>
          <div className="flex items-center gap-2.5">
            <Upload className="h-5 w-5 text-amber-700 dark:text-[#F5B700]" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Import &amp; Restore Backup</h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Validates schema structure and checks for duplicate record IDs before modifying anything. You choose whether
            to merge or replace.
          </p>
          {importError && (
            <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {importError}
            </div>
          )}
          <label className={`${secondaryBtnClass} w-fit`}>
            <Upload className="h-4 w-4" />
            <span>Select Backup JSON File</span>
            <input type="file" accept="application/json,.json" className="hidden" onChange={handleFileSelect} />
          </label>
        </div>
      </div>

      {/* Restore Mode Toggle Preview */}
      {pendingBackup && (
        <div className={`${cardClass} p-5 border-[#F5B700]/50 space-y-4`}>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
            Backup Validated — Choose Restore Mode
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Exported on <span className="font-mono">{formatDateDDMMYYYY(pendingBackup.payload.exportedAt)}</span> ·
            Contains {pendingBackup.payload.data.customers.length} customers,{' '}
            {pendingBackup.payload.data.bookings.length} bookings, {pendingBackup.payload.data.invoices.length}{' '}
            invoices, {pendingBackup.payload.data.payments.length} payments.
            {totalDupCount > 0 && (
              <span className="text-amber-700 dark:text-[#F5B700] font-medium">
                {' '}
                Detected {totalDupCount} duplicate ID(s) already in your local database.
              </span>
            )}
          </p>
          <div className="flex flex-wrap gap-3 text-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="restoreMode"
                checked={pendingBackup.restoreMode === 'merge'}
                onChange={() => setPendingBackup({ ...pendingBackup, restoreMode: 'merge' })}
                className="accent-[#F5B700]"
              />
              <span>Merge safely (updates matching IDs, keeps other records)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-red-700 dark:text-red-400">
              <input
                type="radio"
                name="restoreMode"
                checked={pendingBackup.restoreMode === 'replace'}
                onChange={() => setPendingBackup({ ...pendingBackup, restoreMode: 'replace' })}
                className="accent-red-500"
              />
              <span>Replace all existing data (destructive overwrite)</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (pendingBackup.restoreMode === 'replace') {
                  setReplaceConfirmOpen(true);
                } else {
                  executeRestore();
                }
              }}
              className={primaryBtnClass}
            >
              Proceed with Restore
            </button>
            <button type="button" onClick={() => setPendingBackup(null)} className={secondaryBtnClass}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* CSV Exports */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Spreadsheet CSV Exports</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={exportCustomersCsv} className={secondaryBtnClass}>
            <Download className="h-4 w-4" /> Export Customers CSV
          </button>
          <button type="button" onClick={exportInvoicesCsv} className={secondaryBtnClass}>
            <Download className="h-4 w-4" /> Export Invoices CSV
          </button>
          <button type="button" onClick={exportPaymentsCsv} className={secondaryBtnClass}>
            <Download className="h-4 w-4" /> Export Payments CSV
          </button>
        </div>
      </div>

      {/* Recent Audit Logs */}
      <div className={`${cardClass} p-5 space-y-3`}>
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">Recent Audit Activity</h2>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">No activity recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-white/6 text-xs max-h-64 overflow-y-auto">
            {auditLogs.map((l) => (
              <div key={l.id} className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <span className="text-slate-800 dark:text-slate-200">
                  <strong className="font-mono text-amber-700 dark:text-[#F5B700]">{l.action}</strong> · {l.summary}
                </span>
                <span className="font-mono text-slate-500 shrink-0">
                  {l.timestamp.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={replaceConfirmOpen}
        title="Replace All Existing Local Data?"
        message="This will permanently clear your current local database and replace it with the selected backup file. Consider exporting a current backup first."
        confirmLabel="Yes, Replace All"
        destructive
        onCancel={() => setReplaceConfirmOpen(false)}
        onConfirm={() => {
          setReplaceConfirmOpen(false);
          executeRestore();
        }}
      />
    </div>
  );
};
