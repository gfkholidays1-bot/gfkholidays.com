import type { jsPDF as JsPdfDocument } from 'jspdf';
import { Booking, GlobalSettings, InvoiceTemplateConfig } from '../types';

export interface NormalizedInvoiceLineItem {
  desc: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface ResolvedInvoiceModel {
  invoiceNumber: string;
  documentTitle: string;
  statusStamp: string;
  isPaid: boolean;
  isInquiry: boolean;
  issueDate: string;
  dueDate: string;
  travelDate: string;
  bookingId: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  productTitle: string;
  items: NormalizedInvoiceLineItem[];
  subtotalMyr: number;
  discountMyr: number;
  tourismTaxMyr: number;
  sstMyr: number;
  grandTotalMyr: number;
  paidMyr: number;
  balanceDueMyr: number;
  showBankDetails: boolean;
  bankAccountName: string;
  bankPartner: string;
  bankAccountNumber: string;
  paymentLinkUrl: string;
  notes: string;
  company: Required<
    Pick<
      InvoiceTemplateConfig,
      | 'companyLegalName'
      | 'companyRegNo'
      | 'companyTaxId'
      | 'companyAddress'
      | 'companyPhone'
      | 'companyEmail'
      | 'companyWebsite'
      | 'accentHex'
      | 'signatoryName'
      | 'signatoryTitle'
      | 'footerLegalText'
    >
  > & {
    logoUrl: string;
    showLogo: boolean;
    showTaxBreakdown: boolean;
    showPaymentLink: boolean;
    showPaidStamp: boolean;
  };
}

export const DEFAULT_INVOICE_CONFIG: Required<InvoiceTemplateConfig> = {
  companyLegalName: 'GFK HOLIDAYS SDN BHD',
  companyRegNo: 'SSM: 202301018452 · MOTAC: KPK/LN 10492',
  companyTaxId: 'SST Reg: W10-2408-32000192',
  companyAddress:
    'Suite 18-04, Menara Sentral Vista, Jalan Sultan Abdul Samad, 50470 Kuala Lumpur, Malaysia',
  companyPhone: '+60 18-941 3812 / +91 78889 71303',
  companyEmail: 'booking@gfkholidays.com',
  companyWebsite: 'https://gfkholidays.com',
  accentHex: '#0F172A',
  proformaLabel: 'PROFORMA INVOICE',
  taxInvoiceLabel: 'TAX INVOICE',
  paidReceiptLabel: 'TAX INVOICE & RECEIPT',
  signatoryName: 'Accounts Desk',
  signatoryTitle: 'GFK Holidays Sdn Bhd',
  footerLegalText:
    'This is a computer-generated invoice issued by GFK Holidays Sdn Bhd.',
  showLogo: true,
  showTaxBreakdown: true,
  showBankDetails: true,
  showPaymentLink: true,
  showPaidStamp: true
};

export function getMergedInvoiceConfig(settings?: Partial<GlobalSettings>): Required<InvoiceTemplateConfig> {
  return {
    ...DEFAULT_INVOICE_CONFIG,
    ...(settings?.invoiceConfig || {})
  };
}

export function resolveInvoiceModel(
  booking: Partial<Booking> & { customerName?: string },
  product?: any,
  settings?: Partial<GlobalSettings>
): ResolvedInvoiceModel {
  const cfg = getMergedInvoiceConfig(settings);
  const bookingId = String(booking?.id || 'GFK-DRAFT');
  const productTitle =
    product?.title || product?.name || booking?.optionName || booking?.pkgId || 'Malaysia Travel Service';

  const isPaid =
    booking?.paymentStatus === 'PAID' ||
    booking?.paymentStatus === 'CREDIT_CHARGED' ||
    booking?.status === 'PAID';
  const isInquiry =
    booking?.status === 'PENDING' &&
    (booking?.paymentStatus === 'UNPAID' || !booking?.paymentStatus) &&
    !booking?.invoiceSentAt &&
    !booking?.invoicePdfSentAt &&
    !booking?.unlockedAt;

  const documentTitle =
    booking?.invoiceTitle?.trim() ||
    (isPaid
      ? cfg.paidReceiptLabel
      : isInquiry
      ? `${cfg.proformaLabel} (AVAILABILITY CHECK)`
      : cfg.proformaLabel);

  const statusStamp = isPaid
    ? 'PAID & SETTLED'
    : booking?.paymentStatus === 'PARTIAL_DEPOSIT'
    ? '30% DEPOSIT PAID'
    : booking?.status === 'CONFIRMED_AWAITING_PAYMENT' || booking?.paymentStatus === 'PENDING_STRIPE'
    ? 'AWAITING PAYMENT'
    : booking?.status === 'INVOICE_SENT'
    ? 'PAYMENT DUE'
    : isInquiry
    ? 'AVAILABILITY CHECK'
    : booking?.status === 'REJECTED' || booking?.status === 'CANCELLED'
    ? String(booking.status)
    : 'AWAITING PAYMENT';

  const issueDate =
    booking?.invoiceIssueDate ||
    (booking?.createdAt ? String(booking.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10));

  const dueDate = booking?.invoiceDueDate || booking?.date || issueDate;

  const breakdown = booking?.pricingBreakdown;
  const cust = booking?.customisations;

  let items: NormalizedInvoiceLineItem[] = [];
  if (Array.isArray(booking?.invoiceItems) && booking.invoiceItems.length > 0) {
    items = booking.invoiceItems.map((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const amt = Number(it.amount) || 0;
      const unitPrice = Number(it.unitPrice) || Number((amt / qty).toFixed(2));
      return {
        desc: String(it.desc || productTitle),
        qty,
        unitPrice,
        amount: amt
      };
    });
  } else if (breakdown && Number(breakdown.baseAmountMyr) > 0) {
    // Fold any card/gateway surcharge cleanly into base fare so internal FX/card % never clutters the invoice
    const includedGatewayMyr = Number(breakdown.stripeFeeMyr) || 0;
    const baseFare = Number(breakdown.baseAmountMyr) + includedGatewayMyr;
    items.push({
      desc: `${productTitle}${booking?.optionName ? ` — ${booking.optionName}` : ''}`,
      qty: 1,
      unitPrice: baseFare,
      amount: baseFare
    });
    if (Number(breakdown.hotelUpgradeMyr) > 0) {
      items.push({
        desc: `Hotel Upgrade (${cust?.hotelTierLabel || cust?.hotelName || 'Selected Tier'})`,
        qty: 1,
        unitPrice: Number(breakdown.hotelUpgradeMyr),
        amount: Number(breakdown.hotelUpgradeMyr)
      });
    }
    if (Number(breakdown.transportTotalMyr) > 0) {
      items.push({
        desc: `Private Transfer (${cust?.transportName || 'Dedicated Vehicle'})`,
        qty: 1,
        unitPrice: Number(breakdown.transportTotalMyr),
        amount: Number(breakdown.transportTotalMyr)
      });
    }
    if (Number(breakdown.addonsTotalMyr) > 0) {
      if (Array.isArray(cust?.activities) && cust.activities.length > 0) {
        cust.activities.forEach((act) => {
          items.push({
            desc: act.name,
            qty: Math.max(1, Number(act.pax) || 1),
            unitPrice: Number(act.unitPriceMyr) || Number(act.totalMyr) || 0,
            amount: Number(act.totalMyr) || 0
          });
        });
      } else {
        items.push({
          desc: 'Selected Add-On Experiences',
          qty: 1,
          unitPrice: Number(breakdown.addonsTotalMyr),
          amount: Number(breakdown.addonsTotalMyr)
        });
      }
    }
  } else {
    const totalNum = Number(booking?.total) || 0;
    items.push({
      desc: `${productTitle}${booking?.timeSlot ? ` (${booking.timeSlot})` : ''}`,
      qty: 1,
      unitPrice: totalNum,
      amount: totalNum
    });
  }

  const lineItemsSum = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const usingCustomInvoiceItems = Array.isArray(booking?.invoiceItems) && booking.invoiceItems.length > 0;

  const discountMyr =
    booking?.invoiceDiscountMyr !== undefined
      ? Number(booking.invoiceDiscountMyr) || 0
      : usingCustomInvoiceItems
      ? 0
      : Number(breakdown?.discountAmountMyr) || 0;

  const tourismTaxMyr = usingCustomInvoiceItems ? 0 : Number(breakdown?.tourismTaxMyr) || 0;
  const sstMyr =
    booking?.invoiceTaxMyr !== undefined
      ? Number(booking.invoiceTaxMyr) || 0
      : usingCustomInvoiceItems
      ? 0
      : Number(breakdown?.sstAndFeesMyr) || 0;

  const computedTotalFromLines = Math.max(
    0,
    lineItemsSum - discountMyr + tourismTaxMyr + sstMyr
  );
  const hasCustomInvoiceAdjustments =
    usingCustomInvoiceItems ||
    booking?.invoiceDiscountMyr !== undefined ||
    booking?.invoiceTaxMyr !== undefined;

  const grandTotalMyr = hasCustomInvoiceAdjustments
    ? computedTotalFromLines
    : Number(booking?.total) || computedTotalFromLines;

  let paidMyr = 0;
  if (isPaid) {
    paidMyr = grandTotalMyr;
  } else if (booking?.paymentStatus === 'PARTIAL_DEPOSIT' && Number(booking?.depositAmountMyr) > 0) {
    paidMyr = Number(booking.depositAmountMyr);
  }
  const balanceDueMyr = Math.max(0, grandTotalMyr - paidMyr);

  const rawLogo = settings?.invoiceLogoUrl || settings?.logoUrl || '/gfk-custom-logo.webp';
  const logoUrl =
    typeof window !== 'undefined' && rawLogo.startsWith('/')
      ? `${window.location.origin}${rawLogo}`
      : rawLogo;

  const defaultStripeLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/my-bookings?booking_id=${encodeURIComponent(bookingId)}&pay_stripe=1`
      : '';
  const rawPayLink = (booking?.paymentLinkUrl || '').trim();
  const paymentLinkUrl =
    !isPaid && !isInquiry
      ? rawPayLink
        ? rawPayLink.includes('/my-bookings') && !rawPayLink.includes('pay_stripe=')
          ? `${rawPayLink}${rawPayLink.includes('?') ? '&' : '?'}pay_stripe=1`
          : rawPayLink
        : defaultStripeLink
      : '';

  const defaultNote =
    settings?.invoiceMessage ||
    'Please quote your Invoice Number on any bank transfer or correspondence.';

  return {
    invoiceNumber: booking?.invoiceNumber?.trim() || `INV-${bookingId}`,
    documentTitle,
    statusStamp,
    isPaid,
    isInquiry,
    issueDate,
    dueDate,
    travelDate: String(booking?.date || 'TBD'),
    bookingId,
    clientName: String(booking?.client || booking?.customerName || 'Valued Guest'),
    clientEmail: String(booking?.email || ''),
    clientPhone: String(booking?.phone || ''),
    productTitle,
    items,
    subtotalMyr: lineItemsSum,
    discountMyr,
    tourismTaxMyr,
    sstMyr,
    grandTotalMyr,
    paidMyr,
    balanceDueMyr,
    showBankDetails:
      booking?.invoiceShowBankDetails !== undefined
        ? booking.invoiceShowBankDetails
        : cfg.showBankDetails && !isPaid,
    bankAccountName: settings?.bankAccountName || 'GFK HOLIDAYS SDN BHD',
    bankPartner: settings?.bankPartner || 'Maybank (Malayan Banking Berhad)',
    bankAccountNumber: settings?.bankAccountNumber || '5141 2345 6789',
    paymentLinkUrl,
    notes: booking?.invoiceMessage?.trim() || defaultNote,
    company: {
      companyLegalName: cfg.companyLegalName,
      companyRegNo: cfg.companyRegNo,
      companyTaxId: cfg.companyTaxId,
      companyAddress: cfg.companyAddress,
      companyPhone: cfg.companyPhone,
      companyEmail: cfg.companyEmail,
      companyWebsite: cfg.companyWebsite,
      accentHex: cfg.accentHex,
      signatoryName: cfg.signatoryName,
      signatoryTitle: cfg.signatoryTitle,
      footerLegalText: cfg.footerLegalText,
      logoUrl,
      showLogo: cfg.showLogo,
      showTaxBreakdown: cfg.showTaxBreakdown,
      showPaymentLink: cfg.showPaymentLink,
      showPaidStamp: cfg.showPaidStamp
    }
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = String(hex || '#0F172A').replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [isNaN(r) ? 15 : r, isNaN(g) ? 23 : g, isNaN(b) ? 42 : b];
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [isNaN(r) ? 15 : r, isNaN(g) ? 23 : g, isNaN(b) ? 42 : b];
}

async function loadImageAsPngDataUrl(url: string): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !url) return null;
  if (url.startsWith('data:image/png')) return url;

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 2200);

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        const w = img.naturalWidth || 160;
        const h = img.naturalHeight || 160;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = url;
  });
}

export function formatMyr(val: number): string {
  const num = Number(val) || 0;
  return `RM ${num.toLocaleString('en-MY', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  })}`;
}

const formatMoneyMyr = formatMyr;

export async function buildInvoicePdfDocument(
  booking: Partial<Booking> & { customerName?: string },
  product?: any,
  settings?: Partial<GlobalSettings>
): Promise<JsPdfDocument> {
  const { jsPDF } = await import('jspdf');
  const model = resolveInvoiceModel(booking, product, settings);
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const [accentR, accentG, accentB] = hexToRgb(model.company.accentHex);

  // Top accent rule
  pdf.setFillColor(accentR, accentG, accentB);
  pdf.rect(0, 0, pageWidth, 3.5, 'F');

  let y = 14;
  let logoOffset = 0;

  if (model.company.showLogo && model.company.logoUrl) {
    const logoPng = await loadImageAsPngDataUrl(model.company.logoUrl);
    if (logoPng) {
      try {
        pdf.addImage(logoPng, 'PNG', margin, y, 16, 16);
        logoOffset = 20;
      } catch {
        logoOffset = 0;
      }
    }
  }

  // Company Header Block (Left)
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(model.company.companyLegalName, margin + logoOffset, y + 5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(`${model.company.companyRegNo}  |  ${model.company.companyTaxId}`, margin + logoOffset, y + 10);

  const addrLines = pdf.splitTextToSize(model.company.companyAddress, 85);
  pdf.text(addrLines, margin + logoOffset, y + 14.2);
  const afterAddrY = y + 14.2 + addrLines.length * 3.5;
  pdf.text(`${model.company.companyPhone}  ·  ${model.company.companyEmail}`, margin + logoOffset, afterAddrY);

  // Document Title & Reference Block (Right)
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.setTextColor(accentR, accentG, accentB);
  pdf.text(model.documentTitle.toUpperCase(), pageWidth - margin, y + 5, { align: 'right' });

  // Status Stamp Pill (clean bordered vector label)
  const stampText = model.statusStamp.toUpperCase();
  pdf.setFontSize(7.5);
  const stampW = pdf.getTextWidth(stampText) + 7;
  const stampX = pageWidth - margin - stampW;
  const stampY = y + 8;
  if (model.isPaid) {
    pdf.setDrawColor(22, 163, 74);
    pdf.setFillColor(240, 253, 244);
    pdf.setTextColor(21, 128, 61);
  } else {
    pdf.setDrawColor(203, 213, 225);
    pdf.setFillColor(248, 250, 252);
    pdf.setTextColor(51, 65, 85);
  }
  pdf.roundedRect(stampX, stampY, stampW, 5.5, 1, 1, 'FD');
  pdf.text(stampText, pageWidth - margin - stampW / 2, stampY + 3.9, { align: 'center' });

  y = Math.max(afterAddrY + 7, y + 26);

  // Horizontal Hairline Divider
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.35);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 7;

  // Bill To & Invoice Metadata Columns
  const colMid = margin + contentWidth * 0.56;
  const metaStartY = y;

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text('BILLED TO', margin, y);

  y += 4.5;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text(model.clientName, margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  let billY = y + 4.5;
  if (model.clientEmail) {
    pdf.text(model.clientEmail, margin, billY);
    billY += 4;
  }
  if (model.clientPhone) {
    pdf.text(model.clientPhone, margin, billY);
    billY += 4;
  }

  // Right Metadata Grid
  const metaRows: Array<[string, string]> = [
    ['Invoice No:', model.invoiceNumber],
    ['Booking Ref:', `#${model.bookingId}`],
    ['Issue Date:', model.issueDate],
    ['Travel Date:', model.travelDate],
    ['Due Date:', model.dueDate]
  ];
  let mY = metaStartY;
  metaRows.forEach(([label, value]) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(label, colMid, mY);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(String(value), pageWidth - margin, mY, { align: 'right' });
    mY += 4.8;
  });

  y = Math.max(billY, mY) + 6;

  // Line Items Table Header
  const colDescX = margin + 3;
  const colQtyX = margin + contentWidth * 0.63;
  const colUnitX = margin + contentWidth * 0.80;
  const colAmtX = pageWidth - margin - 3;

  const drawTableHeader = (topY: number) => {
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.3);
    pdf.rect(margin, topY, contentWidth, 8, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text('DESCRIPTION', colDescX, topY + 5.2);
    pdf.text('QTY', colQtyX, topY + 5.2, { align: 'right' });
    pdf.text('UNIT PRICE', colUnitX, topY + 5.2, { align: 'right' });
    pdf.text('AMOUNT (MYR)', colAmtX, topY + 5.2, { align: 'right' });
    return topY + 8;
  };

  y = drawTableHeader(y);

  // Line Item Rows
  model.items.forEach((item) => {
    const descLines = pdf.splitTextToSize(item.desc, contentWidth * 0.52);
    const rowHeight = Math.max(9, descLines.length * 4.2 + 4.5);

    if (y + rowHeight > pageHeight - 60) {
      pdf.addPage();
      y = 18;
      y = drawTableHeader(y);
    }

    pdf.setDrawColor(241, 245, 249);
    pdf.setLineWidth(0.25);
    pdf.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    pdf.text(descLines, colDescX, y + 5.5);

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(71, 85, 105);
    pdf.text(String(item.qty), colQtyX, y + 5.5, { align: 'right' });
    pdf.text(formatMoneyMyr(item.unitPrice), colUnitX, y + 5.5, { align: 'right' });

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(formatMoneyMyr(item.amount), colAmtX, y + 5.5, { align: 'right' });

    y += rowHeight;
  });

  y += 5;

  // Check space for totals + bank details + notes
  if (y > pageHeight - 95) {
    pdf.addPage();
    y = 20;
  }

  // Totals Summary Block (Right-aligned)
  const summaryLabelX = margin + contentWidth * 0.56;
  const addTotalRow = (label: string, value: string, bold = false, accent = false) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(bold ? 10 : 8.5);
    pdf.setTextColor(accent ? accentR : bold ? 15 : 71, accent ? accentG : bold ? 23 : 85, accent ? accentB : bold ? 42 : 105);
    pdf.text(label, summaryLabelX, y);
    pdf.text(value, colAmtX, y, { align: 'right' });
    y += bold ? 6 : 4.8;
  };

  addTotalRow('Subtotal', formatMoneyMyr(model.subtotalMyr));
  if (model.discountMyr > 0) {
    addTotalRow('Discount', `- ${formatMoneyMyr(model.discountMyr)}`);
  }
  if (model.company.showTaxBreakdown) {
    if (model.tourismTaxMyr > 0) {
      addTotalRow('Malaysia Tourism Tax (TTx)', formatMoneyMyr(model.tourismTaxMyr));
    }
    if (model.sstMyr > 0) {
      addTotalRow('Taxes & Service Fees', formatMoneyMyr(model.sstMyr));
    }
  }

  pdf.setDrawColor(203, 213, 225);
  pdf.line(summaryLabelX, y - 1.5, pageWidth - margin, y - 1.5);
  y += 3;
  addTotalRow('Total Invoice Amount', formatMoneyMyr(model.grandTotalMyr), true, true);

  if (model.paidMyr > 0 && model.balanceDueMyr > 0) {
    addTotalRow('Amount Paid', `- ${formatMoneyMyr(model.paidMyr)}`);
    addTotalRow('Balance Due', formatMoneyMyr(model.balanceDueMyr), true, false);
  }

  y += 4;

  // Corporate Bank Transfer Remittance Box
  if (model.showBankDetails) {
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.roundedRect(margin, y, contentWidth, 24, 2, 2, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    pdf.text('BANK REMITTANCE DETAILS', margin + 4, y + 6);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`Beneficiary: ${model.bankAccountName}`, margin + 4, y + 12);
    pdf.text(`Bank: ${model.bankPartner}`, margin + 4, y + 17);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(`Account No: ${model.bankAccountNumber}`, pageWidth - margin - 4, y + 12, { align: 'right' });
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Reference: ${model.invoiceNumber}`, pageWidth - margin - 4, y + 17, { align: 'right' });

    y += 29;
  }

  // Direct Payment Link Notice (when awaiting online payment)
  if (model.company.showPaymentLink && model.paymentLinkUrl && !model.isPaid && !model.isInquiry) {
    const exactDueStr = formatMyr(model.balanceDueMyr > 0 ? model.balanceDueMyr : model.grandTotalMyr);
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(203, 213, 225);
    pdf.roundedRect(margin, y, contentWidth, 16, 2, 2, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`STRIPE PAYMENT LINK (Exact Invoice Amount Due: ${exactDueStr} — Tap Link to Pay):`, margin + 4, y + 6);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(37, 99, 235);
    pdf.textWithLink(model.paymentLinkUrl.slice(0, 95), margin + 4, y + 11.5, {
      url: model.paymentLinkUrl
    });
    y += 20;
  }

  // Notes & Terms
  if (model.notes) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    pdf.text('PAYMENT TERMS & IMPORTANT NOTES', margin, y);
    y += 4.2;

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    const noteLines = pdf.splitTextToSize(model.notes, contentWidth);
    pdf.text(noteLines, margin, y);
    y += noteLines.length * 4 + 6;
  }

  // Footer Signatory & Legal Bottom Line
  const footerY = Math.max(y + 4, pageHeight - 24);
  pdf.setDrawColor(226, 232, 240);
  pdf.line(margin, footerY, pageWidth - margin, footerY);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`Authorized Signatory: ${model.company.signatoryName}`, margin, footerY + 5.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(100, 116, 139);
  pdf.text(`${model.company.signatoryTitle}  ·  ${model.company.companyWebsite}`, margin, footerY + 9.5);

  const legalLines = pdf.splitTextToSize(model.company.footerLegalText, contentWidth);
  pdf.text(legalLines, margin, footerY + 14);

  return pdf;
}

export async function generateInvoicePdfBase64(
  booking: Partial<Booking> & { customerName?: string },
  product?: any,
  settings?: Partial<GlobalSettings>
): Promise<{ filename: string; base64: string; dataUri: string }> {
  const pdf = await buildInvoicePdfDocument(booking, product, settings);
  const dataUri = pdf.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
  const safeId = String(booking?.id || 'DRAFT').replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    filename: `GFK-Invoice-${safeId}.pdf`,
    base64,
    dataUri
  };
}

export async function downloadInvoicePdf(
  booking: Partial<Booking> & { customerName?: string },
  product?: any,
  settings?: Partial<GlobalSettings>
): Promise<void> {
  const pdf = await buildInvoicePdfDocument(booking, product, settings);
  const safeId = String(booking?.id || 'DRAFT').replace(/[^a-zA-Z0-9_-]/g, '');
  pdf.save(`GFK-Invoice-${safeId}.pdf`);
}
