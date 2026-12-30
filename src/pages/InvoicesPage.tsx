import React, { useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileText,
  IndianRupee,
  Printer,
  RotateCcw,
  Search,
  Share2,
  History,
} from 'lucide-react';
import {
  createInvoiceFromBooking,
  db,
  recalculateInvoiceBalanceInTx,
  writeAuditLog,
} from '../db/database';
import type { AppSettings, Invoice, NavSection } from '../types/models';
import { computeBilling, formatDateDDMMYYYY, formatINR, formatNumber } from '../lib/money';
import { generateInvoicePdf } from '../lib/pdf';
import {
  cardClass,
  EmptyState,
  inputClass,
  labelClass,
  Modal,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
  statusTextColor,
} from '../components/UI';
import { BrandLogo } from '../components/BrandLogo';

interface Props {
  settings: AppSettings;
  onOpenPaymentForInvoice: (invoiceId: string) => void;
  onOpenRefundForInvoice: (invoiceId: string) => void;
  navigate: (section: NavSection) => void;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const InvoicesPage: React.FC<Props> = ({
  settings,
  onOpenPaymentForInvoice,
  onOpenRefundForInvoice,
  navigate,
  toast,
}) => {
  const invoices = useLiveQuery(() => db.invoices.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const bookings = useLiveQuery(() => db.bookings.filter((b) => !b.invoiceId && b.status !== 'Cancelled').toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];
  const auditLogs = useLiveQuery(() => db.auditLogs.where('entityType').equals('invoice').toArray(), []) ?? [];

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'PARTIALLY PAID' | 'PAID' | 'Draft'>('ALL');
  const [viewing, setViewing] = useState<Invoice | null>(null);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [genModal, setGenModal] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [prevBalanceInput, setPrevBalanceInput] = useState('0');
  const [genStatus, setGenStatus] = useState<'Draft' | 'Finalized'>('Finalized');

  // Edit / Correction state
  const [editDiscount, setEditDiscount] = useState('0');
  const [editExtraCharges, setEditExtraCharges] = useState('0');
  const [editToll, setEditToll] = useState('0');
  const [editParking, setEditParking] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [editError, setEditError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter === 'Draft' && inv.status !== 'Draft') return false;
      if (
        (statusFilter === 'UNPAID' || statusFilter === 'PARTIALLY PAID' || statusFilter === 'PAID') &&
        inv.paymentStatus !== statusFilter
      )
        return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerSnapshot.fullName.toLowerCase().includes(q) ||
        inv.bookingId.toLowerCase().includes(q) ||
        inv.pickupLocation.toLowerCase().includes(q) ||
        inv.dropLocation.toLowerCase().includes(q)
      );
    });
  }, [invoices, statusFilter, search]);

  const viewingPayments = useMemo(
    () => (viewing ? payments.filter((p) => p.invoiceId === viewing.id) : []),
    [viewing, payments]
  );

  const viewingLogs = useMemo(
    () =>
      viewing
        ? auditLogs
            .filter((l) => l.entityId === viewing.id)
            .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        : [],
    [viewing, auditLogs]
  );

  const handleDownloadPdf = (inv: Invoice) => {
    const invPayments = payments.filter((p) => p.invoiceId === inv.id);
    const doc = generateInvoicePdf(inv, invPayments, settings.gstNumber);
    doc.save(`${inv.invoiceNumber}.pdf`);
    toast('success', `Downloaded ${inv.invoiceNumber}.pdf`);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleShare = async (inv: Invoice) => {
    const summary = [
      `${inv.businessSnapshot.businessName} — Invoice ${inv.invoiceNumber}`,
      `Date: ${formatDateDDMMYYYY(inv.invoiceDate)}`,
      `Customer: ${inv.customerSnapshot.fullName}`,
      `Route: ${inv.pickupLocation} to ${inv.dropLocation}`,
      `Total KM: ${formatNumber(inv.billing.totalKm, 2)} km`,
      `Total Bill: ${formatINR(inv.totalBill)}`,
      `Paid: ${formatINR(inv.amountReceived)}`,
      `Remaining Balance: ${formatINR(inv.remainingBalance)}`,
      `Status: ${inv.paymentStatus}`,
    ].join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: `Invoice ${inv.invoiceNumber}`, text: summary });
        return;
      } catch {
        // Fallback to clipboard if dismissed or unavailable
      }
    }
    try {
      await navigator.clipboard.writeText(summary);
      toast('success', 'Invoice summary copied to clipboard for sharing.');
    } catch {
      toast('info', 'Unable to share automatically. Use Download PDF instead.');
    }
  };

  const handleFinalize = async (inv: Invoice) => {
    const now = new Date().toISOString();
    await db.invoices.put({
      ...inv,
      status: 'Finalized',
      finalizedAt: now,
      updatedAt: now,
    });
    await writeAuditLog('invoice', inv.id, 'FINALIZE', `Finalized draft invoice ${inv.invoiceNumber}`);
    toast('success', `Invoice ${inv.invoiceNumber} finalized.`);
    if (viewing?.id === inv.id) {
      setViewing({ ...inv, status: 'Finalized', finalizedAt: now, updatedAt: now });
    }
  };

  const openEditInvoice = (inv: Invoice) => {
    setEditing(inv);
    setEditDiscount(String(inv.billing.discount));
    setEditExtraCharges(String(inv.billing.extraCharges));
    setEditToll(String(inv.billing.tollCharges));
    setEditParking(String(inv.billing.parkingCharges));
    setEditNotes(inv.notes || '');
    setCorrectionReason('');
    setEditError('');
  };

  const saveEditInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditError('');
    if (editing.status === 'Finalized' && !correctionReason.trim()) {
      setEditError('Please enter a correction reason. Finalized invoice changes are recorded in the audit log.');
      return;
    }

    const b = editing.billing;
    const recomputed = computeBilling({
      billingMethod: b.billingMethod,
      startingKm: b.startingKm,
      endingKm: b.endingKm,
      ratePerKm: b.ratePerKm,
      packageId: b.packageId,
      packageName: b.packageName,
      packagePrice: b.packagePrice,
      includedKm: b.includedKm,
      includedHours: b.includedHours,
      actualHours: b.actualHours,
      extraKmRate: b.extraKmRate,
      extraHourRate: b.extraHourRate,
      driverAllowance: b.driverAllowance,
      nightCharges: b.nightCharges,
      fuelCharges: b.fuelCharges,
      tollCharges: Math.max(0, parseFloat(editToll) || 0),
      parkingCharges: Math.max(0, parseFloat(editParking) || 0),
      extraCharges: Math.max(0, parseFloat(editExtraCharges) || 0),
      discount: Math.max(0, parseFloat(editDiscount) || 0),
      gstEnabled: b.gstEnabled,
      gstRate: b.gstRate,
    });

    await db.transaction('rw', [db.invoices, db.payments, db.auditLogs], async () => {
      const prevTotal = editing.totalBill;
      const now = new Date().toISOString();
      await db.invoices.put({
        ...editing,
        billing: recomputed,
        totalBill: recomputed.finalBill,
        notes: editNotes.trim() || undefined,
        revision: editing.revision + 1,
        updatedAt: now,
      });
      await recalculateInvoiceBalanceInTx(editing.id);
      await db.auditLogs.put({
        id: `LOG-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        timestamp: now,
        entityType: 'invoice',
        entityId: editing.id,
        action: editing.status === 'Finalized' ? 'CORRECTION_REVISION' : 'EDIT_DRAFT',
        summary:
          editing.status === 'Finalized'
            ? `Rev ${editing.revision + 1}: ${correctionReason.trim()}`
            : `Updated draft invoice ${editing.invoiceNumber}`,
        previousValue: formatINR(prevTotal),
        newValue: formatINR(recomputed.finalBill),
      });
    });

    toast('success', `Invoice ${editing.invoiceNumber} updated (Rev ${editing.revision + 1}).`);
    setEditing(null);
    if (viewing?.id === editing.id) {
      const refreshed = await db.invoices.get(editing.id);
      if (refreshed) setViewing(refreshed);
    }
  };

  const handleGenerateFromBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBookingId) return;
    try {
      const inv = await createInvoiceFromBooking(
        selectedBookingId,
        genStatus,
        Math.max(0, parseFloat(prevBalanceInput) || 0)
      );
      toast('success', `Generated invoice ${inv.invoiceNumber}.`);
      setGenModal(false);
      setSelectedBookingId('');
      setPrevBalanceInput('0');
      setViewing(inv);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Failed to generate invoice.');
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="no-print">
        <PageHeader
          title="Billing & Invoices"
          description="Generate sequential A4 invoices, download PDFs, print, share, and track audit revisions."
          actions={
            <button
              type="button"
              onClick={() => {
                if (bookings.length === 0) {
                  toast('info', 'All active bookings already have invoices, or create a new booking first.');
                  navigate('new-booking');
                  return;
                }
                setSelectedBookingId(bookings[0].id);
                setGenModal(true);
              }}
              className={primaryBtnClass}
            >
              <FileText className="h-4 w-4" />
              <span>Generate Invoice</span>
            </button>
          }
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice no, customer, booking..."
              className={`${inputClass} pl-10`}
            />
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 overflow-x-auto">
            {(['ALL', 'UNPAID', 'PARTIALLY PAID', 'PAID', 'Draft'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === f
                    ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {f === 'ALL' ? 'All' : f === 'Draft' ? 'Drafts' : f}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title={invoices.length === 0 ? 'No invoices generated yet' : 'No matching invoices'}
            description={
              invoices.length === 0
                ? 'Generate an invoice from any booking to download a professional A4 PDF and track payments.'
                : 'Try adjusting your search or filter.'
            }
            action={
              invoices.length === 0 ? (
                <button type="button" onClick={() => navigate('new-booking')} className={primaryBtnClass}>
                  Create Booking &amp; Invoice
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className={`${cardClass} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/8 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3 text-right">Total Bill</th>
                    <th className="px-4 py-3 text-right hidden sm:table-cell">Received</th>
                    <th className="px-4 py-3 text-right">Balance</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/6">
                  {filtered.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                          {inv.invoiceNumber}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {formatDateDDMMYYYY(inv.invoiceDate)} · {inv.status}
                          {inv.revision > 1 ? ` · Rev ${inv.revision}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {inv.customerSnapshot.fullName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                          {inv.pickupLocation} → {inv.dropLocation}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(inv.totalBill)}
                      </td>
                      <td className="px-4 py-3 text-right hidden sm:table-cell font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatINR(inv.amountReceived)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(inv.remainingBalance)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-semibold ${statusTextColor(inv.paymentStatus)}`}>
                          {inv.paymentStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewing(inv)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            title="View / Print invoice"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(inv)}
                            className="p-2 rounded-lg text-amber-700 dark:text-[#F5B700] hover:bg-amber-500/10 cursor-pointer"
                            title="Download PDF"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          {inv.remainingBalance > 0 && inv.status !== 'Cancelled' && (
                            <button
                              type="button"
                              onClick={() => onOpenPaymentForInvoice(inv.id)}
                              className="p-2 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                              title="Record payment"
                            >
                              <IndianRupee className="h-4 w-4" />
                            </button>
                          )}
                          {inv.amountReceived > 0 && (
                            <button
                              type="button"
                              onClick={() => onOpenRefundForInvoice(inv.id)}
                              className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                              title="Issue refund"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditInvoice(inv)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                            title={inv.status === 'Draft' ? 'Edit draft' : 'Record audited correction'}
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Generate Invoice From Booking Modal */}
      <Modal
        open={genModal}
        onClose={() => setGenModal(false)}
        title="Generate Invoice from Booking"
        subtitle="Creates a unique sequential invoice number."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleGenerateFromBooking} className="space-y-4">
          <div>
            <label className={labelClass}>Select Unbilled Booking *</label>
            <select
              required
              value={selectedBookingId}
              onChange={(e) => setSelectedBookingId(e.target.value)}
              className={inputClass}
            >
              <option value="">Select booking...</option>
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.id} — {b.customerNameSnapshot} ({formatINR(b.billing.finalBill)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Previous Pending Balance (Optional ₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={prevBalanceInput}
              onChange={(e) => setPrevBalanceInput(e.target.value)}
              className={`${inputClass} font-mono tabular-nums`}
            />
          </div>
          <div>
            <label className={labelClass}>Invoice Status</label>
            <select
              value={genStatus}
              onChange={(e) => setGenStatus(e.target.value as 'Draft' | 'Finalized')}
              className={inputClass}
            >
              <option value="Finalized">Finalized</option>
              <option value="Draft">Draft</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setGenModal(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Generate Invoice
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit / Revision Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={
          editing?.status === 'Draft'
            ? `Edit Draft · ${editing.invoiceNumber}`
            : `Audited Correction · ${editing?.invoiceNumber}`
        }
        subtitle={
          editing?.status === 'Finalized'
            ? 'Finalized invoices are preserved in the audit log with reason and revision history.'
            : 'Update draft charges before finalizing.'
        }
        maxWidth="max-w-lg"
      >
        {editing && (
          <form onSubmit={saveEditInvoice} className="space-y-4">
            {editError && (
              <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
                {editError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Toll Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={editToll} onChange={(e) => setEditToll(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Parking Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={editParking} onChange={(e) => setEditParking(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Extra Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={editExtraCharges} onChange={(e) => setEditExtraCharges(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Discount (₹)</label>
                <input type="number" step="0.01" min="0" value={editDiscount} onChange={(e) => setEditDiscount(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
            </div>
            <div>
              <label className={labelClass}>Invoice Notes</label>
              <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className={inputClass} />
            </div>
            {editing.status === 'Finalized' && (
              <div>
                <label className={labelClass}>Correction Reason (Required for Audit Trail) *</label>
                <input
                  type="text"
                  required
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="e.g., Added missing toll receipt ₹180"
                  className={inputClass}
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
              <button type="button" onClick={() => setEditing(null)} className={secondaryBtnClass}>
                Cancel
              </button>
              <button type="submit" className={primaryBtnClass}>
                Save Revision
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* A4 Invoice View / Print Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-0 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="w-full max-w-4xl bg-white text-slate-900 rounded-none sm:rounded-xl shadow-2xl overflow-hidden my-auto print-sheet">
            {/* Toolbar (hidden on print) */}
            <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-[#070B14] px-4 py-3 text-white">
              <div className="flex items-center gap-2 text-sm font-mono font-semibold text-[#F5B700]">
                <span>{viewing.invoiceNumber}</span>
                <span className="text-slate-400">·</span>
                <span className="text-xs font-sans text-slate-200">{viewing.status} (Rev {viewing.revision})</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {viewing.status === 'Draft' && (
                  <button
                    type="button"
                    onClick={() => handleFinalize(viewing)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Finalize
                  </button>
                )}
                {viewing.remainingBalance > 0 && viewing.status !== 'Cancelled' && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = viewing.id;
                      setViewing(null);
                      onOpenPaymentForInvoice(id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B700] px-3 py-1.5 text-xs font-semibold text-[#070B14] hover:bg-[#FACC15] cursor-pointer"
                  >
                    <IndianRupee className="h-3.5 w-3.5" /> Record Payment
                  </button>
                )}
                {viewing.amountReceived > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = viewing.id;
                      setViewing(null);
                      onOpenRefundForInvoice(id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/50 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Refund
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(viewing)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium hover:bg-white/10 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> PDF
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium hover:bg-white/10 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={() => handleShare(viewing)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium hover:bg-white/10 cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5" /> Share
                </button>
                <button
                  type="button"
                  onClick={() => setViewing(null)}
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-medium hover:bg-white/10 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {/* A4 Sheet Content */}
            <div className="p-6 sm:p-8 max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b-2 border-[#F5B700] pb-5">
                <div className="flex items-start gap-3">
                  <BrandLogo
                    compact
                    logoDataUrl={viewing.businessSnapshot.logoDataUrl}
                    businessName={viewing.businessSnapshot.businessName}
                  />
                  <div>
                    <h2 className="font-display text-xl font-extrabold tracking-wide text-slate-900">
                      {viewing.businessSnapshot.businessName}
                    </h2>
                    {viewing.businessSnapshot.businessAddress && (
                      <p className="text-xs text-slate-600 max-w-xs mt-0.5">{viewing.businessSnapshot.businessAddress}</p>
                    )}
                    <p className="text-xs text-slate-600 mt-0.5">
                      {[
                        viewing.businessSnapshot.ownerName && `Prop: ${viewing.businessSnapshot.ownerName}`,
                        viewing.businessSnapshot.contactNumber && `Ph: ${viewing.businessSnapshot.contactNumber}`,
                        viewing.billing.gstEnabled && settings.gstNumber && `GSTIN: ${settings.gstNumber}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-xs font-bold tracking-widest text-amber-700">
                    {viewing.status === 'Draft' ? 'DRAFT INVOICE' : 'TAX INVOICE'}
                  </div>
                  <div className="font-mono text-lg font-bold text-slate-900">{viewing.invoiceNumber}</div>
                  <div className="text-xs text-slate-600 font-mono">
                    Date: {formatDateDDMMYYYY(viewing.invoiceDate)} · Booking: {viewing.bookingId}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-5 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
                  <div className="font-bold text-slate-500 mb-1">Billed To</div>
                  <div className="text-sm font-bold text-slate-900">{viewing.customerSnapshot.fullName}</div>
                  <div className="font-mono text-slate-700 mt-0.5">{viewing.customerSnapshot.mobile}</div>
                  <div className="text-slate-600 mt-0.5">
                    {[
                      viewing.customerSnapshot.address,
                      viewing.customerSnapshot.city,
                      viewing.customerSnapshot.state,
                      viewing.customerSnapshot.pinCode,
                    ]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5">
                  <div className="font-bold text-slate-500 mb-1">Trip &amp; Vehicle Details</div>
                  <div>Journey Date: <span className="font-mono font-medium">{formatDateDDMMYYYY(viewing.journeyDate)}</span></div>
                  <div>Vehicle: <span className="font-medium">{viewing.vehicleSnapshot.name} ({viewing.vehicleSnapshot.registrationNumber})</span></div>
                  <div>Route: <span className="font-medium">{viewing.pickupLocation} → {viewing.dropLocation}</span></div>
                  <div>
                    Odometer: <span className="font-mono">{formatNumber(viewing.billing.startingKm, 1)} → {formatNumber(viewing.billing.endingKm, 1)} ({formatNumber(viewing.billing.totalKm, 2)} km)</span>
                  </div>
                </div>
              </div>

              <table className="w-full text-xs border border-slate-200 mb-5">
                <thead className="bg-[#0B1120] text-[#F5B700]">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-semibold">Description</th>
                    <th className="px-3 py-2.5 text-left font-semibold">Details</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="px-3 py-2 font-semibold">
                      {viewing.billing.billingMethod === 'per_km'
                        ? 'Basic Rental (Per KM)'
                        : `Package Base (${viewing.billing.packageName || 'Fixed'})`}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {viewing.billing.billingMethod === 'per_km'
                        ? `${formatNumber(viewing.billing.totalKm, 2)} km × ${formatINR(viewing.billing.ratePerKm)}/km`
                        : `${formatNumber(viewing.billing.includedKm, 0)} km / ${formatNumber(viewing.billing.includedHours, 1)} hrs`}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.basicRent)}</td>
                  </tr>
                  {viewing.billing.extraKmCharge > 0 && (
                    <tr>
                      <td className="px-3 py-2 font-semibold">Extra KM Charge</td>
                      <td className="px-3 py-2 font-mono text-slate-600">{viewing.billing.extraKm} km × {formatINR(viewing.billing.extraKmRate)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.extraKmCharge)}</td>
                    </tr>
                  )}
                  {viewing.billing.extraHourCharge > 0 && (
                    <tr>
                      <td className="px-3 py-2 font-semibold">Extra Hour Charge</td>
                      <td className="px-3 py-2 font-mono text-slate-600">{viewing.billing.extraHours} hrs × {formatINR(viewing.billing.extraHourRate)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.extraHourCharge)}</td>
                    </tr>
                  )}
                  {viewing.billing.driverAllowance > 0 && (
                    <tr><td className="px-3 py-2 font-semibold">Driver Allowance</td><td className="px-3 py-2 text-slate-500">Applicable allowance</td><td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.driverAllowance)}</td></tr>
                  )}
                  {viewing.billing.nightCharges > 0 && (
                    <tr><td className="px-3 py-2 font-semibold">Night Charges</td><td className="px-3 py-2 text-slate-500">Night halt / driving</td><td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.nightCharges)}</td></tr>
                  )}
                  {viewing.billing.fuelCharges > 0 && (
                    <tr><td className="px-3 py-2 font-semibold">Fuel Charges</td><td className="px-3 py-2 text-slate-500">Additional fuel</td><td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.fuelCharges)}</td></tr>
                  )}
                  {viewing.billing.tollCharges > 0 && (
                    <tr><td className="px-3 py-2 font-semibold">Toll Charges</td><td className="px-3 py-2 text-slate-500">Highway tolls</td><td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.tollCharges)}</td></tr>
                  )}
                  {viewing.billing.parkingCharges > 0 && (
                    <tr><td className="px-3 py-2 font-semibold">Parking Charges</td><td className="px-3 py-2 text-slate-500">Parking</td><td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.parkingCharges)}</td></tr>
                  )}
                  {viewing.billing.extraCharges > 0 && (
                    <tr><td className="px-3 py-2 font-semibold">Extra Charges</td><td className="px-3 py-2 text-slate-500">Miscellaneous</td><td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(viewing.billing.extraCharges)}</td></tr>
                  )}
                </tbody>
              </table>

              <div className="flex flex-col sm:flex-row justify-between gap-6">
                <div className="text-xs space-y-2 max-w-xs">
                  <div>
                    <span className="font-bold text-slate-500">Payment Status: </span>
                    <span className={`font-bold ${viewing.paymentStatus === 'PAID' ? 'text-emerald-700' : viewing.paymentStatus === 'PARTIALLY PAID' ? 'text-amber-700' : 'text-red-700'}`}>
                      {viewing.paymentStatus}
                    </span>
                  </div>
                  {viewing.notes && <p className="text-slate-600">Notes: {viewing.notes}</p>}
                  {viewingPayments.length > 0 && (
                    <div className="pt-2">
                      <div className="font-bold text-slate-700 mb-1">Payments Recorded</div>
                      <ul className="space-y-1 text-slate-600 font-mono">
                        {viewingPayments.map((p) => (
                          <li key={p.id}>
                            {formatDateDDMMYYYY(p.paymentDate)} · {p.entryType} ({p.method}) · {p.entryType === 'Refund' ? '-' : ''}
                            {formatINR(p.amount)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="w-full sm:w-72 text-xs space-y-1.5">
                  <div className="flex justify-between"><span>Subtotal</span><span className="font-mono tabular-nums">{formatINR(viewing.billing.subtotal)}</span></div>
                  {viewing.billing.discount > 0 && (
                    <div className="flex justify-between text-emerald-700"><span>Discount</span><span className="font-mono tabular-nums">-{formatINR(viewing.billing.discount)}</span></div>
                  )}
                  {viewing.billing.gstEnabled && (
                    <div className="flex justify-between"><span>GST ({viewing.billing.gstRate}%)</span><span className="font-mono tabular-nums">{formatINR(viewing.billing.gstAmount)}</span></div>
                  )}
                  <div className="flex justify-between bg-[#0B1120] text-[#F5B700] px-2.5 py-2 font-bold text-sm rounded">
                    <span>Total Bill</span>
                    <span className="font-mono tabular-nums">{formatINR(viewing.totalBill)}</span>
                  </div>
                  {viewing.previousBalance > 0 && (
                    <div className="flex justify-between"><span>Previous Balance</span><span className="font-mono tabular-nums">{formatINR(viewing.previousBalance)}</span></div>
                  )}
                  <div className="flex justify-between"><span>Amount Received</span><span className="font-mono tabular-nums text-emerald-700 font-semibold">{formatINR(viewing.amountReceived)}</span></div>
                  <div className="flex justify-between border-t border-slate-300 pt-1.5 font-bold text-slate-900">
                    <span>{viewing.excessAmount > 0 ? 'Excess / Credit' : 'Remaining Balance'}</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(viewing.excessAmount > 0 ? viewing.excessAmount : viewing.remainingBalance)}
                    </span>
                  </div>
                </div>
              </div>

              {viewingLogs.length > 0 && (
                <div className="no-print mt-6 pt-4 border-t border-slate-200">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 mb-2">
                    <History className="h-3.5 w-3.5" /> Audit Trail ({viewingLogs.length})
                  </div>
                  <ul className="space-y-1 text-[11px] text-slate-500">
                    {viewingLogs.map((l) => (
                      <li key={l.id}>
                        <span className="font-mono">{l.timestamp.slice(0, 16).replace('T', ' ')}</span> · {l.summary}
                        {l.previousValue && l.newValue ? ` (${l.previousValue} → ${l.newValue})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-8 pt-4 border-t border-slate-200 text-center text-xs text-slate-500">
                {viewing.businessSnapshot.invoiceFooter || 'Thank you for riding with Ertiga Taxi Rental.'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
