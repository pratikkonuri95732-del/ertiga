import React, { useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { Edit3, Eye, FileText, Plus, RotateCcw, Route, Search } from 'lucide-react';
import {
  cancelTripWithAdvanceRefund,
  createInvoiceFromBooking,
  db,
  getRefundableAdvanceForBooking,
  recordBookingAdvanceRefund,
  recordPaymentTransaction,
  writeAuditLog,
  type RefundableAdvanceSummary,
} from '../db/database';
import type { Booking, NavSection, PaymentMethod, TripStatus } from '../types/models';
import {
  addMoney,
  formatDateDDMMYYYY,
  formatDateTimeDisplay,
  formatINR,
  formatNumber,
  round2,
  subMoney,
  todayISO,
} from '../lib/money';
import {
  cardClass,
  ConfirmDialog,
  EmptyState,
  inputClass,
  labelClass,
  Modal,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
  statusTextColor,
} from '../components/UI';

interface Props {
  onEditBooking: (bookingId: string) => void;
  navigate: (section: NavSection) => void;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const TripsPage: React.FC<Props> = ({ onEditBooking, navigate, toast }) => {
  const bookings = useLiveQuery(() => db.bookings.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];

  const [tab, setTab] = useState<'All' | TripStatus>('All');
  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [customerFilter, setCustomerFilter] = useState('');
  const [viewing, setViewing] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    booking: Booking;
    refundable: RefundableAdvanceSummary;
  } | null>(null);

  // Manual Refund Modal state (partial or full)
  const [refundTarget, setRefundTarget] = useState<{
    booking: Booking;
    maxRefund: number;
    hasInvoice: boolean;
    invoiceNumber?: string;
  } | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('Cash');
  const [refundDate, setRefundDate] = useState(todayISO());
  const [refundRef, setRefundRef] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [refundError, setRefundError] = useState('');

  const refundableByBooking = useMemo(() => {
    const map = new Map<string, { maxRefund: number; hasInvoice: boolean; invoiceNumber?: string }>();
    for (const b of bookings) {
      if (b.invoiceId) {
        const inv = invoices.find((i) => i.id === b.invoiceId);
        if (inv && inv.amountReceived > 0.001) {
          map.set(b.id, { maxRefund: inv.amountReceived, hasInvoice: true, invoiceNumber: inv.invoiceNumber });
        }
      } else {
        const advTotal = addMoney(Math.max(0, round2(b.advanceCash || 0)), Math.max(0, round2(b.advanceUpi || 0)));
        const preRefunds = payments
          .filter((p) => !p.invoiceId && p.invoiceNumber === b.id && p.entryType === 'Refund')
          .reduce((s, p) => addMoney(s, p.amount), 0);
        const remaining = b.advanceRefunded ? 0 : Math.max(0, subMoney(advTotal, preRefunds));
        if (remaining > 0.001) {
          map.set(b.id, { maxRefund: remaining, hasInvoice: false });
        }
      }
    }
    return map;
  }, [bookings, invoices, payments]);

  const openRefundModal = (b: Booking) => {
    const info = refundableByBooking.get(b.id);
    if (!info || info.maxRefund <= 0) {
      toast('info', 'No refundable payment or advance remaining for this trip.');
      return;
    }
    setRefundTarget({ booking: b, ...info });
    setRefundAmount(String(info.maxRefund));
    setRefundMethod((b.advanceCash || 0) >= (b.advanceUpi || 0) ? 'Cash' : 'UPI');
    setRefundDate(todayISO());
    setRefundRef('');
    setRefundNotes(b.status === 'Cancelled' ? `Trip cancelled (${b.id})` : '');
    setRefundError('');
  };

  const handleIssueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    setRefundError('');
    const amt = parseFloat(refundAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setRefundError('Enter a valid refund amount greater than ₹0.');
      return;
    }
    try {
      if (refundTarget.hasInvoice && refundTarget.booking.invoiceId) {
        await recordPaymentTransaction({
          invoiceId: refundTarget.booking.invoiceId,
          amount: amt,
          paymentDate: refundDate,
          method: refundMethod,
          entryType: 'Refund',
          referenceNumber: refundRef,
          notes: refundNotes || `Refund for trip ${refundTarget.booking.id}`,
        });
        toast(
          'success',
          `Refund of ${formatINR(amt)} via ${refundMethod} recorded for ${refundTarget.invoiceNumber || refundTarget.booking.id}.`
        );
      } else {
        const res = await recordBookingAdvanceRefund({
          bookingId: refundTarget.booking.id,
          amount: amt,
          paymentDate: refundDate,
          method: refundMethod,
          referenceNumber: refundRef,
          notes: refundNotes || `Advance refund for trip ${refundTarget.booking.id}`,
        });
        if (viewing?.id === refundTarget.booking.id) setViewing(res.booking);
        toast(
          'success',
          `Refund of ${formatINR(amt)} via ${refundMethod} recorded for ${refundTarget.booking.id}. Remaining advance: ${formatINR(res.remainingAdvance)}.`
        );
      }
      setRefundTarget(null);
    } catch (err) {
      setRefundError(err instanceof Error ? err.message : 'Unable to record refund.');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (tab !== 'All' && b.status !== tab) return false;
      if (dateFilter && b.journeyDate !== dateFilter) return false;
      if (customerFilter && b.customerId !== customerFilter) return false;
      if (!q) return true;
      return (
        b.id.toLowerCase().includes(q) ||
        b.customerNameSnapshot.toLowerCase().includes(q) ||
        b.pickupLocation.toLowerCase().includes(q) ||
        b.dropLocation.toLowerCase().includes(q) ||
        b.vehicleRegSnapshot.toLowerCase().includes(q)
      );
    });
  }, [bookings, tab, dateFilter, customerFilter, search]);

  const requestCancelTrip = async (b: Booking) => {
    const refundable = await getRefundableAdvanceForBooking(b.id);
    setCancelTarget({ booking: b, refundable });
  };

  const confirmCancelTrip = async () => {
    if (!cancelTarget) return;
    const { booking } = cancelTarget;
    setCancelTarget(null);
    try {
      const res = await cancelTripWithAdvanceRefund(booking.id);
      if (res.refundedTotal > 0) {
        const parts = [
          res.refundedCash > 0 ? `Cash ${formatINR(res.refundedCash)}` : '',
          res.refundedUpi > 0 ? `UPI ${formatINR(res.refundedUpi)}` : '',
          res.refundedOther > 0 ? `Other ${formatINR(res.refundedOther)}` : '',
        ].filter(Boolean);
        toast(
          'success',
          `Trip ${booking.id} cancelled. Full advance refunded: ${formatINR(res.refundedTotal)}${parts.length ? ` (${parts.join(' · ')})` : ''}.`
        );
      } else {
        toast(
          'success',
          `Trip ${booking.id} cancelled.${res.cancelledInvoiceId ? ` Linked invoice ${res.cancelledInvoiceId} cancelled.` : ''}`
        );
      }
      if (viewing?.id === booking.id) setViewing(res.booking);
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Unable to cancel trip.');
    }
  };

  const updateStatus = async (b: Booking, nextStatus: TripStatus) => {
    if (nextStatus === 'Cancelled' && b.status !== 'Cancelled') {
      await requestCancelTrip(b);
      return;
    }
    if (b.status === nextStatus) return;

    const now = new Date().toISOString();
    await db.transaction('rw', [db.bookings, db.trips, db.auditLogs], async () => {
      await db.bookings.put({ ...b, status: nextStatus, updatedAt: now });
      const linked = await db.trips.where('bookingId').equals(b.id).first();
      if (linked) {
        await db.trips.put({ ...linked, status: nextStatus, updatedAt: now });
      }
    });
    await writeAuditLog('booking', b.id, 'STATUS_CHANGE', `Changed ${b.id} status from ${b.status} to ${nextStatus}`);
    if (b.status === 'Cancelled' && b.advanceRefunded && (b.advanceRefundedAmount || 0) > 0) {
      toast(
        'info',
        `Trip ${b.id} marked as ${nextStatus}. Previous advance refund (${formatINR(b.advanceRefundedAmount || 0)}) remains recorded in Payments.`
      );
    } else {
      toast('success', `Trip ${b.id} marked as ${nextStatus}.`);
    }
    if (viewing?.id === b.id) setViewing({ ...b, status: nextStatus });
  };

  const handleGenerateInvoice = async (b: Booking, mode: 'Draft' | 'Finalized') => {
    try {
      const inv = await createInvoiceFromBooking(b.id, mode, 0, b.notes || '');
      toast('success', `${mode} invoice ${inv.invoiceNumber} created.`);
      setViewing(null);
      navigate('invoices');
    } catch (err) {
      toast('error', err instanceof Error ? err.message : 'Unable to generate invoice.');
    }
  };

  const counts = useMemo(() => {
    const c = { All: bookings.length, Upcoming: 0, Ongoing: 0, Completed: 0, Cancelled: 0 };
    for (const b of bookings) c[b.status] += 1;
    return c;
  }, [bookings]);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Trips & Bookings"
        description="Track upcoming, ongoing, completed, and cancelled trips with instant invoicing."
        actions={
          <button type="button" onClick={() => navigate('new-booking')} className={primaryBtnClass}>
            <Plus className="h-4 w-4" />
            <span>New Booking</span>
          </button>
        }
      />

      {/* Status Tabs */}
      <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 mb-4 overflow-x-auto w-fit max-w-full">
        {(['All', 'Upcoming', 'Ongoing', 'Completed', 'Cancelled'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === t
                ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t} <span className="opacity-70 font-mono">({counts[t]})</span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, customer, route..."
            className={`${inputClass} pl-10`}
          />
        </div>
        <select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className={inputClass}>
          <option value="">All Customers</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={inputClass} />
          {dateFilter && (
            <button type="button" onClick={() => setDateFilter('')} className={`${secondaryBtnClass} text-xs px-3`}>
              Clear
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Route className="h-6 w-6" />}
          title={bookings.length === 0 ? 'No trips recorded yet' : 'No matching trips'}
          description={
            bookings.length === 0
              ? 'Create your first booking to track routes, odometer KM readings, durations, and billing.'
              : 'Adjust your status tab, search, or date filter.'
          }
          action={
            bookings.length === 0 ? (
              <button type="button" onClick={() => navigate('new-booking')} className={primaryBtnClass}>
                <Plus className="h-4 w-4" />
                <span>Create First Booking</span>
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
                  <th className="px-4 py-3">Booking / Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3 text-right hidden md:table-cell">KM</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Estimate</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/6">
                {filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{b.id}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {formatDateDDMMYYYY(b.journeyDate)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{b.customerNameSnapshot}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">{b.vehicleRegSnapshot}</div>
                    </td>
                    <td className="px-4 py-3 max-w-[220px]">
                      <div className="truncate text-slate-800 dark:text-slate-200">
                        {b.pickupLocation} → {b.dropLocation}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {b.tripType} · {b.billing.billingMethod === 'per_km' ? 'Per KM' : b.billing.packageName || 'Package'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right hidden md:table-cell font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatNumber(b.totalKm, 2)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-semibold ${statusTextColor(b.status)}`}>{b.status}</span>
                      {b.status === 'Cancelled' && b.advanceRefunded && (b.advanceRefundedAmount || 0) > 0 && (
                        <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                          Refunded {formatINR(b.advanceRefundedAmount || 0)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatINR(b.billing.finalBill)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setViewing(b)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="View trip details"
                          aria-label={`View ${b.id}`}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditBooking(b.id)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Edit booking"
                          aria-label={`Edit ${b.id}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {refundableByBooking.has(b.id) && (
                          <button
                            type="button"
                            onClick={() => openRefundModal(b)}
                            className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                            title="Issue refund"
                            aria-label={`Refund ${b.id}`}
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                        {!b.invoiceId && b.status !== 'Cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleGenerateInvoice(b, 'Finalized')}
                            className="p-2 rounded-lg text-amber-700 dark:text-[#F5B700] hover:bg-amber-500/10 cursor-pointer"
                            title="Generate invoice"
                            aria-label={`Invoice ${b.id}`}
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Trip Detail Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing ? `Trip Details · ${viewing.id}` : 'Trip Details'}
        subtitle={viewing ? `${viewing.tripType} · Journey ${formatDateDDMMYYYY(viewing.journeyDate)}` : undefined}
      >
        {viewing && (
          <div className="space-y-5 text-sm">
            <div className="grid grid-cols-2 gap-3 pb-4 border-b border-slate-200 dark:border-white/8">
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Customer</span>
                <span className="font-medium text-slate-900 dark:text-white">{viewing.customerNameSnapshot}</span>
                <span className="block text-xs font-mono text-slate-500">{viewing.customerMobileSnapshot}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Vehicle</span>
                <span className="font-medium text-slate-900 dark:text-white">{viewing.vehicleNameSnapshot}</span>
                <span className="block text-xs font-mono text-slate-500">{viewing.vehicleRegSnapshot}</span>
              </div>
              <div className="col-span-2">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Route</span>
                <span className="font-medium text-slate-900 dark:text-white">
                  {viewing.pickupLocation} → {viewing.dropLocation}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Odometer</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNumber(viewing.startingKm, 1)} → {formatNumber(viewing.endingKm, 1)} ({formatNumber(viewing.totalKm, 2)} km)
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Starting Date &amp; Time</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatDateTimeDisplay(viewing.startingTime)}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Ending Date &amp; Time</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatDateTimeDisplay(viewing.endingTime)}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Trip Duration</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNumber(viewing.tripDurationHours, 2)} hrs
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Driver</span>
                <span className="text-slate-900 dark:text-slate-100">{viewing.driverName || '—'}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Bill Total</span>
                <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
                  {formatINR(viewing.billing.finalBill)}
                </span>
              </div>
              {Boolean((viewing.advancePaid && viewing.advancePaid > 0) || (viewing.advanceRefunded && (viewing.advanceRefundedAmount || 0) > 0)) && (
                <>
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Advance Paid</span>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatINR(viewing.advancePaid || 0)}
                    </span>
                    <span className="block text-[11px] text-slate-500 font-mono">
                      {[
                        viewing.advanceCash ? `Cash ${formatINR(viewing.advanceCash)}` : '',
                        viewing.advanceUpi ? `UPI ${formatINR(viewing.advanceUpi)}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  {viewing.advanceRefunded && (viewing.advanceRefundedAmount || 0) > 0 ? (
                    <div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">Advance Refunded</span>
                      <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatINR(viewing.advanceRefundedAmount || 0)}
                      </span>
                      <span className="block text-[11px] text-slate-500 font-mono">
                        {[
                          viewing.advanceRefundCash ? `Cash ${formatINR(viewing.advanceRefundCash)}` : '',
                          viewing.advanceRefundUpi ? `UPI ${formatINR(viewing.advanceRefundUpi)}` : '',
                          viewing.advanceRefundedAt ? formatDateDDMMYYYY(viewing.advanceRefundedAt) : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  ) : viewing.status === 'Cancelled' ? (
                    <div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">Refund Status</span>
                      <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
                        Pending Refund
                      </span>
                    </div>
                  ) : (
                    <div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">Balance Due</span>
                      <span className="font-mono font-bold tabular-nums text-red-700 dark:text-red-400">
                        {formatINR(Math.max(0, (viewing.billing.finalBill || 0) - (viewing.advancePaid || 0)))}
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-2">Update Trip Status</span>
              <div className="flex flex-wrap gap-2">
                {(['Upcoming', 'Ongoing', 'Completed', 'Cancelled'] as TripStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => updateStatus(viewing, st)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors cursor-pointer ${
                      viewing.status === st
                        ? 'border-[#F5B700] bg-[#F5B700] text-[#070B14]'
                        : 'border-slate-300 dark:border-white/12 text-slate-700 dark:text-slate-300 hover:border-[#F5B700]/60'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {viewing.notes && (
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">Notes</span>
                <p className="text-slate-700 dark:text-slate-300 mt-0.5">{viewing.notes}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
              <button
                type="button"
                onClick={() => {
                  const id = viewing.id;
                  setViewing(null);
                  onEditBooking(id);
                }}
                className={secondaryBtnClass}
              >
                Edit Booking
              </button>
              {refundableByBooking.has(viewing.id) && (
                <button
                  type="button"
                  onClick={() => openRefundModal(viewing)}
                  className={secondaryBtnClass}
                >
                  <RotateCcw className="h-4 w-4 text-red-600 dark:text-red-400" />
                  <span>Refund ({formatINR(refundableByBooking.get(viewing.id)?.maxRefund || 0)})</span>
                </button>
              )}
              {viewing.invoiceId ? (
                <button
                  type="button"
                  onClick={() => {
                    setViewing(null);
                    navigate('invoices');
                  }}
                  className={primaryBtnClass}
                >
                  View Invoice ({viewing.invoiceId})
                </button>
              ) : viewing.status !== 'Cancelled' ? (
                <>
                  <button type="button" onClick={() => handleGenerateInvoice(viewing, 'Draft')} className={secondaryBtnClass}>
                    Draft Invoice
                  </button>
                  <button type="button" onClick={() => handleGenerateInvoice(viewing, 'Finalized')} className={primaryBtnClass}>
                    Finalize Invoice
                  </button>
                </>
              ) : null}
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={
          cancelTarget?.booking.status === 'Cancelled'
            ? `Refund Advance for ${cancelTarget.booking.id}?`
            : `Cancel Trip ${cancelTarget?.booking.id ?? ''}?`
        }
        message={(() => {
          if (!cancelTarget) return '';
          const { booking, refundable } = cancelTarget;
          const parts = [
            refundable.cash > 0 ? `Cash ${formatINR(refundable.cash)}` : '',
            refundable.upi > 0 ? `UPI ${formatINR(refundable.upi)}` : '',
            refundable.other > 0 ? `Other ${formatINR(refundable.other)}` : '',
          ].filter(Boolean);
          if (refundable.total > 0) {
            return `This will ${booking.status === 'Cancelled' ? 'record a full refund for' : 'cancel the trip and automatically refund'} the full advance amount of ${formatINR(refundable.total)} (${parts.join(' · ')}) in Payments.${refundable.hasLinkedInvoice ? ' The linked invoice will also be marked Cancelled.' : ''}`;
          }
          if (refundable.alreadyRefunded) {
            return `Cancel ${booking.id}? The advance payment was already refunded earlier and will not be duplicated.`;
          }
          return `Cancel ${booking.id}? No advance payment was recorded for this trip.${refundable.hasLinkedInvoice ? ' The linked invoice will also be marked Cancelled.' : ''}`;
        })()}
        confirmLabel={
          cancelTarget?.refundable.total
            ? `Cancel & Refund ${formatINR(cancelTarget.refundable.total)}`
            : cancelTarget?.booking.status === 'Cancelled'
              ? 'Confirm Refund'
              : 'Cancel Trip'
        }
        destructive
        onCancel={() => setCancelTarget(null)}
        onConfirm={confirmCancelTrip}
      />

      {/* Issue Partial or Full Refund Modal */}
      <Modal
        open={Boolean(refundTarget)}
        onClose={() => setRefundTarget(null)}
        title={refundTarget ? `Issue Refund · ${refundTarget.booking.id}` : 'Issue Refund'}
        subtitle={
          refundTarget
            ? `${refundTarget.booking.customerNameSnapshot}${refundTarget.invoiceNumber ? ` · Invoice ${refundTarget.invoiceNumber}` : ' · Booking Advance'}`
            : undefined
        }
        maxWidth="max-w-md"
      >
        {refundTarget && (
          <form onSubmit={handleIssueRefund} className="space-y-4">
            {refundError && (
              <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
                {refundError}
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm">
              <span className="text-slate-500 dark:text-slate-400">Available to Refund</span>
              <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatINR(refundTarget.maxRefund)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Refund Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={refundTarget.maxRefund}
                  required
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>Refund Method</label>
                <select
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                  className={inputClass}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Refund Date *</label>
                <input
                  type="date"
                  required
                  value={refundDate}
                  onChange={(e) => setRefundDate(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Ref / UTR (Optional)</label>
                <input
                  type="text"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  placeholder="UPI / bank reference"
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Reason / Notes</label>
                <textarea
                  rows={2}
                  value={refundNotes}
                  onChange={(e) => setRefundNotes(e.target.value)}
                  placeholder="e.g., Trip cancelled, customer request, overpayment return..."
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
              <button type="button" onClick={() => setRefundTarget(null)} className={secondaryBtnClass}>
                Cancel
              </button>
              <button type="submit" className={primaryBtnClass}>
                <RotateCcw className="h-4 w-4" />
                <span>Confirm Refund</span>
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
