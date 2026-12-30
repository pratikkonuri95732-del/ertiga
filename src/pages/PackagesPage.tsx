import React, { useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { Edit3, Package, Plus, Trash2 } from 'lucide-react';
import { db, generateNextId, writeAuditLog } from '../db/database';
import type { RentalPackage } from '../types/models';
import { formatINR, round2 } from '../lib/money';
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

export const PackagesPage: React.FC<{
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}> = ({ toast }) => {
  const packages = useLiveQuery(() => db.packages.orderBy('createdAt').toArray(), []) ?? [];
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RentalPackage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RentalPackage | null>(null);
  const [form, setForm] = useState({
    name: '',
    price: '',
    includedKm: '',
    includedHours: '',
    extraKmRate: '',
    extraHourRate: '',
    driverAllowance: '',
    nightCharges: '',
    additionalCharges: '',
    description: '',
    isActive: true,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      price: '0',
      includedKm: '80',
      includedHours: '8',
      extraKmRate: '0',
      extraHourRate: '0',
      driverAllowance: '0',
      nightCharges: '0',
      additionalCharges: '0',
      description: '',
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (p: RentalPackage) => {
    setEditing(p);
    setForm({
      name: p.name,
      price: String(p.price),
      includedKm: String(p.includedKm),
      includedHours: String(p.includedHours),
      extraKmRate: String(p.extraKmRate),
      extraHourRate: String(p.extraHourRate),
      driverAllowance: String(p.driverAllowance),
      nightCharges: String(p.nightCharges),
      additionalCharges: String(p.additionalCharges),
      description: p.description || '',
      isActive: p.isActive,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const now = new Date().toISOString();
    const payload = {
      name: form.name.trim(),
      price: Math.max(0, round2(form.price)),
      includedKm: Math.max(0, round2(form.includedKm)),
      includedHours: Math.max(0, round2(form.includedHours)),
      extraKmRate: Math.max(0, round2(form.extraKmRate)),
      extraHourRate: Math.max(0, round2(form.extraHourRate)),
      driverAllowance: Math.max(0, round2(form.driverAllowance)),
      nightCharges: Math.max(0, round2(form.nightCharges)),
      additionalCharges: Math.max(0, round2(form.additionalCharges)),
      description: form.description.trim() || undefined,
      isActive: form.isActive,
    };

    if (editing) {
      await db.packages.put({ ...editing, ...payload, updatedAt: now });
      await writeAuditLog('package', editing.id, 'UPDATE', `Updated package ${payload.name} (${formatINR(payload.price)})`);
      toast('success', `Package "${payload.name}" updated.`);
    } else {
      const id = await generateNextId('nextPackageSeq', 'PKG');
      await db.packages.put({ id, ...payload, createdAt: now, updatedAt: now });
      await writeAuditLog('package', id, 'CREATE', `Created package ${payload.name}`);
      toast('success', `Package "${payload.name}" added.`);
    }
    setModalOpen(false);
  };

  const handleDelete = async (p: RentalPackage) => {
    await db.packages.delete(p.id);
    await writeAuditLog('package', p.id, 'DELETE', `Deleted package ${p.name}`);
    toast('info', `Deleted package "${p.name}".`);
    setDeleteTarget(null);
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Rental Packages"
        description="Configure your fixed-rate rental packages. No rates are hardcoded — update prices anytime."
        actions={
          <button type="button" onClick={openAdd} className={primaryBtnClass}>
            <Plus className="h-4 w-4" />
            <span>Add Package</span>
          </button>
        }
      />

      {packages.length === 0 ? (
        <EmptyState
          icon={<Package className="h-6 w-6" />}
          title="No rental packages"
          description="Create fixed-duration packages like Local (8 hrs / 80 km) or Full Day (12 hrs / 120 km)."
          action={
            <button type="button" onClick={openAdd} className={primaryBtnClass}>
              <Plus className="h-4 w-4" />
              <span>Create Package</span>
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {packages.map((pkg) => (
            <div key={pkg.id} className={`${cardClass} p-5 flex flex-col justify-between gap-4`}>
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {pkg.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{pkg.id}</span> · {pkg.isActive ? 'Active' : 'Inactive'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(pkg)}
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      aria-label={`Edit ${pkg.name}`}
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(pkg)}
                      className="p-2 rounded-lg text-slate-500 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-600 cursor-pointer"
                      aria-label={`Delete ${pkg.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
                  {formatINR(pkg.price)}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {pkg.includedHours} Hours · {pkg.includedKm} KM included
                </p>

                <div className="mt-4 grid grid-cols-2 gap-y-2.5 gap-x-3 text-xs border-t border-slate-200 dark:border-white/8 pt-3.5">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Extra KM Rate</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(pkg.extraKmRate)}/km
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Extra Hour Rate</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(pkg.extraHourRate)}/hr
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Driver Allowance</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(pkg.driverAllowance)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">Night Charges</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatINR(pkg.nightCharges)}
                    </span>
                  </div>
                </div>

                {pkg.description && (
                  <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">{pkg.description}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => openEdit(pkg)}
                className={`${secondaryBtnClass} w-full`}
              >
                Configure Rates
              </button>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit Package · ${editing.name}` : 'Add Rental Package'}
        subtitle="Changes apply immediately to new bookings without altering past finalized invoices."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelClass}>Package Name *</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Local Package"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Package Price (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Included Kilometres</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.includedKm}
                onChange={(e) => setForm({ ...form, includedKm: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Included Hours</label>
              <input
                type="number"
                step="0.25"
                min="0"
                value={form.includedHours}
                onChange={(e) => setForm({ ...form, includedHours: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Extra KM Rate (₹/km)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.extraKmRate}
                onChange={(e) => setForm({ ...form, extraKmRate: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Extra Hour Rate (₹/hr)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.extraHourRate}
                onChange={(e) => setForm({ ...form, extraHourRate: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Driver Allowance (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.driverAllowance}
                onChange={(e) => setForm({ ...form, driverAllowance: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Night Charges (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.nightCharges}
                onChange={(e) => setForm({ ...form, nightCharges: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className={labelClass}>Additional Charges (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.additionalCharges}
                onChange={(e) => setForm({ ...form, additionalCharges: e.target.value })}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Description</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="accent-[#F5B700]"
                />
                <span>Active (selectable in New Booking)</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/8">
            <button type="button" onClick={() => setModalOpen(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              Save Package
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Package?"
        message={`Remove package "${deleteTarget?.name ?? ''}"? Existing bookings and invoices using it will keep their saved breakdown.`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
      />
    </div>
  );
};
