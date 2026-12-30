import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from '../db/useLiveQuery';
import { AlertTriangle, Calculator, FileText, Plus, Save, UserPlus } from 'lucide-react';
import {
  cancelTripWithAdvanceRefund,
  createInvoiceFromBooking,
  db,
  generateNextId,
  writeAuditLog,
} from '../db/database';
import type {
  AppSettings,
  BillingMethod,
  Booking,
  Customer,
  NavSection,
  Trip,
  TripStatus,
  TripType,
} from '../types/models';
import {
  addMoney,
  calculateDurationHours,
  calculateTotalKm,
  computeBilling,
  formatINR,
  formatNumber,
  isDateTimeRangeInvalid,
  normalizeMobile,
  round2,
  subMoney,
  toDateTimeLocalValue,
  todayISO,
} from '../lib/money';
import {
  cardClass,
  inputClass,
  labelClass,
  Modal,
  PageHeader,
  primaryBtnClass,
  secondaryBtnClass,
} from '../components/UI';

const TRIP_TYPES: TripType[] = [
  'Local',
  'Outstation',
  'Airport Transfer',
  'Wedding / Event',
  'One-Way',
  'Round Trip',
  'Corporate',
];

interface Props {
  settings: AppSettings;
  editingBookingId?: string | null;
  onClearEditing: () => void;
  navigate: (section: NavSection) => void;
  toast: (type: 'success' | 'error' | 'warning' | 'info', msg: string) => void;
}

export const NewBookingPage: React.FC<Props> = ({
  settings,
  editingBookingId,
  onClearEditing,
  navigate,
  toast,
}) => {
  const customers = useLiveQuery(() => db.customers.filter((c) => !c.archived).toArray(), []) ?? [];
  const vehicles = useLiveQuery(() => db.vehicles.filter((v) => !v.archived).toArray(), []) ?? [];
  const packages = useLiveQuery(() => db.packages.filter((p) => p.isActive).toArray(), []) ?? [];

  const [customerId, setCustomerId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [vehicleRegInput, setVehicleRegInput] = useState('');
  const [bookingDate, setBookingDate] = useState(todayISO());
  const [journeyDate, setJourneyDate] = useState(todayISO());
  const [pickupLocation, setPickupLocation] = useState('');
  const [dropLocation, setDropLocation] = useState('');
  const [tripType, setTripType] = useState<TripType>('Local');
  const [status, setStatus] = useState<TripStatus>('Upcoming');
  const [driverName, setDriverName] = useState(settings.ownerName || '');
  const [notes, setNotes] = useState('');

  // Odometer & Time
  const [startingKm, setStartingKm] = useState('0');
  const [endingKm, setEndingKm] = useState('0');
  const [startingTime, setStartingTime] = useState(`${todayISO()}T09:00`);
  const [endingTime, setEndingTime] = useState(`${todayISO()}T17:00`);
  const [manualHours, setManualHours] = useState('');

  // Billing
  const [billingMethod, setBillingMethod] = useState<BillingMethod>('per_km');
  const [ratePerKm, setRatePerKm] = useState(String(settings.defaultPerKmRate || 0));
  const [selectedPackageId, setSelectedPackageId] = useState('');
  const [packagePrice, setPackagePrice] = useState('0');
  const [includedKm, setIncludedKm] = useState('80');
  const [includedHours, setIncludedHours] = useState('8');
  const [extraKmRate, setExtraKmRate] = useState(String(settings.defaultExtraKmRate || 0));
  const [extraHourRate, setExtraHourRate] = useState(String(settings.defaultExtraHourRate || 0));

  const [driverAllowance, setDriverAllowance] = useState(String(settings.defaultDriverAllowance || 0));
  const [nightCharges, setNightCharges] = useState(String(settings.defaultNightCharges || 0));
  const [fuelCharges, setFuelCharges] = useState(String(settings.defaultFuelCharges || 0));
  const [tollCharges, setTollCharges] = useState(String(settings.defaultTollCharges || 0));
  const [parkingCharges, setParkingCharges] = useState(String(settings.defaultParkingCharges || 0));
  const [extraCharges, setExtraCharges] = useState('0');
  const [discount, setDiscount] = useState('0');
  const [gstEnabled, setGstEnabled] = useState(Boolean(settings.gstEnabled));
  const [gstRate, setGstRate] = useState(String(settings.defaultGstRate || 5));

  // Advance Payment (Cash / UPI)
  const [advanceCash, setAdvanceCash] = useState('0');
  const [advanceUpi, setAdvanceUpi] = useState('0');
  const [advanceReference, setAdvanceReference] = useState('');

  const [existingBooking, setExistingBooking] = useState<Booking | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Quick Add Customer Modal
  const [custModal, setCustModal] = useState(false);
  const [quickCust, setQuickCust] = useState({ fullName: '', mobile: '', address: '', city: '' });
  const [quickCustErr, setQuickCustErr] = useState('');

  // Load existing booking when editing
  useEffect(() => {
    let active = true;
    if (editingBookingId) {
      db.bookings.get(editingBookingId).then((b) => {
        if (!active || !b) return;
        setExistingBooking(b);
        setCustomerId(b.customerId);
        setVehicleId(b.vehicleId);
        setVehicleRegInput(b.vehicleRegSnapshot || '');
        setBookingDate(b.bookingDate);
        setJourneyDate(b.journeyDate);
        setPickupLocation(b.pickupLocation);
        setDropLocation(b.dropLocation);
        setTripType(b.tripType);
        setStatus(b.status);
        setDriverName(b.driverName);
        setNotes(b.notes || '');
        setStartingKm(String(b.startingKm));
        setEndingKm(String(b.endingKm));
        setStartingTime(toDateTimeLocalValue(b.startingTime, b.journeyDate));
        setEndingTime(toDateTimeLocalValue(b.endingTime, b.journeyDate));
        setManualHours(String(b.tripDurationHours));
        setBillingMethod(b.billing.billingMethod);
        setRatePerKm(String(b.billing.ratePerKm));
        setSelectedPackageId(b.billing.packageId || '');
        setPackagePrice(String(b.billing.packagePrice));
        setIncludedKm(String(b.billing.includedKm));
        setIncludedHours(String(b.billing.includedHours));
        setExtraKmRate(String(b.billing.extraKmRate));
        setExtraHourRate(String(b.billing.extraHourRate));
        setDriverAllowance(String(b.billing.driverAllowance));
        setNightCharges(String(b.billing.nightCharges));
        setFuelCharges(String(b.billing.fuelCharges));
        setTollCharges(String(b.billing.tollCharges));
        setParkingCharges(String(b.billing.parkingCharges));
        setExtraCharges(String(b.billing.extraCharges));
        setDiscount(String(b.billing.discount));
        setGstEnabled(b.billing.gstEnabled);
        setGstRate(String(b.billing.gstRate));
        setAdvanceCash(String(b.advanceCash || 0));
        setAdvanceUpi(String(b.advanceUpi || 0));
        setAdvanceReference(b.advanceReference || '');
      });
    } else {
      setExistingBooking(null);
    }
    return () => {
      active = false;
    };
  }, [editingBookingId]);

  // Auto-select first vehicle if only one exists
  useEffect(() => {
    if (!vehicleId && vehicles.length > 0 && !editingBookingId) {
      setVehicleId(vehicles[0].id);
    }
  }, [vehicles, vehicleId, editingBookingId]);

  // Apply selected package template
  const handleSelectPackage = (pkgId: string) => {
    setSelectedPackageId(pkgId);
    const pkg = packages.find((p) => p.id === pkgId);
    if (!pkg) return;
    setPackagePrice(String(pkg.price));
    setIncludedKm(String(pkg.includedKm));
    setIncludedHours(String(pkg.includedHours));
    setExtraKmRate(String(pkg.extraKmRate));
    setExtraHourRate(String(pkg.extraHourRate));
    setDriverAllowance(String(pkg.driverAllowance));
    setNightCharges(String(pkg.nightCharges));
    setExtraCharges(String(pkg.additionalCharges));
  };

  const sKm = parseFloat(startingKm) || 0;
  const eKm = parseFloat(endingKm) || 0;
  const kmInvalid = eKm < sKm && endingKm !== '' && eKm !== 0;
  const totalKm = calculateTotalKm(sKm, eKm);

  const dateTimeInvalid = isDateTimeRangeInvalid(startingTime, endingTime);

  const advCashVal = Math.max(0, round2(advanceCash));
  const advUpiVal = Math.max(0, round2(advanceUpi));
  const totalAdvancePaid = addMoney(advCashVal, advUpiVal);

  const computedHours = useMemo(
    () => (manualHours !== '' ? Math.max(0, parseFloat(manualHours) || 0) : calculateDurationHours(startingTime, endingTime)),
    [manualHours, startingTime, endingTime]
  );

  const selectedPkgObj = packages.find((p) => p.id === selectedPackageId);

  const billing = useMemo(
    () =>
      computeBilling({
        billingMethod,
        startingKm: sKm,
        endingKm: eKm,
        ratePerKm: parseFloat(ratePerKm) || 0,
        packageId: selectedPackageId || undefined,
        packageName: selectedPkgObj?.name,
        packagePrice: parseFloat(packagePrice) || 0,
        includedKm: parseFloat(includedKm) || 0,
        includedHours: parseFloat(includedHours) || 0,
        actualHours: computedHours,
        extraKmRate: parseFloat(extraKmRate) || 0,
        extraHourRate: parseFloat(extraHourRate) || 0,
        driverAllowance: parseFloat(driverAllowance) || 0,
        nightCharges: parseFloat(nightCharges) || 0,
        fuelCharges: parseFloat(fuelCharges) || 0,
        tollCharges: parseFloat(tollCharges) || 0,
        parkingCharges: parseFloat(parkingCharges) || 0,
        extraCharges: parseFloat(extraCharges) || 0,
        discount: parseFloat(discount) || 0,
        gstEnabled,
        gstRate: parseFloat(gstRate) || 0,
      }),
    [
      billingMethod,
      sKm,
      eKm,
      ratePerKm,
      selectedPackageId,
      selectedPkgObj,
      packagePrice,
      includedKm,
      includedHours,
      computedHours,
      extraKmRate,
      extraHourRate,
      driverAllowance,
      nightCharges,
      fuelCharges,
      tollCharges,
      parkingCharges,
      extraCharges,
      discount,
      gstEnabled,
      gstRate,
    ]
  );

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickCustErr('');
    if (!quickCust.fullName.trim()) {
      setQuickCustErr('Customer name is required.');
      return;
    }
    if (normalizeMobile(quickCust.mobile).length < 10) {
      setQuickCustErr('Enter a valid 10-digit mobile number.');
      return;
    }
    const dup = customers.find((c) => normalizeMobile(c.mobile) === normalizeMobile(quickCust.mobile));
    if (dup) {
      setQuickCustErr(`Already registered: ${dup.fullName} (${dup.id}). Select them from the dropdown.`);
      return;
    }
    const now = new Date().toISOString();
    const id = await generateNextId('nextCustomerSeq', 'CUST');
    const c: Customer = {
      id,
      fullName: quickCust.fullName.trim(),
      mobile: quickCust.mobile.trim(),
      address: quickCust.address.trim(),
      city: quickCust.city.trim(),
      state: '',
      pinCode: '',
      registrationDate: todayISO(),
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    await db.customers.put(c);
    await writeAuditLog('customer', c.id, 'CREATE', `Quick-added customer ${c.fullName}`);
    setCustomerId(c.id);
    setQuickCust({ fullName: '', mobile: '', address: '', city: '' });
    setCustModal(false);
    toast('success', `Customer ${c.fullName} added and selected.`);
  };

  const persistBooking = async (invoiceMode: 'none' | 'Draft' | 'Finalized') => {
    setError('');
    if (!customerId) {
      setError('Please select or add a customer.');
      return;
    }
    if (!pickupLocation.trim() || !dropLocation.trim()) {
      setError('Pickup Location and Drop Location are required.');
      return;
    }
    if (sKm < 0 || eKm < 0) {
      setError('Kilometre readings cannot be negative.');
      return;
    }
    if (eKm > 0 && eKm < sKm) {
      setError('Ending KM cannot be less than Starting KM.');
      return;
    }
    if (dateTimeInvalid) {
      setError('Ending Date & Time cannot be earlier than Starting Date & Time.');
      return;
    }
    if (status === 'Cancelled' && invoiceMode !== 'none') {
      setError('Cannot create an invoice for a cancelled booking.');
      return;
    }

    setSaving(true);
    try {
      const cust = await db.customers.get(customerId);
      const veh = vehicleId ? await db.vehicles.get(vehicleId) : undefined;
      if (!cust) throw new Error('Selected customer not found.');

      const resolvedVehicleId = veh?.id || 'DEFAULT-ERTIGA';
      const resolvedVehicleName = veh?.name || 'Ertiga';
      const resolvedVehicleReg = veh?.registrationNumber || vehicleRegInput.trim().toUpperCase();

      const now = new Date().toISOString();
      let bookingId = existingBooking?.id ?? '';

      if (existingBooking) {
        const updatedBooking: Booking = {
          ...existingBooking,
          customerId: cust.id,
          customerNameSnapshot: cust.fullName,
          customerMobileSnapshot: cust.mobile,
          vehicleId: resolvedVehicleId,
          vehicleRegSnapshot: resolvedVehicleReg,
          vehicleNameSnapshot: resolvedVehicleName,
          bookingDate,
          journeyDate,
          pickupLocation: pickupLocation.trim(),
          dropLocation: dropLocation.trim(),
          tripType,
          startingKm: billing.startingKm,
          endingKm: billing.endingKm,
          totalKm: billing.totalKm,
          startingTime,
          endingTime,
          tripDurationHours: computedHours,
          driverName: driverName.trim() || settings.ownerName || '',
          notes: notes.trim() || undefined,
          status,
          billing,
          advanceCash: advCashVal,
          advanceUpi: advUpiVal,
          advancePaid: totalAdvancePaid,
          advanceReference: advanceReference.trim() || undefined,
          updatedAt: now,
        };
        await db.bookings.put(updatedBooking);
        const linkedTrip = await db.trips.where('bookingId').equals(existingBooking.id).first();
        if (linkedTrip) {
          await db.trips.put({
            ...linkedTrip,
            customerId: cust.id,
            vehicleId: resolvedVehicleId,
            journeyDate,
            pickupLocation: updatedBooking.pickupLocation,
            dropLocation: updatedBooking.dropLocation,
            startingKm: billing.startingKm,
            endingKm: billing.endingKm,
            totalKm: billing.totalKm,
            startingTime,
            endingTime,
            tripDurationHours: computedHours,
            driverName: updatedBooking.driverName,
            status,
            notes: updatedBooking.notes,
            updatedAt: now,
          });
        }
        await writeAuditLog('booking', updatedBooking.id, 'UPDATE', `Updated booking for ${cust.fullName}`);
        bookingId = updatedBooking.id;
      } else {
        bookingId = await generateNextId('nextBookingSeq', 'BKG', true);
        const tripId = await generateNextId('nextTripSeq', 'TRP', true);
        const newBooking: Booking = {
          id: bookingId,
          customerId: cust.id,
          customerNameSnapshot: cust.fullName,
          customerMobileSnapshot: cust.mobile,
          vehicleId: resolvedVehicleId,
          vehicleRegSnapshot: resolvedVehicleReg,
          vehicleNameSnapshot: resolvedVehicleName,
          bookingDate,
          journeyDate,
          pickupLocation: pickupLocation.trim(),
          dropLocation: dropLocation.trim(),
          tripType,
          startingKm: billing.startingKm,
          endingKm: billing.endingKm,
          totalKm: billing.totalKm,
          startingTime,
          endingTime,
          tripDurationHours: computedHours,
          driverName: driverName.trim() || settings.ownerName || '',
          notes: notes.trim() || undefined,
          status,
          billing,
          advanceCash: advCashVal,
          advanceUpi: advUpiVal,
          advancePaid: totalAdvancePaid,
          advanceReference: advanceReference.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };
        const newTrip: Trip = {
          id: tripId,
          bookingId,
          customerId: cust.id,
          vehicleId: resolvedVehicleId,
          journeyDate,
          pickupLocation: newBooking.pickupLocation,
          dropLocation: newBooking.dropLocation,
          startingKm: billing.startingKm,
          endingKm: billing.endingKm,
          totalKm: billing.totalKm,
          startingTime,
          endingTime,
          tripDurationHours: computedHours,
          driverName: newBooking.driverName,
          status,
          notes: newBooking.notes,
          updatedAt: now,
        };
        await db.transaction('rw', [db.bookings, db.trips, db.auditLogs], async () => {
          await db.bookings.put(newBooking);
          await db.trips.put(newTrip);
        });
        await writeAuditLog('booking', bookingId, 'CREATE', `Created booking ${bookingId} for ${cust.fullName} (${newBooking.pickupLocation} → ${newBooking.dropLocation})`);
      }

      if (status === 'Cancelled') {
        const res = await cancelTripWithAdvanceRefund(bookingId);
        if (res.refundedTotal > 0) {
          const parts = [
            res.refundedCash > 0 ? `Cash ${formatINR(res.refundedCash)}` : '',
            res.refundedUpi > 0 ? `UPI ${formatINR(res.refundedUpi)}` : '',
            res.refundedOther > 0 ? `Other ${formatINR(res.refundedOther)}` : '',
          ].filter(Boolean);
          toast(
            'success',
            `Booking ${bookingId} cancelled. Full advance refunded: ${formatINR(res.refundedTotal)}${parts.length ? ` (${parts.join(' · ')})` : ''}.`
          );
        } else {
          toast('success', existingBooking ? `Booking ${bookingId} cancelled.` : `Booking ${bookingId} saved as cancelled.`);
        }
        onClearEditing();
        navigate('trips');
      } else if (invoiceMode !== 'none') {
        const inv = await createInvoiceFromBooking(bookingId, invoiceMode, 0, notes);
        toast('success', `Saved booking ${bookingId} & created ${invoiceMode.toLowerCase()} invoice ${inv.invoiceNumber}.`);
        onClearEditing();
        navigate('invoices');
      } else {
        toast('success', existingBooking ? `Updated booking ${bookingId}.` : `Booking ${bookingId} saved.`);
        onClearEditing();
        navigate('trips');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save booking.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <PageHeader
        title={existingBooking ? `Edit Booking · ${existingBooking.id}` : 'New Booking'}
        description="Create a booking with automatic KM, duration, Per-KM or Fixed Package billing calculations."
        actions={
          existingBooking ? (
            <button
              type="button"
              onClick={() => {
                onClearEditing();
                navigate('trips');
              }}
              className={secondaryBtnClass}
            >
              Cancel Edit
            </button>
          ) : undefined
        }
      />

      {error && (
        <div className="mb-5 flex items-center gap-2 rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Main Form */}
        <div className="xl:col-span-8 space-y-6">
          {/* Customer, Vehicle & Route */}
          <div className={`${cardClass} p-5 space-y-4`}>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Trip &amp; Customer Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Customer *</label>
                  <button
                    type="button"
                    onClick={() => setCustModal(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-[#F5B700] hover:underline cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Add New
                  </button>
                </div>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} — {c.mobile}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Vehicle Reg. No. (Optional)</label>
                {vehicles.length > 0 ? (
                  <select
                    value={vehicleId}
                    onChange={(e) => setVehicleId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Ertiga (Default)</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.registrationNumber})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={vehicleRegInput}
                    onChange={(e) => setVehicleRegInput(e.target.value.toUpperCase())}
                    placeholder="e.g., MH 12 AB 1234"
                    className={`${inputClass} font-mono uppercase`}
                  />
                )}
              </div>

              <div>
                <label className={labelClass}>Booking Date</label>
                <input type="date" value={bookingDate} onChange={(e) => setBookingDate(e.target.value)} className={inputClass} />
              </div>

              <div>
                <label className={labelClass}>Journey Date *</label>
                <input type="date" value={journeyDate} onChange={(e) => setJourneyDate(e.target.value)} className={inputClass} />
              </div>

              <div>
                <label className={labelClass}>Pickup Location *</label>
                <input
                  type="text"
                  value={pickupLocation}
                  onChange={(e) => setPickupLocation(e.target.value)}
                  placeholder="City / Landmark / Airport"
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Drop Location *</label>
                <input
                  type="text"
                  value={dropLocation}
                  onChange={(e) => setDropLocation(e.target.value)}
                  placeholder="Destination"
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Trip Type</label>
                <select value={tripType} onChange={(e) => setTripType(e.target.value as TripType)} className={inputClass}>
                  {TRIP_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelClass}>Trip Status</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as TripStatus)} className={inputClass}>
                  <option value="Upcoming">Upcoming</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Driver Name</label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Assigned driver"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Odometer & Duration */}
          <div className={`${cardClass} p-5 space-y-4`}>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Kilometres &amp; Duration</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Starting KM</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={startingKm}
                  onChange={(e) => setStartingKm(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>Ending KM</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={endingKm}
                  onChange={(e) => setEndingKm(e.target.value)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>Total KM (Auto)</label>
                <div
                  className={`flex h-[42px] items-center rounded-lg border px-3.5 font-mono text-sm font-bold tabular-nums ${
                    kmInvalid
                      ? 'border-red-500 bg-red-500/10 text-red-600 dark:text-red-400'
                      : 'border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0B1120] text-amber-700 dark:text-[#F5B700]'
                  }`}
                >
                  {kmInvalid ? 'Invalid (End < Start)' : `${formatNumber(totalKm, 2)} km`}
                </div>
              </div>

              <div className="sm:col-span-3 grid grid-cols-1 md:grid-cols-12 gap-4">
                <div className="md:col-span-5">
                  <label className={labelClass}>Starting Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    value={startingTime}
                    onChange={(e) => {
                      setStartingTime(e.target.value);
                      setManualHours('');
                    }}
                    className={`${inputClass} font-mono text-xs sm:text-sm`}
                  />
                </div>
                <div className="md:col-span-5">
                  <label className={labelClass}>Ending Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    value={endingTime}
                    onChange={(e) => {
                      setEndingTime(e.target.value);
                      setManualHours('');
                    }}
                    className={`${inputClass} font-mono text-xs sm:text-sm`}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className={labelClass}>Duration (hrs)</label>
                  {dateTimeInvalid ? (
                    <div className="flex h-[42px] items-center rounded-lg border border-red-500 bg-red-500/10 px-2.5 font-mono text-xs font-semibold text-red-600 dark:text-red-400">
                      Invalid
                    </div>
                  ) : (
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      value={manualHours !== '' ? manualHours : String(computedHours)}
                      onChange={(e) => setManualHours(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Billing Method & Charges */}
          <div className={`${cardClass} p-5 space-y-5`}>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Calculator className="h-4 w-4 text-amber-700 dark:text-[#F5B700]" />
                <span>Billing Calculation</span>
              </h2>
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-[#141E33] p-1 w-fit">
                <button
                  type="button"
                  onClick={() => setBillingMethod('per_km')}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    billingMethod === 'per_km'
                      ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14]'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Per KM Billing
                </button>
                <button
                  type="button"
                  onClick={() => setBillingMethod('package')}
                  className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    billingMethod === 'package'
                      ? 'bg-white dark:bg-[#F5B700] text-slate-900 dark:text-[#070B14]'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Fixed Package
                </button>
              </div>
            </div>

            {billingMethod === 'per_km' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Rate Per KM (₹/km)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={ratePerKm}
                    onChange={(e) => setRatePerKm(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Basic Rent (Total KM × Rate)</label>
                  <div className="flex h-[42px] items-center rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0B1120] px-3.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatINR(billing.basicRent)}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className={labelClass}>Select Rental Package Template</label>
                  <select
                    value={selectedPackageId}
                    onChange={(e) => handleSelectPackage(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Choose a package...</option>
                    {packages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {formatINR(p.price)} ({p.includedHours} hrs / {p.includedKm} km)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>Package Price (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={packagePrice}
                      onChange={(e) => setPackagePrice(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Included KM</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={includedKm}
                      onChange={(e) => setIncludedKm(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Included Hours</label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      value={includedHours}
                      onChange={(e) => setIncludedHours(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Extra KM Rate (₹/km)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={extraKmRate}
                      onChange={(e) => setExtraKmRate(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Extra Hour Rate (₹/hr)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={extraHourRate}
                      onChange={(e) => setExtraHourRate(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Extra Charges Auto</label>
                    <div className="flex h-[42px] items-center rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-[#0B1120] px-3 font-mono text-xs tabular-nums text-amber-700 dark:text-[#F5B700]">
                      {billing.extraKm}km / {billing.extraHours}h
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-white/8">
              <div>
                <label className={labelClass}>Driver Allowance (₹)</label>
                <input type="number" step="0.01" min="0" value={driverAllowance} onChange={(e) => setDriverAllowance(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Night Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={nightCharges} onChange={(e) => setNightCharges(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Fuel Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={fuelCharges} onChange={(e) => setFuelCharges(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Toll Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={tollCharges} onChange={(e) => setTollCharges(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Parking Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={parkingCharges} onChange={(e) => setParkingCharges(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Extra Charges (₹)</label>
                <input type="number" step="0.01" min="0" value={extraCharges} onChange={(e) => setExtraCharges(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div>
                <label className={labelClass}>Discount (₹)</label>
                <input type="number" step="0.01" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
              </div>
              <div className="sm:col-span-2 flex items-end gap-3">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 h-[42px] cursor-pointer">
                  <input type="checkbox" checked={gstEnabled} onChange={(e) => setGstEnabled(e.target.checked)} className="accent-[#F5B700]" />
                  <span>Apply GST</span>
                </label>
                {gstEnabled && (
                  <div className="w-28">
                    <label className={labelClass}>GST (%)</label>
                    <input type="number" step="0.01" min="0" max="28" value={gstRate} onChange={(e) => setGstRate(e.target.value)} className={`${inputClass} font-mono tabular-nums`} />
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className={labelClass}>Trip Notes</label>
              <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Special pickup instructions, route notes..." className={inputClass} />
            </div>
          </div>
        </div>

        {/* Sticky Live Bill Breakdown */}
        <div className="xl:col-span-4 xl:sticky xl:top-20 space-y-4">
          <div className={`${cardClass} p-5`}>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-white/8">
              Live Bill Breakdown
            </h2>

            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-600 dark:text-slate-400">
                  {billingMethod === 'per_km'
                    ? `Basic Rent (${formatNumber(billing.totalKm, 2)} km)`
                    : `Package (${selectedPkgObj?.name || 'Custom'})`}
                </dt>
                <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{formatINR(billing.basicRent)}</dd>
              </div>
              {billing.extraKmCharge > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Extra KM ({formatNumber(billing.extraKm, 2)} km)</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{formatINR(billing.extraKmCharge)}</dd>
                </div>
              )}
              {billing.extraHourCharge > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Extra Hours ({formatNumber(billing.extraHours, 2)} hr)</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{formatINR(billing.extraHourCharge)}</dd>
                </div>
              )}
              {billing.driverAllowance > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Driver Allowance</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.driverAllowance)}</dd>
                </div>
              )}
              {billing.nightCharges > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Night Charges</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.nightCharges)}</dd>
                </div>
              )}
              {billing.fuelCharges > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Fuel Charges</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.fuelCharges)}</dd>
                </div>
              )}
              {billing.tollCharges > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Toll Charges</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.tollCharges)}</dd>
                </div>
              )}
              {billing.parkingCharges > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Parking Charges</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.parkingCharges)}</dd>
                </div>
              )}
              {billing.extraCharges > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">Extra Charges</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.extraCharges)}</dd>
                </div>
              )}

              <div className="flex justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-white/8">
                <dt className="text-slate-700 dark:text-slate-300 font-medium">Subtotal</dt>
                <dd className="font-mono tabular-nums font-medium">{formatINR(billing.subtotal)}</dd>
              </div>
              {billing.discount > 0 && (
                <div className="flex justify-between gap-2 text-emerald-700 dark:text-emerald-400">
                  <dt>Discount</dt>
                  <dd className="font-mono tabular-nums">- {formatINR(billing.discount)}</dd>
                </div>
              )}
              {billing.gstEnabled && (
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-600 dark:text-slate-400">GST ({formatNumber(billing.gstRate, 2)}%)</dt>
                  <dd className="font-mono tabular-nums">{formatINR(billing.gstAmount)}</dd>
                </div>
              )}

              <div className="flex justify-between items-baseline gap-2 pt-3 border-t border-slate-300 dark:border-white/15">
                <dt className="font-display text-base font-bold text-slate-900 dark:text-white">Final Bill</dt>
                <dd className="font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-[#F5B700]">
                  {formatINR(billing.finalBill)}
                </dd>
              </div>
            </dl>

            {/* Advance Payment (Cash / UPI) */}
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-white/8 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                  Advance Paid Amount
                </h3>
                {totalAdvancePaid > 0 && (
                  <span className="font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatINR(totalAdvancePaid)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Cash Paid (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={advanceCash}
                    onChange={(e) => setAdvanceCash(e.target.value)}
                    disabled={Boolean(existingBooking?.invoiceId || existingBooking?.advanceRefunded)}
                    className={`${inputClass} font-mono tabular-nums py-2`}
                  />
                </div>
                <div>
                  <label className={labelClass}>UPI Paid (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={advanceUpi}
                    onChange={(e) => setAdvanceUpi(e.target.value)}
                    disabled={Boolean(existingBooking?.invoiceId || existingBooking?.advanceRefunded)}
                    className={`${inputClass} font-mono tabular-nums py-2`}
                  />
                </div>
              </div>
              {advUpiVal > 0 && (
                <div>
                  <label className={labelClass}>UPI Ref / UTR (Optional)</label>
                  <input
                    type="text"
                    value={advanceReference}
                    onChange={(e) => setAdvanceReference(e.target.value)}
                    disabled={Boolean(existingBooking?.invoiceId || existingBooking?.advanceRefunded)}
                    placeholder="Transaction reference"
                    className={`${inputClass} font-mono text-xs py-2`}
                  />
                </div>
              )}
              {existingBooking?.advanceRefunded ? (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Full advance ({formatINR(existingBooking.advanceRefundedAmount || 0)}) was refunded upon cancellation — see Payments tab.
                </p>
              ) : existingBooking?.invoiceId ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Invoice already created — record additional payments from the Payments tab.
                </p>
              ) : status === 'Cancelled' && totalAdvancePaid > 0 ? (
                <p className="text-[11px] text-amber-700 dark:text-[#F5B700]">
                  Saving as Cancelled will automatically refund the full advance of {formatINR(totalAdvancePaid)}.
                </p>
              ) : null}
              {(() => {
                const balanceDue = Math.max(0, subMoney(billing.finalBill, totalAdvancePaid));
                const excess = Math.max(0, subMoney(totalAdvancePaid, billing.finalBill));
                return (
                  <div className="flex justify-between items-baseline rounded-lg border border-slate-200 dark:border-white/8 bg-slate-50 dark:bg-[#0B1120] px-3 py-2.5 text-sm">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {excess > 0 ? 'Excess / Credit' : 'Balance Due'}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        excess > 0
                          ? 'text-amber-700 dark:text-[#F5B700]'
                          : balanceDue === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {formatINR(excess > 0 ? excess : balanceDue)}
                    </span>
                  </div>
                );
              })()}
            </div>

            <div className="mt-5 space-y-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => persistBooking('none')}
                className={`${primaryBtnClass} w-full`}
              >
                <Save className="h-4 w-4" />
                <span>{existingBooking ? 'Update Booking' : 'Save Booking'}</span>
              </button>
              {!existingBooking?.invoiceId && status !== 'Cancelled' && (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => persistBooking('Finalized')}
                    className={`${secondaryBtnClass} w-full`}
                  >
                    <FileText className="h-4 w-4" />
                    <span>Save &amp; Finalize Invoice</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => persistBooking('Draft')}
                    className="w-full py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-[#F5B700] cursor-pointer"
                  >
                    Save as Booking + Draft Invoice
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Add Customer Modal */}
      <Modal
        open={custModal}
        onClose={() => setCustModal(false)}
        title="Quick Add Customer"
        subtitle="Add customer details without losing your booking progress."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleQuickAddCustomer} className="space-y-4">
          {quickCustErr && (
            <div className="rounded-lg border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {quickCustErr}
            </div>
          )}
          <div>
            <label className={labelClass}>Full Name *</label>
            <input type="text" required value={quickCust.fullName} onChange={(e) => setQuickCust({ ...quickCust, fullName: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Mobile Number *</label>
            <input type="tel" required value={quickCust.mobile} onChange={(e) => setQuickCust({ ...quickCust, mobile: e.target.value })} className={`${inputClass} font-mono tabular-nums`} />
          </div>
          <div>
            <label className={labelClass}>Address</label>
            <input type="text" value={quickCust.address} onChange={(e) => setQuickCust({ ...quickCust, address: e.target.value })} className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>City</label>
            <input type="text" value={quickCust.city} onChange={(e) => setQuickCust({ ...quickCust, city: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCustModal(false)} className={secondaryBtnClass}>
              Cancel
            </button>
            <button type="submit" className={primaryBtnClass}>
              <Plus className="h-4 w-4" /> Save &amp; Select
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
