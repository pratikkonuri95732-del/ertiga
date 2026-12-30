import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import { verifyPin } from '../lib/security';
import { BrandLogo } from './BrandLogo';
import type { AppSettings } from '../types/models';

export const PinLockScreen: React.FC<{
  settings: AppSettings;
  onUnlock: () => void;
}> = ({ settings, onUnlock }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!settings.pinSalt || !settings.pinHash) {
      onUnlock();
      return;
    }
    const ok = await verifyPin(pin, settings.pinSalt, settings.pinHash);
    if (ok) {
      setPin('');
      onUnlock();
    } else {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#070B14] p-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#101829] p-7 shadow-2xl">
        <div className="flex justify-center mb-6">
          <BrandLogo logoDataUrl={settings.logoDataUrl} businessName={settings.businessName} />
        </div>
        <div className="text-center mb-6">
          <h1 className="font-display text-lg font-bold text-white flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 text-[#F5B700]" />
            <span>App Locked</span>
          </h1>
          <p className="mt-1 text-xs text-slate-400">Enter your local owner PIN to access business records.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-center text-xs text-red-300">
              {error}
            </div>
          )}
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            className="w-full rounded-lg border border-white/15 bg-[#070B14] px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] text-[#F5B700] focus:border-[#F5B700] focus:outline-none"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-[#F5B700] py-3 text-sm font-bold text-[#070B14] hover:bg-[#FACC15] transition-colors cursor-pointer"
          >
            Unlock
          </button>
        </form>
      </div>
    </div>
  );
};
