import React, { useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { Download, Edit3, Eye, Paperclip, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { db, generateNextId, writeAuditLog } from '../db/database';
import type { Expense, ExpenseCategory, PaymentMethod } from '../types/models';
import { addMoney, currentMonthKey, formatDateDDMMYYYY, formatINR, round2, todayISO } from '../lib/money';
import { downloadCsv } from '../lib/export';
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
} from '../components/UI';

const CATEGORIES: ExpenseCategory[] = [
  'Fuel',
  'Diesel/Petrol/CNG',
  'Toll',
  'Parking',
  'Driver Allowance',
  'Vehicle Maintenance',
  'Repairs',
  'Insurance',
  'Permit',
  'Other Expenses',
];

const METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Bank Transfer', 'Other'];

export const ExpensesPage: React.FC<{
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}> = ({ toast }) => {
  const expenses = useLiveQuery(() => db.expenses.orderBy('expenseDate').reverse().toArray(), []) ?? [];
  const vehicles = useLiveQuery(() => db.vehicles.toArray(), []) ?? [];

  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'All' | ExpenseCategory>('All');
  const [monthFilter, setMonthFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<Expense | null>(null);

  const [form, setForm] = useState({
    expenseDate: todayISO(),
    category: 'Fuel' as ExpenseCategory,
    amount: '',
    description: '',
    paymentMethod: 'UPI' as PaymentMethod,
    vehicleId: '',
    notes: '',
    receiptDataUrl: undefined as string | undefined,
    receiptName: undefined as string | undefined,
  });

  const today = todayISO();
  const thisMonth = currentMonthKey();
  const thisYear = today.slice(0, 4);

  const summaries = useMemo(() => {
    let daily = 0;
    let monthly = 0;
    let yearly = 0;
    for (const ex of expenses) {
      if (ex.expenseDate === today) daily = addMoney(daily, ex.amount);
      if (ex.expenseDate.startsWith(thisMonth)) monthly = addMoney(monthly, ex.amount);
      if (ex.expenseDate.startsWith(thisYear)) yearly = addMoney(yearly, ex.amount);
    }
    return { daily, monthly, yearly };
  }, [expenses, today, thisMonth, thisYear]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (catFilter !== 'All' && e.category !== catFilter) return false;
      if (monthFilter && !e.expenseDate.startsWith(monthFilter)) return false;
      if (!q) return true;
      return (
        e.id.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q)
      );
    });
  }, [expenses, catFilter, monthFilter, search]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      expenseDate: todayISO(),
      category: 'Fuel',
      amount: '',
      description: '',
      paymentMethod: 'UPI',
      vehicleId: vehicles[0]?.id || '',
      notes: '',
      receiptDataUrl: undefined,
      receiptName: undefined,
    });
    setModalOpen(true);
  };

  const openEdit = (ex: Expense) => {
    setEditing(ex);
    setForm({
      expenseDate: ex.expenseDate,
      category: ex.category,
      amount: String(ex.amount),
      description: ex.description,
      paymentMethod: ex.paymentMethod,
      vehicleId: ex.vehicleId || '',
      notes: ex.notes || '',
      receiptDataUrl: ex.receiptDataUrl,
      receiptName: ex.receiptName,
    });
    setModalOpen(true);
  };

  const handleReceiptFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast('warning', 'Receipt file must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({
        ...prev,
        receiptDataUrl: String(reader.result),
        receiptName: file.name,
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = round2(form.amount);
    if (amt <= 0) {
      toast('error', 'Amount must be greater than ₹0.');
      return;
    }
    if (!form.description.trim()) {
      toast('error', 'Description is required.');
      return;
    }
    const now = new Date().toISOString();
    if (editing) {
      const updated: Expense = {
        ...editing,
        expenseDate: form.expenseDate,
        category: form.category,
        amount: amt,
        description: form.description.trim(),
        paymentMethod: form.paymentMethod,
        vehicleId: form.vehicleId || undefined,
        notes: form.notes.trim() || undefined,
        receiptDataUrl: form.receiptDataUrl,
        receiptName: form.receiptName,
        updatedAt: now,
      };
      await db.expenses.put(updated);
      await writeAuditLog('expense', updated.id, 'UPDATE', `Updated expense ${updated.category} (${formatINR(updated.amount)})`);
      toast('success', 'Expense updated.');
    } else {
      const id = await generateNextId('nextExpenseSeq', 'EXP', true);
      const created: Expense = {
        id,
        expenseDate: form.expenseDate,
        category: form.category,
        amount: amt,
        description: form.description.trim(),
        paymentMethod: form.paymentMethod,
        vehicleId: form.vehicleId || undefined,
        notes: form.notes.trim() || undefined,
        receiptDataUrl: form.receiptDataUrl,
        receiptName: form.receiptName,
        createdAt: now,
        updatedAt: now,
      };
      await db.expenses.put(created);
      await writeAuditLog('expense', created.id, 'CREATE', `Added expense ${created.category}: ${created.description} (${formatINR(created.amount)})`);
      toast('success', `Expense ${created.id} saved.`);
    }
    setModalOpen(false);
  };

  const handleDelete = async (ex: Expense) => {
    await db.expenses.delete(ex.id);
    await writeAuditLog('expense', ex.id, 'DELETE', `Deleted expense ${ex.id} (${formatINR(ex.amount)})`);
    toast('info', `Deleted expense ${ex.id}.`);
    setDeleteTarget(null);
  };

  const handleExportCsv = () => {
    downloadCsv(
      `ertiga-expenses-${todayISO()}.csv`,
      ['Expense ID', 'Date', 'Category', 'Description', 'Method', 'Amount (INR)', 'Notes'],
      filtered.map((ex) => [
        ex.id,
        formatDateDDMMYYYY(ex.expenseDate),
        ex.category,
        ex.description,
        ex.paymentMethod,
        ex.amount.toFixed(2),
        ex.notes || '',
      ])
    );
    toast('success', `Exported ${filtered.length} expense record(s).`);
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Expenses"
        description="Log fuel, tolls, parking, maintenance, insurance, and driver allowances with receipt attachments."
        actions={
          <>
            {expenses.length > 0 && (
              <button type="button" onClick={handleExportCsv} className={secondaryBtnClass}>
                <Download className="h-4 w-4" />
                <span>Export CSV</span>
              </button>
            )}
            <button type="button" onClick={openAdd} className={primaryBtnClass}>
              <Plus className="h-4 w-4" />
              <span>Add Expense</span>
            </button>
          </>
        }
      />

      {/* Daily / Monthly / Yearly Summaries */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">Today&apos;s Expenses</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatINR(summaries.daily)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">This Month ({thisMonth})</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
            {formatINR(summaries.monthly)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500 dark:text-slate-400">This Year ({thisYear})</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {formatINR(summaries.yearly)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, description, category..."
            className={`${inputClass} pl-10`}
          />
        </div>
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value as 'All' | ExpenseCategory)} className={inputClass}>
          <option value="All">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2">
          <input type="month" value={monthFilter} onChange={(e) => setMonthFilter(e.target.value)} className={inputClass} />
          {monthFilter && (
            <button type="button" onClick={() => setMonthFilter('')} className={`${secondaryBtnClass} text-xs px-3`}>
              Clear
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Receipt className="h-6 w-6" />}
          title={expenses.length === 0 ? 'No expenses logged yet' : 'No matching expenses'}
          description="Track fuel, tolls, service costs, and insurance to see accurate profit and loss analytics."
          action={
            expenses.length === 0 ? (
              <button type="button" onClick={openAdd} className={primaryBtnClass}>
                <Plus className="h-4 w-4" /> Add First Expense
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
                  <th className="px-4 py-3">ID / Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 hidden md:table-cell">Method</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-white/6">
                {filtered.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">{ex.id}</div>
                      <div className="font-mono text-xs text-slate-500">{formatDateDDMMYYYY(ex.expenseDate)}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {ex.category}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-slate-900 dark:text-slate-100">{ex.description}</div>
                      {ex.notes && <div className="text-xs text-slate-500 truncate max-w-xs">{ex.notes}</div>}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell text-xs text-slate-600 dark:text-slate-400">
                      {ex.paymentMethod}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
                      {formatINR(ex.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {ex.receiptDataUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewReceipt(ex)}
                            className="p-2 rounded-lg text-amber-700 dark:text-[#F5B700] hover:bg-amber-500/10 cursor-pointer"
                            title="View receipt"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(ex)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Edit expense"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(ex)}
                          className="p-2 rounded-lg text-slate-500 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-600 cursor-pointer"
                          title="Delete expense"
                        >
                          <Trash2 className="h-4 w-4" />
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

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Expense · ${editing.id}` : 'Add Business Expense'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Expense Date *</label>
              <input type="date" required value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} className={inputClass} />
            </div>
            <div>
              <label className={labelClass}>Category *</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as ExpenseCategory })} className={inputClass}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Amount (₹) *</label>
              <input type="number" step="0.01" min="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={`${inputClass} font-mono tabular-nums`} />
            </div>
            <div>
              <label className={labelClass}>Payment Method</label>
              <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })} className={inputClass}>
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Description *</label>
              <input type="text" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g., Full tank CNG refill" className={inputClass} />
            </div>
            {vehicles.length > 0 && (
              <div className="sm:col-span-2">
                <label className={labelClass}>Vehicle (Optional)</label>
                <select value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })} className={inputClass}>
                  <option value="">General Business Expense</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.registrationNumber})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="sm:col-span-2">
              <label className={labelClass}>Notes</label>
              <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Receipt Attachment (Optional, max 2 MB)</label>
              <div className="flex flex-wrap items-center gap-3">
                <label className={`${secondaryBtnClass} text-xs min-h-[38px]`}>
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>{form.receiptName ? 'Replace Receipt' : 'Attach Receipt'}</span>
                  <input type="file" accept="image/*,application/pdf" className="hidden" onChange={handleReceiptFile} />
                </label>
                {form.receiptName && (
                  <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
                    {form.receiptName}
                  </span>
                )}
                {form.receiptDataUrl && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, receiptDataUrl: undefined, receiptName: undefined })}
                    className="text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
            <button type="button" onClick={() => setModalOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              {editing ? 'Save Changes' : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Receipt Preview Modal */}
      <Modal
        open={Boolean(previewReceipt)}
        onClose={() => setPreviewReceipt(null)}
        title={`Receipt · ${previewReceipt?.id ?? ''}`}
        subtitle={previewReceipt?.receiptName || previewReceipt?.description}
      >
        {previewReceipt?.receiptDataUrl && (
          previewReceipt.receiptDataUrl.startsWith('data:application/pdf') ? (
            <div className="text-center py-8 space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">PDF receipt stored locally.</p>
              <a
                href={previewReceipt.receiptDataUrl}
                download={previewReceipt.receiptName || `${previewReceipt.id}.pdf`}
                className={primaryBtnClass}
              >
                <Download className="h-4 w-4" /> Download Receipt PDF
              </a>
            </div>
          ) : (
            <img
              src={previewReceipt.receiptDataUrl}
              alt="Expense receipt"
              className="w-full rounded-lg border border-slate-200 dark:border-white/10 max-h-[65vh] object-contain"
            />
          )
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Expense?"
        message={`Delete expense ${deleteTarget?.id ?? ''} (${formatINR(deleteTarget?.amount)})? This action updates your Profit & Loss reports immediately.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
      />
    </div>
  );
};
