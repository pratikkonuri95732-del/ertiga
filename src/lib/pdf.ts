import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Invoice, Payment } from '../types/models';
import { formatDateDDMMYYYY, formatNumber } from './money';

function pdfINR(val: number | undefined | null): string {
  const num = Number.isFinite(Number(val)) ? Number(val) : 0;
  return `Rs. ${num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function drawDefaultBrandMark(doc: jsPDF, x: number, y: number, size: number): void {
  // Deep black rounded emblem with gold car silhouette + location pin
  doc.setFillColor(7, 11, 20);
  doc.roundedRect(x, y, size, size, 2.5, 2.5, 'F');
  doc.setDrawColor(245, 183, 0);
  doc.setLineWidth(0.5);
  doc.roundedRect(x + 0.8, y + 0.8, size - 1.6, size - 1.6, 2, 2, 'S');

  // Pin head
  doc.setFillColor(245, 183, 0);
  doc.circle(x + size / 2, y + size * 0.28, size * 0.08, 'F');
  doc.setFillColor(7, 11, 20);
  doc.circle(x + size / 2, y + size * 0.28, size * 0.032, 'F');

  // Car silhouette
  doc.setFillColor(245, 183, 0);
  doc.roundedRect(x + size * 0.16, y + size * 0.48, size * 0.68, size * 0.18, 1.5, 1.5, 'F');
  doc.roundedRect(x + size * 0.25, y + size * 0.40, size * 0.46, size * 0.12, 1.5, 1.5, 'F');
  // Windows
  doc.setFillColor(11, 17, 32);
  doc.rect(x + size * 0.29, y + size * 0.425, size * 0.17, size * 0.075, 'F');
  doc.rect(x + size * 0.49, y + size * 0.425, size * 0.17, size * 0.075, 'F');
  // Wheels
  doc.setFillColor(7, 11, 20);
  doc.circle(x + size * 0.30, y + size * 0.67, size * 0.08, 'F');
  doc.circle(x + size * 0.70, y + size * 0.67, size * 0.08, 'F');
  doc.setFillColor(245, 183, 0);
  doc.circle(x + size * 0.30, y + size * 0.67, size * 0.03, 'F');
  doc.circle(x + size * 0.70, y + size * 0.67, size * 0.03, 'F');
  // Road bar
  doc.setFillColor(245, 183, 0);
  doc.rect(x + size * 0.18, y + size * 0.80, size * 0.64, size * 0.04, 'F');
}

export function generateInvoicePdf(invoice: Invoice, payments: Payment[] = [], gstNumber?: string): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Top Header Band
  doc.setFillColor(7, 11, 20);
  doc.rect(0, 0, pageWidth, 42, 'F');
  doc.setFillColor(245, 183, 0);
  doc.rect(0, 42, pageWidth, 1.5, 'F');

  // Logo
  if (invoice.businessSnapshot.logoDataUrl && invoice.businessSnapshot.logoDataUrl.startsWith('data:image/')) {
    try {
      const format = invoice.businessSnapshot.logoDataUrl.includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(invoice.businessSnapshot.logoDataUrl, format, margin, 9, 22, 22);
    } catch {
      drawDefaultBrandMark(doc, margin, 9, 22);
    }
  } else {
    drawDefaultBrandMark(doc, margin, 9, 22);
  }

  // Business Details
  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(invoice.businessSnapshot.businessName || 'ERTIGA TAXI RENTAL', margin + 27, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  let by = 22.5;
  if (invoice.businessSnapshot.businessAddress) {
    const addrLines = doc.splitTextToSize(invoice.businessSnapshot.businessAddress, 85);
    doc.text(addrLines, margin + 27, by);
    by += addrLines.length * 3.8;
  }
  const contactLine = [
    invoice.businessSnapshot.ownerName ? `Prop: ${invoice.businessSnapshot.ownerName}` : '',
    invoice.businessSnapshot.contactNumber ? `Ph: ${invoice.businessSnapshot.contactNumber}` : '',
    gstNumber && invoice.billing.gstEnabled ? `GSTIN: ${gstNumber}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (contactLine) {
    doc.text(contactLine, margin + 27, Math.min(by + 1, 35));
  }

  // Right side Invoice Label
  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(invoice.status === 'Draft' ? 'DRAFT INVOICE' : 'TAX INVOICE', pageWidth - margin, 17, { align: 'right' });

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(invoice.invoiceNumber, pageWidth - margin, 24, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Date: ${formatDateDDMMYYYY(invoice.invoiceDate)}`, pageWidth - margin, 29.5, { align: 'right' });
  doc.text(`Booking: ${invoice.bookingId}`, pageWidth - margin, 34.5, { align: 'right' });

  // Customer & Trip Info Two-Column Section
  let y = 52;
  const colW = (pageWidth - margin * 2 - 8) / 2;

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, y, colW, 38, 2, 2, 'FD');
  doc.roundedRect(margin + colW + 8, y, colW, 38, 2, 2, 'FD');

  // Bill To
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('BILLED TO', margin + 4, y + 6);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(invoice.customerSnapshot.fullName || '—', margin + 4, y + 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Mobile: ${invoice.customerSnapshot.mobile || '—'}`, margin + 4, y + 18);
  const custAddr = [
    invoice.customerSnapshot.address,
    invoice.customerSnapshot.city,
    invoice.customerSnapshot.state,
    invoice.customerSnapshot.pinCode,
  ]
    .filter(Boolean)
    .join(', ');
  if (custAddr) {
    const lines = doc.splitTextToSize(custAddr, colW - 8);
    doc.text(lines.slice(0, 3), margin + 4, y + 23.5);
  }

  // Trip Details
  const rx = margin + colW + 8;
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('TRIP & VEHICLE DETAILS', rx + 4, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Journey Date: ${formatDateDDMMYYYY(invoice.journeyDate)}`, rx + 4, y + 12.5);
  doc.text(
    `Vehicle: ${invoice.vehicleSnapshot.name} (${invoice.vehicleSnapshot.registrationNumber || '—'})`,
    rx + 4,
    y + 18
  );
  doc.text(`Driver: ${invoice.driverName || '—'}`, rx + 4, y + 23.5);
  const route = `${invoice.pickupLocation}  ->  ${invoice.dropLocation}`;
  const routeLines = doc.splitTextToSize(route, colW - 8);
  doc.text(routeLines.slice(0, 2), rx + 4, y + 29);

  // Odometer & Rental Type Strip
  y += 43;
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 14, 1.5, 1.5, 'F');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  const strips = [
    ['Rental Type', invoice.billing.billingMethod === 'per_km' ? 'Per KM' : `Package (${invoice.billing.packageName || 'Fixed'})`],
    ['Start KM', formatNumber(invoice.billing.startingKm, 1)],
    ['End KM', formatNumber(invoice.billing.endingKm, 1)],
    ['Total KM', `${formatNumber(invoice.billing.totalKm, 2)} km`],
    ['Duration', `${formatNumber(invoice.billing.actualHours, 2)} hrs`],
  ];
  const segW = (pageWidth - margin * 2) / strips.length;
  strips.forEach(([label, val], idx) => {
    const sx = margin + idx * segW + 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(label, sx, y + 5.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(val, sx, y + 10.6);
  });

  // Charges Table
  const b = invoice.billing;
  const rows: Array<[string, string, string]> = [];
  if (b.billingMethod === 'per_km') {
    rows.push([
      'Basic Rental (Per KM)',
      `${formatNumber(b.totalKm, 2)} km x ${pdfINR(b.ratePerKm)}/km`,
      pdfINR(b.basicRent),
    ]);
  } else {
    rows.push([
      `Package Base (${b.packageName || 'Fixed Package'})`,
      `Includes ${formatNumber(b.includedKm, 0)} km / ${formatNumber(b.includedHours, 1)} hrs`,
      pdfINR(b.basicRent),
    ]);
    if (b.extraKm > 0 || b.extraKmCharge > 0) {
      rows.push([
        'Extra KM Charges',
        `${formatNumber(b.extraKm, 2)} km x ${pdfINR(b.extraKmRate)}/km`,
        pdfINR(b.extraKmCharge),
      ]);
    }
    if (b.extraHours > 0 || b.extraHourCharge > 0) {
      rows.push([
        'Extra Hour Charges',
        `${formatNumber(b.extraHours, 2)} hrs x ${pdfINR(b.extraHourRate)}/hr`,
        pdfINR(b.extraHourCharge),
      ]);
    }
  }
  if (b.driverAllowance > 0) rows.push(['Driver Allowance', 'Applicable allowance', pdfINR(b.driverAllowance)]);
  if (b.nightCharges > 0) rows.push(['Night Charges', 'Night halt / driving charges', pdfINR(b.nightCharges)]);
  if (b.fuelCharges > 0) rows.push(['Fuel Charges', 'Additional fuel', pdfINR(b.fuelCharges)]);
  if (b.tollCharges > 0) rows.push(['Toll Charges', 'Highway tolls', pdfINR(b.tollCharges)]);
  if (b.parkingCharges > 0) rows.push(['Parking Charges', 'Parking receipts', pdfINR(b.parkingCharges)]);
  if (b.extraCharges > 0) rows.push(['Extra Charges', 'Miscellaneous charges', pdfINR(b.extraCharges)]);

  autoTable(doc, {
    startY: y + 20,
    margin: { left: margin, right: margin },
    head: [['Description', 'Details / Calculation', 'Amount']],
    body: rows,
    theme: 'grid',
    headStyles: {
      fillColor: [11, 17, 32],
      textColor: [245, 183, 0],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [30, 41, 59],
    },
    columnStyles: {
      0: { cellWidth: 62, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 38, halign: 'right' },
    },
  });

  // Totals Summary Box
  let afterTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 60;
  afterTableY += 6;

  const summaryRows: Array<[string, string]> = [['Subtotal', pdfINR(b.subtotal)]];
  if (b.discount > 0) summaryRows.push(['Discount', `- ${pdfINR(b.discount)}`]);
  if (b.gstEnabled) summaryRows.push([`GST (${formatNumber(b.gstRate, 2)}%)`, pdfINR(b.gstAmount)]);
  summaryRows.push(['Total Bill', pdfINR(invoice.totalBill)]);
  if (invoice.previousBalance > 0) {
    summaryRows.push(['Previous Pending Balance', pdfINR(invoice.previousBalance)]);
  }
  summaryRows.push(['Amount Received', pdfINR(invoice.amountReceived)]);
  summaryRows.push([
    invoice.excessAmount > 0 ? 'Excess / Credit' : 'Remaining Balance',
    pdfINR(invoice.excessAmount > 0 ? invoice.excessAmount : invoice.remainingBalance),
  ]);

  autoTable(doc, {
    startY: afterTableY,
    margin: { left: pageWidth - margin - 86, right: margin },
    body: summaryRows,
    theme: 'plain',
    styles: { fontSize: 8.5, cellPadding: 2 },
    columnStyles: {
      0: { textColor: [71, 85, 105] },
      1: { halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
    },
    didParseCell(data) {
      const rawRow = Array.isArray(data.row.raw) ? data.row.raw : [];
      const label = String(rawRow[0] ?? '');
      if (label === 'Total Bill') {
        data.cell.styles.fillColor = [11, 17, 32];
        data.cell.styles.textColor = [245, 183, 0];
        data.cell.styles.fontSize = 9.5;
        data.cell.styles.fontStyle = 'bold';
      } else if (label === 'Remaining Balance' || label === 'Excess / Credit') {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // Payment Status Badge
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('PAYMENT STATUS:', margin, afterTableY + 6);
  const statusText = invoice.paymentStatus;
  if (statusText === 'PAID') doc.setTextColor(22, 163, 74);
  else if (statusText === 'PARTIALLY PAID') doc.setTextColor(217, 119, 6);
  else doc.setTextColor(220, 38, 38);
  doc.text(statusText, margin + 32, afterTableY + 6);

  if (invoice.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    const noteLines = doc.splitTextToSize(`Notes: ${invoice.notes}`, 82);
    doc.text(noteLines, margin, afterTableY + 13);
  }

  // Payment History if present
  const summaryEndY = Math.max(
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? afterTableY + 35,
    afterTableY + 26
  );
  if (payments.length > 0 && summaryEndY < 245) {
    autoTable(doc, {
      startY: summaryEndY + 6,
      margin: { left: margin, right: margin },
      head: [['Receipt ID', 'Date', 'Type', 'Method', 'Reference', 'Amount']],
      body: payments.map((p) => [
        p.id,
        formatDateDDMMYYYY(p.paymentDate),
        p.entryType,
        p.method,
        p.referenceNumber || '—',
        `${p.entryType === 'Refund' ? '-' : ''}${pdfINR(p.amount)}`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: [248, 250, 252], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      columnStyles: { 5: { halign: 'right' } },
    });
  }

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, pageHeight - 20, pageWidth - margin, pageHeight - 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    invoice.businessSnapshot.invoiceFooter || 'Thank you for riding with Ertiga Taxi Rental.',
    pageWidth / 2,
    pageHeight - 13,
    { align: 'center' }
  );
  doc.text('Authorized Signature', pageWidth - margin, pageHeight - 24, { align: 'right' });

  return doc;
}

export function generatePaymentReceiptPdf(payment: Payment, invoice: Invoice): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;

  doc.setFillColor(7, 11, 20);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(245, 183, 0);
  doc.rect(0, 28, pageWidth, 1.2, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(invoice.businessSnapshot.businessName || 'ERTIGA TAXI RENTAL', margin, 12);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(245, 183, 0);
  doc.text(payment.entryType === 'Refund' ? 'REFUND RECEIPT' : 'PAYMENT RECEIPT', margin, 19);
  doc.setTextColor(203, 213, 225);
  doc.text(payment.id, pageWidth - margin, 12, { align: 'right' });
  doc.text(formatDateDDMMYYYY(payment.paymentDate), pageWidth - margin, 18, { align: 'right' });

  autoTable(doc, {
    startY: 38,
    margin: { left: margin, right: margin },
    body: [
      ['Customer', invoice.customerSnapshot.fullName],
      ['Mobile', invoice.customerSnapshot.mobile],
      ['Invoice Number', invoice.invoiceNumber],
      ['Entry Type', payment.entryType],
      ['Payment Method', payment.method],
      ['Reference No.', payment.referenceNumber || '—'],
      ['Amount', `${payment.entryType === 'Refund' ? '-' : ''}${pdfINR(payment.amount)}`],
      ['Remaining Balance', pdfINR(invoice.remainingBalance)],
      ['Invoice Status', invoice.paymentStatus],
    ],
    theme: 'grid',
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59] },
    columnStyles: {
      0: { cellWidth: 42, fontStyle: 'bold', fillColor: [248, 250, 252] },
    },
  });

  if (payment.notes) {
    const endY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 120;
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`Notes: ${payment.notes}`, margin, endY + 10);
  }

  return doc;
}

export function generateReportPdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  businessName = 'ERTIGA TAXI RENTAL',
  summaryPairs?: Array<[string, string]>
): jsPDF {
  const doc = new jsPDF({
    orientation: headers.length > 6 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;

  doc.setFillColor(7, 11, 20);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFillColor(245, 183, 0);
  doc.rect(0, 24, pageWidth, 1.2, 'F');

  doc.setTextColor(245, 183, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(businessName, margin, 10);
  doc.setTextColor(248, 250, 252);
  doc.setFontSize(14);
  doc.text(title, margin, 18);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(subtitle, pageWidth - margin, 12, { align: 'right' });
  doc.text(`Generated: ${formatDateDDMMYYYY(new Date().toISOString())}`, pageWidth - margin, 18, { align: 'right' });

  let startY = 32;
  if (summaryPairs && summaryPairs.length > 0) {
    autoTable(doc, {
      startY,
      margin: { left: margin, right: margin },
      body: [summaryPairs.map(([k, v]) => `${k}\n${v}`)],
      theme: 'grid',
      styles: {
        fontSize: 8.5,
        fontStyle: 'bold',
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        halign: 'center',
      },
    });
    startY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? startY + 12) + 6;
  }

  autoTable(doc, {
    startY,
    margin: { left: margin, right: margin },
    head: [headers],
    body: rows.map((r) => r.map((c) => String(c))),
    theme: 'striped',
    headStyles: { fillColor: [11, 17, 32], textColor: [245, 183, 0], fontSize: 8 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59] },
  });

  return doc;
}
