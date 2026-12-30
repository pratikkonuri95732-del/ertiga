import React, { useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import {
  Archive,
  Download,
  Edit3,
  Eye,
  Plus,
  RotateCcw,
  Search,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { db, generateNextId, writeAuditLog } from '../db/database';
import type { Customer, NavSection } from '../types/models';
import { downloadCsv } from '../lib/export';
import { addMoney, formatDateDDMMYYYY, formatINR, normalizeMobile, todayISO } from '../lib/money';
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
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
  navigate: (section: NavSection) => void;
}

const emptyForm = (): Omit<Customer, 'id' | 'archived' | 'createdAt' | 'updatedAt'> => ({
  fullName: '',
  mobile: '',
  alternateMobile: '',
  email: '',
  address: '',
  city: '',
  state: '',
  pinCode: '',
  notes: '',
  registrationDate: todayISO(),
});

export const CustomersPage: React.FC<Props> = ({ toast, navigate }) => {
  const customers = useLiveQuery(() => db.customers.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const bookings = useLiveQuery(() => db.bookings.toArray(), []) ?? [];
  const invoices = useLiveQuery(() => db.invoices.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'active' | 'pending' | 'archived' | 'all'>('active');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [formError, setFormError] = useState('');
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Customer | null>(null);

  const ledgerByCustomer = useMemo(() => {
    const map = new Map<string, { billed: number; paid: number; pending: number; trips: number }>();
    const cancelledBookingIds = new Set<string>();
    for (const c of customers) {
      map.set(c.id, { billed: 0, paid: 0, pending: 0, trips: 0 });
    }
    for (const b of bookings) {
      if (b.status === 'Cancelled') {
        cancelledBookingIds.add(b.id);
        continue;
      }
      const entry = map.get(b.customerId);
      if (entry) entry.trips += 1;
    }
    for (const inv of invoices) {
      if (inv.status === 'Cancelled' || cancelledBookingIds.has(inv.bookingId)) continue;
      const entry = map.get(inv.customerId);
      if (entry) {
        entry.billed = addMoney(entry.billed, inv.totalBill);
        entry.paid = addMoney(entry.paid, inv.amountReceived);
        entry.pending = addMoney(entry.pending, inv.remainingBalance);
      }
    }
    return map;
  }, [customers, bookings, invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (filterMode === 'active' && c.archived) return false;
      if (filterMode === 'archived' && !c.archived) return false;
      if (filterMode === 'pending') {
        const ledger = ledgerByCustomer.get(c.id);
        if (c.archived || !ledger || ledger.pending <= 0) return false;
      }
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (c.city && c.city.toLowerCase().includes(q))
      );
    });
  }, [customers, filterMode, search, ledgerByCustomer]);

  const duplicateMatch = useMemo(() => {
    const norm = normalizeMobile(form.mobile);
    if (norm.length < 7) return undefined;
    return customers.find((c) => normalizeMobile(c.mobile) === norm && c.id !== editing?.id);
  }, [customers, form.mobile, editing]);

  const openAdd = () => {
    setEditing(null);
    setForm(emptyForm());
    setFormError('');
    setAllowDuplicate(false);
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({
      fullName: c.fullName,
      mobile: c.mobile,
      alternateMobile: c.alternateMobile || '',
      email: c.email || '',
      address: c.address,
      city: c.city,
      state: c.state,
      pinCode: c.pinCode,
      notes: c.notes || '',
      registrationDate: c.registrationDate,
    });
    setFormError('');
    setAllowDuplicate(false);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const fullName = form.fullName.trim();
    const mobile = form.mobile.trim();
    if (!fullName) {
      setFormError('Full Name is required.');
      return;
    }
    if (normalizeMobile(mobile).length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (duplicateMatch && !allowDuplicate) {
      setFormError(
        `Mobile number already belongs to ${duplicateMatch.fullName} (${duplicateMatch.id}). Check "Allow duplicate mobile" if this is intentional.`
      );
      return;
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setFormError('Please enter a valid email address.');
      return;
    }

    try {
      const now = new Date().toISOString();
      if (editing) {
        const updated: Customer = {
          ...editing,
          fullName,
          mobile,
          alternateMobile: form.alternateMobile?.trim() || undefined,
          email: form.email?.trim() || undefined,
          address: form.address.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pinCode: form.pinCode.trim(),
          notes: form.notes?.trim() || undefined,
          registrationDate: form.registrationDate || todayISO(),
          updatedAt: now,
        };
        await db.customers.put(updated);
        await writeAuditLog('customer', updated.id, 'UPDATE', `Updated customer ${updated.fullName}`);
        toast('success', `Customer ${updated.fullName} updated.`);
      } else {
        const id = await generateNextId('nextCustomerSeq', 'CUST');
        const created: Customer = {
          id,
          fullName,
          mobile,
          alternateMobile: form.alternateMobile?.trim() || undefined,
          email: form.email?.trim() || undefined,
          address: form.address.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          pinCode: form.pinCode.trim(),
          notes: form.notes?.trim() || undefined,
          registrationDate: form.registrationDate || todayISO(),
          archived: false,
          createdAt: now,
          updatedAt: now,
        };
        await db.customers.put(created);
        await writeAuditLog('customer', created.id, 'CREATE', `Added customer ${created.fullName} (${created.mobile})`);
        toast('success', `Added customer ${created.fullName} (${created.id}).`);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save customer.');
    }
  };

  const toggleArchive = async (c: Customer) => {
    const next = !c.archived;
    await db.customers.put({ ...c, archived: next, updatedAt: new Date().toISOString() });
    await writeAuditLog(
      'customer',
      c.id,
      next ? 'ARCHIVE' : 'RESTORE',
      `${next ? 'Archived' : 'Restored'} customer ${c.fullName}. Historical invoices and payments preserved.`
    );
    toast('info', `${c.fullName} ${next ? 'archived safely. Past invoices preserved.' : 'restored to active list.'}`);
    setArchiveTarget(null);
    if (viewingCustomer?.id === c.id) setViewingCustomer({ ...c, archived: next });
  };

  const exportCsv = () => {
    downloadCsv(
      `ertiga-customers-${todayISO()}.csv`,
      [
        'Customer ID',
        'Full Name',
        'Mobile',
        'Alternate Mobile',
        'Email',
        'Address',
        'City',
        'State',
        'PIN Code',
        'Registration Date',
        'Status',
        'Total Trips',
        'Total Billed (INR)',
        'Total Paid (INR)',
        'Pending Balance (INR)',
        'Notes',
      ],
      filtered.map((c) => {
        const l = ledgerByCustomer.get(c.id) ?? { billed: 0, paid: 0, pending: 0, trips: 0 };
        return [
          c.id,
          c.fullName,
          c.mobile,
          c.alternateMobile || '',
          c.email || '',
          c.address,
          c.city,
          c.state,
          c.pinCode,
          formatDateDDMMYYYY(c.registrationDate),
          c.archived ? 'Archived' : 'Active',
          l.trips,
          l.billed.toFixed(2),
          l.paid.toFixed(2),
          l.pending.toFixed(2),
          c.notes || '',
        ];
      })
    );
    toast('success', `Exported ${filtered.length} customer record(s) to CSV.`);
  };

  const viewedBookings = useMemo(
    () => (viewingCustomer ? bookings.filter((b) => b.customerId === viewingCustomer.id) : []),
    [viewingCustomer, bookings]
  );
  const viewedInvoices = useMemo(
    () => (viewingCustomer ? invoices.filter((i) => i.customerId === viewingCustomer.id) : []),
    [viewingCustomer, invoices]
  );
  const viewedPayments = useMemo(
    () => (viewingCustomer ? payments.filter((p) => p.customerId === viewingCustomer.id) : []),
    [viewingCustomer, payments]
  );

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Customers"
        description="Manage your customer directory, duplicate protection, and lifetime billing balances."
        actions={
          <>
            {customers.length > 0 && (
              <button type="button" onClick={exportCsv} className={secondaryBtnClass}>
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </button>
            )}
            <button type="button" onClick={openAdd} className={primaryBtnClass}>
              <Plus className="h-4 w-4" />
              <span>Add Customer</span>
            </button>
          </>
        }
      />

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-5">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, mobile, ID, or city..."
            className={`${inputClass} pl-10`}
          />
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 overflow-x-auto">
          {(['active', 'pending', 'archived', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilterMode(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === tab
                  ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab === 'pending' ? 'Pending Balance' : tab}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={customers.length === 0 ? 'No customers yet' : 'No matching customers'}
          description={
            customers.length === 0
              ? 'Add your first customer to start creating bookings, tracking trips, and generating invoices.'
              : 'Try adjusting your search query or switching the filter tab.'
          }
          action={
            customers.length === 0 ? (
              <button type="button" onClick={openAdd} className={primaryBtnClass}>
                <Plus className="h-4 w-4" />
                <span>Add First Customer</span>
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
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Mobile</th>
                  <th className="px-4 py-3 hidden md:table-cell">City</th>
                  <th className="px-4 py-3 text-right hidden sm:table-cell">Trips</th>
                  <th className="px-4 py-3 text-right">Billed</th>
                  <th className="px-4 py-3 text-right">Pending</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/6">
                {filtered.map((c) => {
                  const ledger = ledgerByCustomer.get(c.id) ?? { billed: 0, paid: 0, pending: 0, trips: 0 };
                  return (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {c.fullName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {c.id}
                          {c.archived && <span className="font-sans"> · Archived</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {c.mobile}
                      </td>
                      <td className="px-4 py-3 hidden md:table-cell text-slate-600 dark:text-slate-400">
                        {c.city || '—'}
                      </td>
                      <td className="px-4 py-3 text-right hidden sm:table-cell font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {ledger.trips}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {formatINR(ledger.billed)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                          ledger.pending > 0
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatINR(ledger.pending)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingCustomer(c)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
                            title="View profile"
                            aria-label={`View ${c.fullName}`}
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white cursor-pointer"
                            title="Edit customer"
                            aria-label={`Edit ${c.fullName}`}
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setArchiveTarget(c)}
                            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-amber-700 dark:hover:bg-white/10 dark:hover:text-[#F5B700] cursor-pointer"
                            title={c.archived ? 'Restore customer' : 'Archive customer'}
                            aria-label={c.archived ? `Restore ${c.fullName}` : `Archive ${c.fullName}`}
                          >
                            {c.archived ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Customer · ${editing.id}` : 'Add New Customer'}
        subtitle="Customer ID is generated automatically and saved locally."
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          {duplicateMatch && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-3 text-sm text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium">
                    Duplicate mobile detected: {duplicateMatch.fullName} ({duplicateMatch.id})
                  </p>
                  <label className="mt-2 inline-flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowDuplicate}
                      onChange={(e) => setAllowDuplicate(e.target.checked)}
                      className="rounded border-amber-500 accent-[#F5B700]"
                    />
                    <span>I understand — save anyway as a separate customer</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelClass}>Full Name *</label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="e.g., Rajesh Sharma"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Mobile Number *</label>
              <input
                type="tel"
                required
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                placeholder="10-digit mobile number"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className={labelClass}>Alternate Mobile Number</label>
              <input
                type="tel"
                value={form.alternateMobile}
                onChange={(e) => setForm({ ...form, alternateMobile: e.target.value })}
                placeholder="Optional alternate number"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className={labelClass}>Email Address</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@example.com"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Registration Date</label>
              <input
                type="date"
                value={form.registrationDate}
                onChange={(e) => setForm({ ...form, registrationDate: e.target.value })}
                className={inputClass}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelClass}>Full Address</label>
              <textarea
                rows={2}
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="House / Street / Landmark"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>City</label>
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="City"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>State</label>
              <input
                type="text"
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                placeholder="State"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>PIN Code</label>
              <input
                type="text"
                value={form.pinCode}
                onChange={(e) => setForm({ ...form, pinCode: e.target.value })}
                placeholder="6-digit PIN"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelClass}>Customer Notes</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Preferred pickup points, billing preferences, etc."
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
            <button type="button" onClick={() => setModalOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              {editing ? 'Save Changes' : 'Save Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Profile Modal */}
      <Modal
        open={Boolean(viewingCustomer)}
        onClose={() => setViewingCustomer(null)}
        title={viewingCustomer?.fullName ?? 'Customer Profile'}
        subtitle={
          viewingCustomer
            ? `${viewingCustomer.id} · Registered ${formatDateDDMMYYYY(viewingCustomer.registrationDate)}`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {viewingCustomer && (() => {
          const ledger = ledgerByCustomer.get(viewingCustomer.id) ?? { billed: 0, paid: 0, pending: 0, trips: 0 };
          return (
            <div className="space-y-6">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-slate-200 dark:border-white/8">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Trips</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                    {ledger.trips}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Billed</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatINR(ledger.billed)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Total Paid</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatINR(ledger.paid)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Pending Balance</div>
                  <div
                    className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                      ledger.pending > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {formatINR(ledger.pending)}
                  </div>
                </div>
              </div>

              {/* Contact info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Mobile</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {viewingCustomer.mobile}
                    {viewingCustomer.alternateMobile ? ` · ${viewingCustomer.alternateMobile}` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Email</span>
                  <span className="text-slate-900 dark:text-slate-100">{viewingCustomer.email || '—'}</span>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Address</span>
                  <span className="text-slate-900 dark:text-slate-100">
                    {[viewingCustomer.address, viewingCustomer.city, viewingCustomer.state, viewingCustomer.pinCode]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </span>
                </div>
                {viewingCustomer.notes && (
                  <div className="sm:col-span-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 block">Notes</span>
                    <span className="text-slate-700 dark:text-slate-300">{viewingCustomer.notes}</span>
                  </div>
                )}
              </div>

              {/* Bookings */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                  Bookings ({viewedBookings.length})
                </h3>
                {viewedBookings.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No bookings recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-white/8 border-y border-slate-200 dark:border-white/8 text-sm">
                    {viewedBookings.map((b) => (
                      <div key={b.id} className="py-2.5 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {b.pickupLocation} → {b.dropLocation}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{b.id}</span> · {formatDateDDMMYYYY(b.journeyDate)} ·{' '}
                            <span className={statusTextColor(b.status)}>{b.status}</span>
                          </div>
                        </div>
                        <div className="font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 shrink-0">
                          {b.status === 'Cancelled' ? '—' : formatINR(b.billing.finalBill)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Invoices */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                  Invoices ({viewedInvoices.length})
                </h3>
                {viewedInvoices.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No invoices generated yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-white/8 border-y border-slate-200 dark:border-white/8 text-sm">
                    {viewedInvoices.map((inv) => (
                      <div key={inv.id} className="py-2.5 flex items-center justify-between gap-4">
                        <div>
                          <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                            {inv.invoiceNumber}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDateDDMMYYYY(inv.invoiceDate)} ·{' '}
                            <span className={statusTextColor(inv.paymentStatus)}>{inv.paymentStatus}</span>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums text-xs">
                          <div className="text-slate-900 dark:text-slate-100">{formatINR(inv.totalBill)}</div>
                          {inv.remainingBalance > 0 && (
                            <div className="text-red-700 dark:text-red-400">Due {formatINR(inv.remainingBalance)}</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payments */}
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">
                  Payment History ({viewedPayments.length})
                </h3>
                {viewedPayments.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">No payments recorded yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-white/8 border-y border-slate-200 dark:border-white/8 text-sm">
                    {viewedPayments.map((p) => (
                      <div key={p.id} className="py-2.5 flex items-center justify-between gap-4">
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {p.entryType} · {p.method}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{p.id}</span> · {formatDateDDMMYYYY(p.paymentDate)} · {p.invoiceNumber}
                          </div>
                        </div>
                        <div
                          className={`font-mono tabular-nums text-xs font-medium ${
                            p.entryType === 'Refund'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {p.entryType === 'Refund' ? '-' : '+'}
                          {formatINR(p.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingCustomer;
                    setViewingCustomer(null);
                    openEdit(target);
                  }}
                  className={secondaryBtnClass}
                >
                  Edit Customer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewingCustomer(null);
                    navigate('new-booking');
                  }}
                  className={primaryBtnClass}
                >
                  Create Booking
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.archived ? 'Restore Customer?' : 'Archive Customer?'}
        message={
          archiveTarget?.archived
            ? `Restore ${archiveTarget.fullName} back to your active customer list?`
            : `Archiving ${archiveTarget?.fullName ?? ''} hides them from active lists without deleting any past bookings, invoices, or payment records.`
        }
        confirmLabel={archiveTarget?.archived ? 'Restore' : 'Archive Safely'}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => archiveTarget && toggleArchive(archiveTarget)}
      />
    </div>
  );
};
