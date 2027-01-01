import RNFS from 'react-native-fs';
import RNHTMLtoPDF from 'react-native-html-to-pdf';
import RNPrint from 'react-native-print';
import Share from 'react-native-share';
import * as XLSX from 'xlsx';
import { computeDocProfit, formatMoney } from '../engine/accountingEngine';
import type { OrgSettings, Product, TradeDocument } from '../types/accounting';

function buildInvoiceHtml(doc: TradeDocument, settings: OrgSettings): string {
  const isSales = doc.docType === 'invoice' || doc.docType === 'quotation';
  const totalProfit = doc.totalProfit ?? computeDocProfit(doc);
  const rows = doc.lineItems
    .map((li) => {
      const lineProfit =
        li.lineProfit ?? (li.quantity * li.unitPrice - li.quantity * (li.costPrice || 0) - (li.discount || 0));
      if (isSales) {
        return `
      <tr>
        <td>${li.description}</td>
        <td style="text-align:right">${li.quantity}</td>
        <td style="text-align:right">${formatMoney(li.unitPrice, settings.currency)}</td>
        <td style="text-align:right">${formatMoney(li.costPrice || 0, settings.currency)}</td>
        <td style="text-align:right">${formatMoney(li.discount || 0, settings.currency)}</td>
        <td style="text-align:right">${formatMoney(li.lineTotal, settings.currency)}</td>
        <td style="text-align:right;color:${lineProfit >= 0 ? '#15803d' : '#b91c1c'}">${formatMoney(lineProfit, settings.currency)}</td>
      </tr>`;
      }
      return `
      <tr>
        <td>${li.description}</td>
        <td style="text-align:right">${li.quantity}</td>
        <td style="text-align:right">${formatMoney(li.unitPrice, settings.currency)}</td>
        <td style="text-align:right">${formatMoney(li.discount || 0, settings.currency)}</td>
        <td style="text-align:right">${formatMoney(li.lineTotal, settings.currency)}</td>
      </tr>`;
    })
    .join('');

  const head = isSales
    ? '<tr><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">Sales Price</th><th style="text-align:right">Purchase Price</th><th style="text-align:right">Discount</th><th style="text-align:right">Total</th><th style="text-align:right">Profit</th></tr>'
    : '<tr><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">Purchase Price</th><th style="text-align:right">Discount</th><th style="text-align:right">Total</th></tr>';

  return `
    <html>
      <head>
        <style>
          body { font-family: -apple-system, Segoe UI, sans-serif; color: #0f172a; padding: 24px; }
          h1 { margin: 0; font-size: 20px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; font-size: 12px; }
          th { background: #0f766e; color: #fff; text-align: left; padding: 8px; }
          td { border-bottom: 1px solid #e2e8f0; padding: 8px; }
          .summary { margin-top: 20px; width: 280px; margin-left: auto; font-size: 13px; }
          .summary div { display: flex; justify-content: space-between; margin: 4px 0; }
        </style>
      </head>
      <body>
        <h1>${settings.businessName}</h1>
        <p>${doc.docType.toUpperCase()} · <strong>${doc.docNumber}</strong> · ${doc.issueDate}</p>
        <p>Bill To: <strong>${doc.contactName}</strong></p>
        <table>
          <thead>${head}</thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="summary">
          <div><span>Subtotal</span><span>${formatMoney(doc.subtotal, settings.currency)}</span></div>
          ${doc.discountTotal > 0 ? `<div><span>Discounts</span><span>-${formatMoney(doc.discountTotal, settings.currency)}</span></div>` : ''}
          <div><strong>Total</strong><strong>${formatMoney(doc.totalAmount, settings.currency)}</strong></div>
          ${isSales ? `<div><strong>Invoice Profit</strong><strong style="color:${totalProfit >= 0 ? '#15803d' : '#b91c1c'}">${formatMoney(totalProfit, settings.currency)}</strong></div>` : ''}
          <div><span>Paid</span><span>${formatMoney(doc.amountPaid, settings.currency)}</span></div>
        </div>
      </body>
    </html>`;
}

export async function generateInvoicePdfFile(doc: TradeDocument, settings: OrgSettings): Promise<string> {
  const file = await RNHTMLtoPDF.convert({
    html: buildInvoiceHtml(doc, settings),
    fileName: doc.docNumber.replace(/[^a-zA-Z0-9_-]/g, '_'),
    directory: 'Documents',
  });
  if (!file.filePath) throw new Error('PDF generation failed.');
  return file.filePath;
}

export async function printInvoiceNative(doc: TradeDocument, settings: OrgSettings) {
  const filePath = await generateInvoicePdfFile(doc, settings);
  await RNPrint.print({ filePath });
}

export async function shareInvoiceOnWhatsApp(doc: TradeDocument, settings: OrgSettings) {
  const filePath = await generateInvoicePdfFile(doc, settings);
  await Share.open({
    title: `${doc.docNumber}.pdf`,
    message: `${settings.businessName} — ${doc.docType.toUpperCase()} ${doc.docNumber} (${formatMoney(doc.totalAmount, settings.currency)})`,
    url: `file://${filePath}`,
    type: 'application/pdf',
    social: Share.Social.WHATSAPP,
  });
}

export async function exportInventoryExcelNative(products: Product[]): Promise<string> {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    products.map((p) => ({
      Name: p.name,
      PurchasePrice: p.costPrice,
      SalePrice: p.salePrice,
      OnHand: p.stockQty,
      ReorderLevel: p.reorderLevel,
    }))
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');
  const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const target = `${RNFS.DocumentDirectoryPath}/LedgerCore_Inventory.xlsx`;
  await RNFS.writeFile(target, b64, 'base64');
  return target;
}
