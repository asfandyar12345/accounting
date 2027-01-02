import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { docTypeLabel, formatCurrency } from './accountingEngine';
import type {
  Account,
  Contact,
  JournalEntry,
  OrgSettings,
  Product,
  TradeDocument,
} from '../types/accounting';

function resolvePartyForDoc(doc: TradeDocument, contacts?: Contact[]) {
  const isSupplierSide =
    doc.docType === 'bill' ||
    doc.docType === 'purchase_order' ||
    doc.docType === 'purchase_return';
  const contact = contacts?.find((c) => c.id === doc.contactId);
  return {
    label: isSupplierSide ? 'VENDOR' : 'BILL TO',
    name: contact?.name?.trim() || doc.contactName || (isSupplierSide ? 'New Company' : 'New Customer'),
    address: contact?.address?.trim() || '',
    phone: contact?.phone?.trim() || doc.contactPhone?.trim() || '',
    email: contact?.email?.trim() || '',
  };
}

function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_\-.]/g, '_');
}

export function generateTradeDocPdf(
  doc: TradeDocument,
  settings: OrgSettings,
  contacts?: Contact[]
): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const currency = settings.currency || 'PKR';
  const party = resolvePartyForDoc(doc, contacts);

  // Header band showing dynamic Customer ("Bill To") or Vendor contact info
  const partyMetaLines: string[] = [];
  if (party.address) partyMetaLines.push(party.address);
  const contactLine = [
    party.phone ? `WhatsApp: ${party.phone}` : '',
    party.email || '',
  ]
    .filter(Boolean)
    .join(' · ');
  if (contactLine) partyMetaLines.push(contactLine);

  const headerHeight = partyMetaLines.length > 1 ? 36 : 32;
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, 210, headerHeight, 'F');

  pdf.setTextColor(148, 163, 184);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text(party.label, 14, 10);

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text(party.name, 14, 17);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(226, 232, 240);
  partyMetaLines.forEach((line, i) => {
    pdf.text(line, 14, 23 + i * 5);
  });

  // Document meta right
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(docTypeLabel(doc.docType).toUpperCase(), 196, 15, { align: 'right' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(doc.docNumber, 196, 22, { align: 'right' });
  if (doc.isProvisional) {
    pdf.setFontSize(8);
    pdf.text('Provisional Offline Number', 196, 27, { align: 'right' });
  }

  // Document dates & status strip
  const metaY = headerHeight + 9;
  pdf.setTextColor(71, 85, 105);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const termsLabel =
    doc.paymentTerms === 'cash'
      ? 'Cash'
      : doc.paymentTerms === 'partial'
      ? 'Partially Paid'
      : doc.paymentTerms === 'unpaid'
      ? 'Unpaid'
      : '';
  const metaParts = [
    `Issue Date: ${doc.issueDate}`,
    `Status: ${doc.status.toUpperCase()}`,
    termsLabel ? `Terms: ${termsLabel}` : '',
  ].filter(Boolean);
  pdf.text(metaParts.join('  ·  '), 14, metaY);

  const isSalesSide = doc.docType === 'invoice' || doc.docType === 'quotation' || doc.docType === 'sales_return';
  const hideDiscCol = doc.docType === 'bill' || doc.docType === 'purchase_order';

  // Line items table (no Purchase Price and no Profit on exported PDFs)
  autoTable(pdf, {
    startY: metaY + 6,
    head: [
      hideDiscCol
        ? ['Product', 'Qty', isSalesSide ? 'Sales Price' : 'Purchase Price', 'Line Total']
        : isSalesSide
        ? ['Product', 'Qty', 'Sales Price', 'Disc %', 'Line Total']
        : ['Product', 'Qty', 'Purchase Price', 'Disc %', 'Line Total'],
    ],
    body: doc.lineItems.map((li) => {
      const lineGross = li.quantity * li.unitPrice;
      const discPct =
        typeof li.discountPercent === 'number'
          ? li.discountPercent
          : lineGross > 0
          ? Math.round(((li.discount || 0) / lineGross) * 10000) / 100
          : 0;
      if (hideDiscCol) {
        return [
          li.description,
          String(li.quantity),
          formatCurrency(li.unitPrice, currency),
          formatCurrency(li.lineTotal, currency),
        ];
      }
      return [
        li.description,
        String(li.quantity),
        formatCurrency(li.unitPrice, currency),
        `${discPct}%`,
        formatCurrency(li.lineTotal, currency),
      ];
    }),
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: hideDiscCol
      ? {
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right', fontStyle: 'bold' },
        }
      : {
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right', fontStyle: 'bold' },
        },
  });

  const finalY = ((pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 8;

  // Summary box
  const summaryX = 128;
  pdf.setFontSize(9.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(isSalesSide ? 'Gross Sales' : 'Subtotal', summaryX, finalY);
  pdf.text(formatCurrency(doc.subtotal + doc.discountTotal, currency), 196, finalY, { align: 'right' });

  let cursorY = finalY + 6;
  if (doc.discountTotal > 0) {
    pdf.text('Discounts', summaryX, cursorY);
    pdf.text(`-${formatCurrency(doc.discountTotal, currency)}`, 196, cursorY, { align: 'right' });
    cursorY += 6;
  }

  const totalY = cursorY + 4;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(summaryX, totalY - 4, 196, totalY - 4);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Total Amount', summaryX, totalY + 1);
  pdf.text(formatCurrency(doc.totalAmount, currency), 196, totalY + 1, { align: 'right' });

  const nextY = totalY + 8;

  if (doc.docType !== 'quotation' && doc.docType !== 'purchase_order') {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text('Amount Paid', summaryX, nextY);
    pdf.text(formatCurrency(doc.amountPaid, currency), 196, nextY, { align: 'right' });

    const balanceDue = Math.max(0, doc.totalAmount - doc.amountPaid);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(balanceDue > 0 ? 185 : 22, balanceDue > 0 ? 28 : 163, balanceDue > 0 ? 28 : 74);
    pdf.text('Balance Due', summaryX, nextY + 7);
    pdf.text(formatCurrency(balanceDue, currency), 196, nextY + 7, { align: 'right' });
  }

  if (doc.notes) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.setTextColor(15, 23, 42);
    pdf.text('Notes', 14, finalY);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(71, 85, 105);
    const wrapped = pdf.splitTextToSize(doc.notes, 102);
    pdf.text(wrapped, 14, finalY + 5);
  }

  pdf.setFontSize(8);
  pdf.setTextColor(148, 163, 184);
  pdf.text('Generated by LedgerCore Accounting Suite', 105, 287, { align: 'center' });
  return pdf;
}

export function downloadTradeDocPdf(
  doc: TradeDocument,
  settings: OrgSettings,
  contacts?: Contact[]
) {
  const pdf = generateTradeDocPdf(doc, settings, contacts);
  pdf.save(`${sanitizeFileName(doc.docNumber)}.pdf`);
}

export function generateReportPdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  settings: OrgSettings,
  summaryLines?: Array<[string, string]>
): jsPDF {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, 210, 28, 'F');
  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(15);
  pdf.text(title, 14, 13);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`${settings.businessName} · ${subtitle}`, 14, 21);

  autoTable(pdf, {
    startY: 36,
    head: [headers],
    body: rows.map((r) => r.map(String)),
    styles: { fontSize: 8.5, cellPadding: 2.8, textColor: [15, 23, 42] },
    headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  if (summaryLines && summaryLines.length > 0) {
    let y = ((pdf as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 10;
    pdf.setFontSize(10);
    for (const [label, value] of summaryLines) {
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(15, 23, 42);
      pdf.text(label, 120, y);
      pdf.text(value, 196, y, { align: 'right' });
      y += 6.5;
    }
  }

  return pdf;
}

export function downloadReportPdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  settings: OrgSettings,
  summaryLines?: Array<[string, string]>
) {
  const pdf = generateReportPdf(title, subtitle, headers, rows, settings, summaryLines);
  pdf.save(`${sanitizeFileName(title)}.pdf`);
}

export function exportSheetToExcel(
  fileName: string,
  sheets: Array<{ name: string; rows: Array<Record<string, string | number>> }>
) {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const ws = XLSX.utils.json_to_sheet(sheet.rows);
    XLSX.utils.book_append_sheet(workbook, ws, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(workbook, `${sanitizeFileName(fileName)}.xlsx`);
}

export function exportInventoryToExcel(products: Product[]) {
  exportSheetToExcel('Inventory_Report', [
    {
      name: 'Products',
      rows: products.map((p) => ({
        Product: p.name,
        Category: p.categoryName || '',
        PurchasePrice: p.costPrice,
        SalePrice: p.salePrice,
        DiscountPercent: p.discountPercent ?? 0,
        StockQty: p.stockQty,
        ReorderLevel: p.reorderLevel,
        StockValue: Math.round(p.stockQty * p.costPrice * 100) / 100,
        Status: p.trackInventory && p.stockQty <= p.reorderLevel ? 'Low Stock' : 'In Stock',
      })),
    },
  ]);
}

export function exportLedgerToExcel(accounts: Account[], entries: JournalEntry[]) {
  exportSheetToExcel('General_Journal_&_COA', [
    {
      name: 'Chart of Accounts',
      rows: accounts.map((a) => ({
        Code: a.code,
        Name: a.name,
        Type: a.type,
        SubType: a.subType,
        OpeningBalance: a.openingBalance,
      })),
    },
    {
      name: 'Journal Entries',
      rows: entries.flatMap((je) =>
        je.lines.map((l) => ({
          EntryNumber: je.entryNumber,
          Date: je.entryDate,
          Status: je.status,
          Description: je.description,
          AccountCode: l.accountCode,
          AccountName: l.accountName,
          Debit: l.debit,
          Credit: l.credit,
          Memo: l.memo || '',
        }))
      ),
    },
  ]);
}

export async function sharePdfViaWhatsApp(
  pdf: jsPDF,
  fileName: string,
  message: string,
  phone?: string
): Promise<'native_share' | 'downloaded_link'> {
  const safeName = `${sanitizeFileName(fileName)}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], safeName, { type: 'application/pdf' });

  // Prefer native Web Share API with PDF file attachment (Android, iOS, supported desktop browsers)
  if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({
        title: fileName,
        text: message,
        files: [file],
      });
      return 'native_share';
    } catch {
      // User canceled or browser blocked; fall through to download + link option
    }
  }

  // Fallback for sandboxed iframes/desktop: save PDF and return WhatsApp URL launcher link
  pdf.save(safeName);
  const digits = (phone || '').replace(/\D/g, '');
  const href = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  // Trigger a clean link element without window.open
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return 'downloaded_link';
}

export function buildWhatsAppDocMessage(doc: TradeDocument, settings: OrgSettings): string {
  const balance = Math.max(0, doc.totalAmount - doc.amountPaid);
  return [
    `Hello ${doc.contactName},`,
    `Please find attached ${docTypeLabel(doc.docType)} ${doc.docNumber} from ${settings.businessName}.`,
    `Total: ${formatCurrency(doc.totalAmount, settings.currency)}`,
    doc.docType !== 'quotation' ? `Balance Due: ${formatCurrency(balance, settings.currency)}` : '',
    `Issue Date: ${doc.issueDate}`,
  ].join('\n');
}
