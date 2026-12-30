import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { Download, IndianRupee, Plus, RotateCcw, Search, Wallet } from 'lucide-react';
import { db, recordBookingAdvanceRefund, recordPaymentTransaction } from '../db/database';
import type { NavSection, Payment, PaymentEntryType, PaymentMethod } from '../types/models';
import { addMoney, formatDateDDMMYYYY, formatINR, round2, subMoney, todayISO } from '../lib/money';
import { generatePaymentReceiptPdf } from '../lib/pdf';
import { downloadCsv } from '../lib/export';
import {
  cardClass,
  EmptyState,
  inputClass,
  labelClass,
  Modal,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../components/UI';

const METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Bank Transfer', 'Other'];
const ENTRY_TYPES: PaymentEntryType[] = ['Advance', 'Partial', 'Full', 'Refund'];

interface Props {
  preselectedInvoiceId?: string | null;
  preselectedMode?: 'payment' | 'refund';
  onClearPreselectedInvoice: () => void;
  navigate: (section: NavSection) => void;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const PaymentsPage: React.FC<Props> = ({
  preselectedInvoiceId,
  preselectedMode = 'payment',
  onClearPreselectedInvoice,
  navigate,
  toast,
}) => {
  const payments = useLiveQuery(() => db.payments.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const bookings = useLiveQuery(() => db.bookings.orderBy('createdAt').reverse().toArray(), []) ?? [];

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | 'Payments' | 'Refunds'>('All');
  const [methodFilter, setMethodFilter] = useState<'All' | PaymentMethod>('All');
  const [modalOpen, setModalOpen] = useState(false);

  const [refundSourceType, setRefundSourceType] = useState<'invoice' | 'booking'>('invoice');
  const [invoiceId, setInvoiceId] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [entryType, setEntryType] = useState<PaymentEntryType>('Partial');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [allowExcess, setAllowExcess] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (preselectedInvoiceId) {
      const inv = invoices.find((i) => i.id === preselectedInvoiceId);
      setRefundSourceType('invoice');
      setInvoiceId(preselectedInvoiceId);
      setBookingId('');
      if (preselectedMode === 'refund') {
        setEntryType('Refund');
        setAmount(inv && inv.amountReceived > 0 ? String(inv.amountReceived) : '');
        const invPayments = payments.filter((p) => p.invoiceId === preselectedInvoiceId && p.entryType !== 'Refund');
        if (invPayments[0]) setMethod(invPayments[0].method);
      } else {
        setEntryType('Full');
        if (inv && inv.remainingBalance > 0) {
          setAmount(String(inv.remainingBalance));
        }
      }
      setAllowExcess(false);
      setFormError('');
      setModalOpen(true);
      onClearPreselectedInvoice();
    }
  }, [preselectedInvoiceId, preselectedMode, invoices, payments, onClearPreselectedInvoice]);

  const selectedInvoice = invoices.find((i) => i.id === invoiceId);

  const refundableBookings = useMemo(() => {
    return bookings
      .filter((b) => !b.invoiceId)
      .map((b) => {
        const advTotal = addMoney(Math.max(0, round2(b.advanceCash || 0)), Math.max(0, round2(b.advanceUpi || 0)));
        const preRows = payments.filter((p) => !p.invoiceId && p.invoiceNumber === b.id);
        const alreadyRef = preRows
          .filter((p) => p.entryType === 'Refund')
          .reduce((s, p) => addMoney(s, p.amount), 0);
        const remaining = b.advanceRefunded ? 0 : Math.max(0, subMoney(advTotal, alreadyRef));
        return { booking: b, advTotal, alreadyRef, remaining };
      })
      .filter((item) => item.remaining > 0.001);
  }, [bookings, payments]);

  const selectedBookingInfo = refundableBookings.find((r) => r.booking.id === bookingId);
  const refundableInvoices = useMemo(
    () => invoices.filter((i) => i.amountReceived > 0.001),
    [invoices]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (typeFilter === 'Refunds' && p.entryType !== 'Refund') return false;
      if (typeFilter === 'Payments' && p.entryType === 'Refund') return false;
      if (methodFilter !== 'All' && p.method !== methodFilter) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.customerNameSnapshot.toLowerCase().includes(q) ||
        (p.referenceNumber && p.referenceNumber.toLowerCase().includes(q))
      );
    });
  }, [payments, typeFilter, methodFilter, search]);

  const totalCollected = useMemo(
    () =>
      payments.reduce(
        (sum, p) => (p.entryType === 'Refund' ? addMoney(sum, -p.amount) : addMoney(sum, p.amount)),
        0
      ),
    [payments]
  );

  const totalCash = useMemo(
    () =>
      payments
        .filter((p) => p.method === 'Cash')
        .reduce((sum, p) => (p.entryType === 'Refund' ? addMoney(sum, -p.amount) : addMoney(sum, p.amount)), 0),
    [payments]
  );

  const totalUpi = useMemo(
    () =>
      payments
        .filter((p) => p.method === 'UPI')
        .reduce((sum, p) => (p.entryType === 'Refund' ? addMoney(sum, -p.amount) : addMoney(sum, p.amount)), 0),
    [payments]
  );

  const totalRefunded = useMemo(
    () => payments.filter((p) => p.entryType === 'Refund').reduce((sum, p) => addMoney(sum, p.amount), 0),
    [payments]
  );

  const totalPending = useMemo(
    () =>
      invoices
        .filter((i) => i.status !== 'Cancelled')
        .reduce((sum, i) => addMoney(sum, i.remainingBalance), 0),
    [invoices]
  );

  const openRefundModal = () => {
    setFormError('');
    setAllowExcess(false);
    setEntryType('Refund');
    setReferenceNumber('');
    setNotes('');
    setPaymentDate(todayISO());

    if (refundableInvoices.length > 0) {
      const inv = refundableInvoices[0];
      setRefundSourceType('invoice');
      setInvoiceId(inv.id);
      setBookingId('');
      setAmount(String(inv.amountReceived));
      const p = payments.find((row) => row.invoiceId === inv.id && row.entryType !== 'Refund');
      setMethod(p?.method || 'Cash');
      setModalOpen(true);
      return;
    }
    if (refundableBookings.length > 0) {
      const bInfo = refundableBookings[0];
      setRefundSourceType('booking');
      setBookingId(bInfo.booking.id);
      setInvoiceId('');
      setAmount(String(bInfo.remaining));
      setMethod((bInfo.booking.advanceCash || 0) >= (bInfo.booking.advanceUpi || 0) ? 'Cash' : 'UPI');
      setModalOpen(true);
      return;
    }
    toast('info', 'No received payments or booking advances available to refund.');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const amt = parseFloat(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setFormError('Enter a valid amount greater than ₹0.');
      return;
    }

    try {
      if (entryType === 'Refund' && refundSourceType === 'booking') {
        if (!bookingId) {
          setFormError('Please select a booking.');
          return;
        }
        const res = await recordBookingAdvanceRefund({
          bookingId,
          amount: amt,
          paymentDate,
          method,
          referenceNumber,
          notes,
        });
        toast(
          'success',
          `Refund of ${formatINR(res.payment.amount)} via ${method} recorded for ${bookingId}. Remaining advance: ${formatINR(res.remainingAdvance)}.`
        );
      } else {
        if (!invoiceId) {
          setFormError('Please select an invoice.');
          return;
        }
        const res = await recordPaymentTransaction({
          invoiceId,
          amount: amt,
          paymentDate,
          method,
          entryType,
          referenceNumber,
          notes,
          allowExcess,
        });
        toast(
          'success',
          `${entryType} of ${formatINR(res.payment.amount)} recorded for ${res.invoice.invoiceNumber}. Status: ${res.invoice.paymentStatus}.`
        );
      }
      setModalOpen(false);
      setAmount('');
      setReferenceNumber('');
      setNotes('');
      setAllowExcess(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to record transaction.');
    }
  };

  const handleDownloadReceipt = async (p: Payment) => {
    if (!p.invoiceId) {
      toast('info', 'No invoice is linked to this cancelled booking advance/refund.');
      return;
    }
    const inv = invoices.find((i) => i.id === p.invoiceId) ?? (await db.invoices.get(p.invoiceId));
    if (!inv) {
      toast('error', 'Linked invoice not found.');
      return;
    }
    const doc = generatePaymentReceiptPdf(p, inv);
    doc.save(`${p.id}.pdf`);
    toast('success', `Downloaded receipt ${p.id}.pdf`);
  };

  const handleExportCsv = () => {
    downloadCsv(
      `ertiga-payments-${todayISO()}.csv`,
      ['Receipt ID', 'Date', 'Invoice No.', 'Customer', 'Entry Type', 'Method', 'Reference', 'Amount (INR)', 'Notes'],
      filtered.map((p) => [
        p.id,
        formatDateDDMMYYYY(p.paymentDate),
        p.invoiceNumber,
        p.customerNameSnapshot,
        p.entryType,
        p.method,
        p.referenceNumber || '',
        (p.entryType === 'Refund' ? -p.amount : p.amount).toFixed(2),
        p.notes || '',
      ])
    );
    toast('success', `Exported ${filtered.length} payment record(s).`);
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Payments"
        description="Record advance, partial, full payments, or refunds with strict balance validation."
        actions={
          <>
            {payments.length > 0 && (
              <button type="button" onClick={handleExportCsv} className={secondaryBtnClass}>
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </button>
            )}
            <button type="button" onClick={openRefundModal} className={secondaryBtnClass}>
              <RotateCcw className="h-4 w-4 text-red-600 dark:text-red-400" />
              <span>Record Refund</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (invoices.length === 0) {
                  toast('info', 'Generate an invoice first to record payments.');
                  navigate('invoices');
                  return;
                }
                const activeInvoices = invoices.filter((i) => i.status !== 'Cancelled');
                if (activeInvoices.length === 0) {
                  toast('info', 'No active invoices available for payment.');
                  return;
                }
                const firstUnpaid = activeInvoices.find((i) => i.remainingBalance > 0) ?? activeInvoices[0];
                setRefundSourceType('invoice');
                setInvoiceId(firstUnpaid.id);
                setBookingId('');
                setAmount(firstUnpaid.remainingBalance > 0 ? String(firstUnpaid.remainingBalance) : '');
                setEntryType('Partial');
                setAllowExcess(false);
                setFormError('');
                setModalOpen(true);
              }}
              className={primaryBtnClass}
            >
              <Plus className="h-4 w-4" />
              <span>Record Payment</span>
            </button>
          </>
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 mb-6">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Net Collected</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(totalCollected)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Cash Collected</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatINR(totalCash)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">UPI Collected</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
            {formatINR(totalUpi)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Refunded</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {formatINR(totalRefunded)}
          </div>
        </div>
        <div className={`${cardClass} p-4 col-span-2 lg:col-span-1`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Pending Across Invoices</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {formatINR(totalPending)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-5">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 w-fit shrink-0">
          {(['All', 'Payments', 'Refunds'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                typeFilter === t
                  ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search receipt, invoice, customer, ref..."
            className={`${inputClass} pl-10`}
          />
        </div>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value as 'All' | PaymentMethod)}
          className={`${inputClass} sm:w-44`}
        >
          <option value="All">All Methods</option>
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Wallet className="h-6 w-6" />}
          title={payments.length === 0 ? 'No payments recorded yet' : 'No matching payments'}
          description="Record advance, partial, or full payments against invoices to automatically update remaining balances."
          action={
            invoices.length > 0 ? (
              <button type="button" onClick={() => setModalOpen(true)} className={primaryBtnClass}>
                <IndianRupee className="h-4 w-4" /> Record First Payment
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
                  <th className="px-4 py-3">Receipt / Date</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Type / Method</th>
                  <th className="px-4 py-3 hidden md:table-cell">Reference</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/6">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">{p.id}</div>
                      <div className="text-xs font-mono text-slate-500">{formatDateDDMMYYYY(p.paymentDate)}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {p.invoiceNumber}
                    </td>
                    <td className="px-4 py-3 text-slate-900 dark:text-slate-100">{p.customerNameSnapshot}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {p.entryType} · {p.method}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell font-mono text-xs text-slate-500">
                      {p.referenceNumber || '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        p.entryType === 'Refund'
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {p.entryType === 'Refund' ? '-' : '+'}
                      {formatINR(p.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {p.invoiceId ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadReceipt(p)}
                          className="p-2 rounded-lg text-amber-700 dark:text-[#F5B700] hover:bg-amber-500/10 cursor-pointer"
                          title="Download PDF receipt"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Record Payment or Refund"
        subtitle="Automatically recalculates invoice balance and payment status."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          {entryType === 'Refund' && (
            <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 w-fit">
              <button
                type="button"
                onClick={() => {
                  setRefundSourceType('invoice');
                  setBookingId('');
                  const inv = refundableInvoices[0];
                  setInvoiceId(inv?.id || '');
                  setAmount(inv ? String(inv.amountReceived) : '');
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  refundSourceType === 'invoice'
                    ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Invoice ({refundableInvoices.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setRefundSourceType('booking');
                  setInvoiceId('');
                  const bInfo = refundableBookings[0];
                  setBookingId(bInfo?.booking.id || '');
                  setAmount(bInfo ? String(bInfo.remaining) : '');
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  refundSourceType === 'booking'
                    ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Booking Advance ({refundableBookings.length})
              </button>
            </div>
          )}

          {entryType === 'Refund' && refundSourceType === 'booking' ? (
            <>
              <div>
                <label className={labelClass}>Booking Advance *</label>
                <select
                  required
                  value={bookingId}
                  onChange={(e) => {
                    setBookingId(e.target.value);
                    const info = refundableBookings.find((r) => r.booking.id === e.target.value);
                    if (info) {
                      setAmount(String(info.remaining));
                      setMethod((info.booking.advanceCash || 0) >= (info.booking.advanceUpi || 0) ? 'Cash' : 'UPI');
                    }
                  }}
                  className={inputClass}
                >
                  <option value="">Select booking...</option>
                  {refundableBookings.map((r) => (
                    <option key={r.booking.id} value={r.booking.id}>
                      {r.booking.id} — {r.booking.customerNameSnapshot} (Refundable: {formatINR(r.remaining)})
                    </option>
                  ))}
                </select>
              </div>
              {selectedBookingInfo && (
                <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs">
                  <div>
                    <span className="text-slate-500 block">Advance Paid</span>
                    <span className="font-mono font-bold tabular-nums">{formatINR(selectedBookingInfo.advTotal)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Refunded</span>
                    <span className="font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                      {formatINR(selectedBookingInfo.alreadyRef)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Refundable</span>
                    <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatINR(selectedBookingInfo.remaining)}
                    </span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div>
                <label className={labelClass}>Invoice *</label>
                <select
                  required
                  value={invoiceId}
                  onChange={(e) => {
                    setInvoiceId(e.target.value);
                    const inv = invoices.find((i) => i.id === e.target.value);
                    if (inv) {
                      setAmount(entryType === 'Refund' ? String(inv.amountReceived) : String(inv.remainingBalance));
                    }
                  }}
                  className={inputClass}
                >
                  <option value="">Select invoice...</option>
                  {(entryType === 'Refund' ? refundableInvoices : invoices.filter((i) => i.status !== 'Cancelled')).map(
                    (i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} — {i.customerSnapshot.fullName} (
                        {entryType === 'Refund'
                          ? `Paid: ${formatINR(i.amountReceived)}${i.status === 'Cancelled' ? ' · Cancelled' : ''}`
                          : `Due: ${formatINR(i.remainingBalance)}`}
                        )
                      </option>
                    )
                  )}
                </select>
              </div>

              {selectedInvoice && (
                <div className="grid grid-cols-3 gap-3 rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs">
                  <div>
                    <span className="text-slate-500 block">Total Bill</span>
                    <span className="font-mono font-bold tabular-nums">{formatINR(selectedInvoice.totalBill)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Received</span>
                    <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatINR(selectedInvoice.amountReceived)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Remaining</span>
                    <span className="font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                      {formatINR(selectedInvoice.remainingBalance)}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Entry Type</label>
              <select
                value={entryType}
                onChange={(e) => {
                  const next = e.target.value as PaymentEntryType;
                  setEntryType(next);
                  if (next !== 'Refund') {
                    setRefundSourceType('invoice');
                    setBookingId('');
                    if (selectedInvoice) setAmount(String(selectedInvoice.remainingBalance));
                  } else if (selectedInvoice) {
                    setAmount(String(selectedInvoice.amountReceived));
                  }
                }}
                className={inputClass}
              >
                {ENTRY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Payment Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className={inputClass}
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Amount (₹) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Payment Date *</label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Reference / UTR Number</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="UPI Ref, cheque/NEFT number, etc."
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Notes</label>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
            </div>
          </div>

          {entryType !== 'Refund' && (
            <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={allowExcess}
                onChange={(e) => setAllowExcess(e.target.checked)}
                className="mt-0.5 accent-[#F5B700]"
              />
              <span>Allow excess payment above remaining balance (records credit for future refund).</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
            <button type="button" onClick={() => setModalOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              {entryType === 'Refund' ? 'Record Refund' : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
