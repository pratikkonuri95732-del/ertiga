export type NavSection =
  | 'dashboard'
  | 'customers'
  | 'new-booking'
  | 'trips'
  | 'invoices'
  | 'payments'
  | 'expenses'
  | 'reports'
  | 'packages'
  | 'settings'
  | 'firebase-cloud'
  | 'google-sheets'
  | 'backup';

export type FuelType = 'Petrol' | 'Diesel' | 'CNG' | 'Petrol + CNG' | 'Electric' | 'Hybrid';
export type TripStatus = 'Upcoming' | 'Ongoing' | 'Completed' | 'Cancelled';
export type TripType = 'Local' | 'Outstation' | 'Airport Transfer' | 'Wedding / Event' | 'One-Way' | 'Round Trip' | 'Corporate';
export type BillingMethod = 'per_km' | 'package';
export type InvoiceStatus = 'Draft' | 'Finalized' | 'Cancelled';
export type PaymentStatus = 'UNPAID' | 'PARTIALLY PAID' | 'PAID';
export type PaymentMethod = 'Cash' | 'UPI' | 'Bank Transfer' | 'Other';
export type PaymentEntryType = 'Advance' | 'Partial' | 'Full' | 'Refund';
export type ExpenseCategory =
  | 'Fuel'
  | 'Diesel/Petrol/CNG'
  | 'Toll'
  | 'Parking'
  | 'Driver Allowance'
  | 'Vehicle Maintenance'
  | 'Repairs'
  | 'Insurance'
  | 'Permit'
  | 'Other Expenses';

export interface Customer {
  id: string; // e.g., CUST-0001
  fullName: string;
  mobile: string;
  alternateMobile?: string;
  email?: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  notes?: string;
  registrationDate: string; // YYYY-MM-DD
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Vehicle {
  id: string; // e.g., VEH-0001
  name: string;
  model: string;
  registrationNumber: string;
  fuelType: FuelType;
  seatingCapacity: number;
  insuranceExpiry?: string; // YYYY-MM-DD
  permitExpiry?: string; // YYYY-MM-DD
  notes?: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RentalPackage {
  id: string; // e.g., PKG-0001
  name: string;
  price: number;
  includedKm: number;
  includedHours: number;
  extraKmRate: number;
  extraHourRate: number;
  driverAllowance: number;
  nightCharges: number;
  additionalCharges: number;
  description?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BillingCharges {
  billingMethod: BillingMethod;
  // Per-KM inputs
  startingKm: number;
  endingKm: number;
  totalKm: number;
  ratePerKm: number;
  // Package inputs
  packageId?: string;
  packageName?: string;
  packagePrice: number;
  includedKm: number;
  includedHours: number;
  actualHours: number;
  extraKm: number;
  extraKmRate: number;
  extraKmCharge: number;
  extraHours: number;
  extraHourRate: number;
  extraHourCharge: number;
  // Common additional charges
  driverAllowance: number;
  nightCharges: number;
  fuelCharges: number;
  tollCharges: number;
  parkingCharges: number;
  extraCharges: number;
  discount: number;
  // Tax
  gstEnabled: boolean;
  gstRate: number; // percentage e.g. 5 or 12
  gstAmount: number;
  // Computed totals
  basicRent: number;
  additionalTotal: number;
  subtotal: number;
  finalBill: number;
}

export interface Booking {
  id: string; // e.g., BKG-2026-0001
  customerId: string;
  customerNameSnapshot: string;
  customerMobileSnapshot: string;
  vehicleId: string;
  vehicleRegSnapshot: string;
  vehicleNameSnapshot: string;
  bookingDate: string; // YYYY-MM-DD
  journeyDate: string; // YYYY-MM-DD
  pickupLocation: string;
  dropLocation: string;
  tripType: TripType;
  startingKm: number;
  endingKm: number;
  totalKm: number;
  startingTime: string; // YYYY-MM-DDTHH:mm (or legacy HH:mm)
  endingTime: string; // YYYY-MM-DDTHH:mm (or legacy HH:mm)
  tripDurationHours: number;
  driverName: string;
  notes?: string;
  status: TripStatus;
  billing: BillingCharges;
  advanceCash?: number;
  advanceUpi?: number;
  advancePaid?: number;
  advanceReference?: string;
  advanceRefunded?: boolean;
  advanceRefundCash?: number;
  advanceRefundUpi?: number;
  advanceRefundedAmount?: number;
  advanceRefundedAt?: string;
  invoiceId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Trip {
  id: string; // TRP-2026-0001 (1:1 synced with booking)
  bookingId: string;
  customerId: string;
  vehicleId: string;
  journeyDate: string;
  pickupLocation: string;
  dropLocation: string;
  startingKm: number;
  endingKm: number;
  totalKm: number;
  startingTime: string; // YYYY-MM-DDTHH:mm (or legacy HH:mm)
  endingTime: string; // YYYY-MM-DDTHH:mm (or legacy HH:mm)
  tripDurationHours: number;
  driverName: string;
  status: TripStatus;
  notes?: string;
  updatedAt: string;
}

export interface Invoice {
  id: string; // INV unique internal id or same as invoiceNumber
  invoiceNumber: string; // e.g. ETR-2026-0001
  bookingId: string;
  customerId: string;
  customerSnapshot: {
    fullName: string;
    mobile: string;
    address: string;
    city: string;
    state: string;
    pinCode: string;
  };
  vehicleSnapshot: {
    name: string;
    model: string;
    registrationNumber: string;
  };
  businessSnapshot: {
    businessName: string;
    ownerName: string;
    contactNumber: string;
    businessAddress: string;
    invoiceFooter: string;
    logoDataUrl?: string;
  };
  invoiceDate: string; // YYYY-MM-DD
  journeyDate: string; // YYYY-MM-DD
  pickupLocation: string;
  dropLocation: string;
  driverName: string;
  billing: BillingCharges;
  previousBalance: number;
  totalBill: number; // billing.finalBill
  amountReceived: number; // net payments (sum of non-refund minus refund)
  remainingBalance: number; // max(0, totalBill - amountReceived)
  excessAmount: number; // max(0, amountReceived - totalBill)
  status: InvoiceStatus;
  paymentStatus: PaymentStatus;
  notes?: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  finalizedAt?: string;
}

export interface Payment {
  id: string; // PAY-2026-0001
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerNameSnapshot: string;
  paymentDate: string; // YYYY-MM-DD
  amount: number; // positive number; entryType='Refund' subtracts
  method: PaymentMethod;
  entryType: PaymentEntryType;
  referenceNumber?: string;
  notes?: string;
  createdAt: string;
}

export interface Expense {
  id: string; // EXP-2026-0001
  expenseDate: string; // YYYY-MM-DD
  category: ExpenseCategory;
  amount: number;
  description: string;
  paymentMethod: PaymentMethod;
  vehicleId?: string;
  notes?: string;
  receiptDataUrl?: string;
  receiptName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  id: 'app-settings';
  // Business Profile
  businessName: string;
  ownerName: string;
  contactNumber: string;
  whatsappNumber: string;
  businessAddress: string;
  logoDataUrl?: string;
  invoiceFooter: string;
  // Billing Defaults
  defaultPerKmRate: number;
  defaultDriverAllowance: number;
  defaultFuelCharges: number;
  defaultTollCharges: number;
  defaultParkingCharges: number;
  defaultExtraKmRate: number;
  defaultExtraHourRate: number;
  defaultNightCharges: number;
  fuelBillingMethod: 'Included in Rate' | 'Actuals Extra' | 'Customer Borne';
  gstEnabled: boolean;
  defaultGstRate: number;
  gstNumber?: string;
  // Application Settings
  currency: 'INR';
  dateFormat: 'DD-MM-YYYY';
  theme: 'dark' | 'light';
  invoicePrefix: string;
  autoInvoiceNumbering: boolean;
  lastBackupDate?: string;
  backupReminderDays: number;
  // Google Sheets sync link metadata (no OAuth tokens stored here)
  googleSheetId?: string;
  googleSheetTitle?: string;
  googleSheetUrl?: string;
  lastGoogleSheetSyncAt?: string;
  // Security
  pinEnabled: boolean;
  pinHash?: string;
  pinSalt?: string;
  // Counters
  nextCustomerSeq: number;
  nextVehicleSeq: number;
  nextBookingSeq: number;
  nextTripSeq: number;
  nextInvoiceSeq: number;
  nextPaymentSeq: number;
  nextExpenseSeq: number;
  nextPackageSeq: number;
  updatedAt: string;
}

export interface AuditLog {
  id: string; // LOG-...
  timestamp: string;
  entityType: 'customer' | 'vehicle' | 'booking' | 'invoice' | 'payment' | 'expense' | 'package' | 'settings' | 'backup';
  entityId: string;
  action: string;
  summary: string;
  previousValue?: string;
  newValue?: string;
}

export interface BackupPayload {
  app: 'ERTIGA TAXI RENTAL';
  schemaVersion: number;
  exportedAt: string;
  counts: Record<string, number>;
  data: {
    customers: Customer[];
    vehicles: Vehicle[];
    bookings: Booking[];
    trips: Trip[];
    invoices: Invoice[];
    payments: Payment[];
    expenses: Expense[];
    packages: RentalPackage[];
    settings: AppSettings[];
    auditLogs: AuditLog[];
  };
}
