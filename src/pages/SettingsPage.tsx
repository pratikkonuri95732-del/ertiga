import React, { useEffect, useState } from 'react';
import { Lock, Save, ShieldCheck, Upload, Trash2 } from 'lucide-react';
import { createDefaultSettings, db, writeAuditLog } from '../db/database';
import type { AppSettings, NavSection } from '../types/models';
import { generateSalt, hashPin } from '../lib/security';
import { round2 } from '../lib/money';
import { PWAInstallButton } from '../components/PWAInstallButton';
import {
  cardClass,
  inputClass,
  labelClass,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
  dangerBtnClass,
} from '../components/UI';

interface Props {
  settings: AppSettings;
  onThemeChange: (theme: 'dark' | 'light') => void;
  navigate: (section: NavSection) => void;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const SettingsPage: React.FC<Props> = ({ settings, onThemeChange, navigate, toast }) => {
  const [form, setForm] = useState<AppSettings>(settings);
  const [activeTab, setActiveTab] = useState<'business' | 'billing' | 'app' | 'security'>('business');
  const [pinNew, setPinNew] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      toast('warning', 'Please select an image smaller than 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({ ...prev, logoDataUrl: String(reader.result) }));
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: AppSettings = {
      ...createDefaultSettings(),
      ...form,
      defaultPerKmRate: Math.max(0, round2(form.defaultPerKmRate)),
      defaultDriverAllowance: Math.max(0, round2(form.defaultDriverAllowance)),
      defaultFuelCharges: Math.max(0, round2(form.defaultFuelCharges)),
      defaultTollCharges: Math.max(0, round2(form.defaultTollCharges)),
      defaultParkingCharges: Math.max(0, round2(form.defaultParkingCharges)),
      defaultExtraKmRate: Math.max(0, round2(form.defaultExtraKmRate)),
      defaultExtraHourRate: Math.max(0, round2(form.defaultExtraHourRate)),
      defaultNightCharges: Math.max(0, round2(form.defaultNightCharges)),
      defaultGstRate: Math.max(0, round2(form.defaultGstRate)),
      invoicePrefix: (form.invoicePrefix || 'ETR').trim().toUpperCase(),
      updatedAt: new Date().toISOString(),
    };
    await db.settings.put(updated);
    onThemeChange(updated.theme);
    await writeAuditLog('settings', 'app-settings', 'UPDATE', 'Updated business and billing settings');
    toast('success', 'Settings saved locally.');
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError('');
    if (!/^\d{4,6}$/.test(pinNew)) {
      setPinError('PIN must be 4 to 6 digits.');
      return;
    }
    if (pinNew !== pinConfirm) {
      setPinError('PINs do not match.');
      return;
    }
    const salt = generateSalt();
    const hash = await hashPin(pinNew, salt);
    const updated: AppSettings = {
      ...settings,
      pinEnabled: true,
      pinSalt: salt,
      pinHash: hash,
      updatedAt: new Date().toISOString(),
    };
    await db.settings.put(updated);
    await writeAuditLog('settings', 'app-settings', 'ENABLE_PIN', 'Owner PIN app lock enabled');
    setPinNew('');
    setPinConfirm('');
    toast('success', 'Owner PIN lock enabled.');
  };

  const handleDisablePin = async () => {
    const updated: AppSettings = {
      ...settings,
      pinEnabled: false,
      pinSalt: undefined,
      pinHash: undefined,
      updatedAt: new Date().toISOString(),
    };
    await db.settings.put(updated);
    await writeAuditLog('settings', 'app-settings', 'DISABLE_PIN', 'Owner PIN app lock disabled');
    toast('info', 'Owner PIN lock disabled.');
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Settings"
        description="Configure business profile, billing defaults, tax opt-in, appearance, and local PIN lock."
      />

      <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 mb-6 overflow-x-auto w-fit max-w-full">
        {(
          [
            ['business', 'Business Profile'],
            ['billing', 'Billing & Tax'],
            ['app', 'Application'],
            ['security', 'Security & PIN'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === id
                ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14] shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab !== 'security' ? (
        <form onSubmit={handleSave} className={`${cardClass} p-5 sm:p-6 space-y-6 max-w-3xl`}>
          {activeTab === 'business' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center gap-4 pb-4 border-b border-slate-200 dark:border-white/8">
                <div className="h-16 w-16 rounded-xl border border-slate-300 dark:border-white/15 bg-[#070B14] flex items-center justify-center overflow-hidden shrink-0">
                  {form.logoDataUrl ? (
                    <img src={form.logoDataUrl} alt="Business logo" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-[10px] font-bold tracking-widest text-[#F5B700]">LOGO</span>
                  )}
                </div>
                <div className="space-y-2">
                  <div className="text-sm font-medium text-slate-900 dark:text-white">Business Logo</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className={`${secondaryBtnClass} text-xs py-2 px-3 min-h-[38px]`}>
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Image</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleLogoUpload} />
                    </label>
                    {form.logoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, logoDataUrl: undefined })}
                        className="inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className={labelClass}>Business Name</label>
                <input
                  type="text"
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Owner Name</label>
                <input
                  type="text"
                  value={form.ownerName}
                  onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                  placeholder="Proprietor name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Contact Number</label>
                <input
                  type="tel"
                  value={form.contactNumber}
                  onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
                  placeholder="Displayed on invoices"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>WhatsApp Number</label>
                <input
                  type="tel"
                  value={form.whatsappNumber}
                  onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })}
                  placeholder="Optional WhatsApp contact"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Business Address</label>
                <textarea
                  rows={2}
                  value={form.businessAddress}
                  onChange={(e) => setForm({ ...form, businessAddress: e.target.value })}
                  placeholder="Office or garage address printed on invoices"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Invoice Footer Message</label>
                <textarea
                  rows={2}
                  value={form.invoiceFooter}
                  onChange={(e) => setForm({ ...form, invoiceFooter: e.target.value })}
                  className={inputClass}
                />
              </div>
            </div>
          )}

          {activeTab === 'billing' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/8">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Default Tariff Rates</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Used to prefill new bookings. You can override values per booking.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('packages')}
                  className={`${secondaryBtnClass} text-xs min-h-[38px]`}
                >
                  Edit Packages
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Default Per KM Rate (₹/km)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultPerKmRate}
                    onChange={(e) => setForm({ ...form, defaultPerKmRate: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Default Driver Allowance (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultDriverAllowance}
                    onChange={(e) => setForm({ ...form, defaultDriverAllowance: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Default Fuel Charges (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultFuelCharges}
                    onChange={(e) => setForm({ ...form, defaultFuelCharges: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Fuel Billing Method</label>
                  <select
                    value={form.fuelBillingMethod}
                    onChange={(e) =>
                      setForm({ ...form, fuelBillingMethod: e.target.value as AppSettings['fuelBillingMethod'] })
                    }
                    className={inputClass}
                  >
                    <option value="Included in Rate">Included in Rate</option>
                    <option value="Actuals Extra">Actuals Extra</option>
                    <option value="Customer Borne">Customer Borne</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Default Toll Charges (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultTollCharges}
                    onChange={(e) => setForm({ ...form, defaultTollCharges: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Default Parking Charges (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultParkingCharges}
                    onChange={(e) => setForm({ ...form, defaultParkingCharges: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Default Extra KM Rate (₹/km)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultExtraKmRate}
                    onChange={(e) => setForm({ ...form, defaultExtraKmRate: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Default Extra Hour Rate (₹/hr)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultExtraHourRate}
                    onChange={(e) => setForm({ ...form, defaultExtraHourRate: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Default Night Charges (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.defaultNightCharges}
                    onChange={(e) => setForm({ ...form, defaultNightCharges: Number(e.target.value) })}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-white/8 space-y-4">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.gstEnabled}
                    onChange={(e) => setForm({ ...form, gstEnabled: e.target.checked })}
                    className="mt-1 accent-[#F5B700]"
                  />
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      Enable GST Calculation on Invoices
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Off by default. GST is never added automatically unless enabled here.
                    </p>
                  </div>
                </label>

                {form.gstEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClass}>Default GST Rate (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="28"
                        value={form.defaultGstRate}
                        onChange={(e) => setForm({ ...form, defaultGstRate: Number(e.target.value) })}
                        className={`${inputClass} font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>GSTIN (Printed on Invoices)</label>
                      <input
                        type="text"
                        value={form.gstNumber || ''}
                        onChange={(e) => setForm({ ...form, gstNumber: e.target.value.toUpperCase() })}
                        placeholder="Optional 15-character GSTIN"
                        className={`${inputClass} font-mono uppercase`}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'app' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Currency</label>
                <input type="text" value="INR (₹)" disabled className={`${inputClass} opacity-70`} />
              </div>
              <div>
                <label className={labelClass}>Date Format</label>
                <input type="text" value="DD-MM-YYYY" disabled className={`${inputClass} opacity-70`} />
              </div>
              <div>
                <label className={labelClass}>Theme</label>
                <select
                  value={form.theme}
                  onChange={(e) => {
                    const nextTheme = e.target.value as 'dark' | 'light';
                    setForm({ ...form, theme: nextTheme });
                    onThemeChange(nextTheme);
                  }}
                  className={inputClass}
                >
                  <option value="dark">Dark Navy &amp; Gold</option>
                  <option value="light">Light Crisp</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Invoice Prefix</label>
                <input
                  type="text"
                  maxLength={8}
                  value={form.invoicePrefix}
                  onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })}
                  placeholder="ETR"
                  className={`${inputClass} font-mono uppercase`}
                />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono">
                  Example: {form.invoicePrefix || 'ETR'}-{new Date().getFullYear()}-{String(form.nextInvoiceSeq).padStart(4, '0')}
                </p>
              </div>
              <div>
                <label className={labelClass}>Backup Reminder (days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={form.backupReminderDays}
                  onChange={(e) => setForm({ ...form, backupReminderDays: Number(e.target.value) })}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Install App on Device</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Add ERTIGA TAXI RENTAL to your mobile home screen or desktop for faster offline access.
                  </p>
                </div>
                <div className="sm:w-44 shrink-0">
                  <PWAInstallButton />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-white/8">
            <button type="submit" className={primaryBtnClass}>
              <Save className="h-4 w-4" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      ) : (
        <div className={`${cardClass} p-5 sm:p-6 max-w-2xl space-y-6`}>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/10 text-amber-700 dark:text-[#F5B700] shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Local Privacy Notice</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                All customer records, invoices, payments, and expenses stay strictly inside this device&apos;s
                local browser storage (localStorage). No data is transmitted to external servers. Please note that local browser storage
                is <strong>not equivalent to encrypted cloud backup</strong> — clearing browser storage will erase
                records unless you export regular JSON backups.
              </p>
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-white/8 pt-5">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Owner PIN Lock</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Status: {settings.pinEnabled ? 'Enabled (PIN hashed locally with SHA-256)' : 'Disabled'}
                </p>
              </div>
              {settings.pinEnabled && (
                <button type="button" onClick={handleDisablePin} className={dangerBtnClass}>
                  Disable PIN
                </button>
              )}
            </div>

            <form onSubmit={handleSetPin} className="space-y-4">
              {pinError && (
                <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
                  {pinError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>{settings.pinEnabled ? 'New PIN (4–6 digits)' : 'Set PIN (4–6 digits)'}</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinNew}
                    onChange={(e) => setPinNew(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className={`${inputClass} font-mono tracking-widest`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Confirm PIN</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinConfirm}
                    onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••"
                    className={`${inputClass} font-mono tracking-widest`}
                  />
                </div>
              </div>
              <button type="submit" className={primaryBtnClass}>
                <Lock className="h-4 w-4" />
                <span>{settings.pinEnabled ? 'Update PIN' : 'Enable PIN Lock'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
