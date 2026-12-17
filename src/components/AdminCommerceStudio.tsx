import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Printer,
  Receipt,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import {
  generateSafeId,
  type InvoiceLineItem,
  type InvoicePaymentMethod,
  type InvoiceStatus,
  type ProductItem,
  type StoreCurrency,
  type StoreInvoiceItem,
  type StoreOrderItem,
  type StoreProfileItem,
} from '../lib/firebase';

export interface InvoicePrefillOrder {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  currency: StoreCurrency;
  itemsSummary: string;
  totalAmount: number;
  notes?: string;
}

interface AdminCommerceStudioProps {
  storeProfile: StoreProfileItem;
  products: ProductItem[];
  orders: StoreOrderItem[];
  invoices: StoreInvoiceItem[];
  onSaveInvoice: (
    invoice: Omit<StoreInvoiceItem, 'createdAtMs' | 'updatedAtMs'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteInvoice: (invoiceId: string) => Promise<void>;
  initialSubTab?: 'excel' | 'catalog' | 'invoices';
  prefillOrder?: InvoicePrefillOrder | null;
  onClearPrefillOrder?: () => void;
}

type StudioSubTab = 'excel' | 'catalog' | 'invoices';
type ExcelPreset = 'products' | 'orders' | 'invoices' | 'all' | 'custom';

const CURRENCY_LABELS: Record<StoreCurrency, string> = {
  EGP: 'ج.م',
  SAR: 'ر.س',
  USD: '$',
};

const PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = {
  cash: 'نقداً عند الاستلام',
  transfer: 'تحويل بنكي / محفظة إلكترونية',
  card: 'بطاقة بنكية',
};

const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  paid: 'مدفوعة',
  unpaid: 'آجل / قيد التحصيل',
  draft: 'مسودة',
};

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeCsvCell(raw: string): string {
  const safe = String(raw || '').replace(/"/g, '""');
  return `"${safe}"`;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim();
  return (cleaned || 'Sheet1').slice(0, 31);
}

function buildRtlWorksheet(aoa: (string | number)[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!views'] = [{ rightToLeft: true }];
  const colCount = aoa.reduce((max, row) => Math.max(max, row.length), 0);
  const cols: XLSX.ColInfo[] = [];
  for (let c = 0; c < colCount; c++) {
    let maxLen = 10;
    for (const row of aoa) {
      const val = row[c];
      if (val !== undefined && val !== null) {
        maxLen = Math.max(maxLen, String(val).length + 4);
      }
    }
    cols.push({ wch: Math.min(46, maxLen) });
  }
  ws['!cols'] = cols;
  return ws;
}

function printHtmlDocument(html: string, onError: (msg: string) => void): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    onError('تعذر فتح نافذة الطباعة من المتصفح.');
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  window.setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 2200);
    }
  }, 320);
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function generateInvoiceNumber(existingCount: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const seq = String(existingCount + 101).padStart(3, '0');
  return `INV-${y}${m}${d}-${seq}`;
}

export function AdminCommerceStudio({
  storeProfile,
  products,
  orders,
  invoices,
  onSaveInvoice,
  onDeleteInvoice,
  initialSubTab = 'excel',
  prefillOrder = null,
  onClearPrefillOrder,
}: AdminCommerceStudioProps) {
  const [subTab, setSubTab] = useState<StudioSubTab>(initialSubTab);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // ================= 1. EXCEL BUILDER STATE =================
  const [excelPreset, setExcelPreset] = useState<ExcelPreset>('products');
  const [excelMaskStock, setExcelMaskStock] = useState<boolean>(true);
  const [excelCategoryFilter, setExcelCategoryFilter] = useState<string>('الكل');
  const [customSheetTitle, setCustomSheetTitle] = useState<string>('جدول بيانات المتجر');
  const [customHeaders, setCustomHeaders] = useState<string[]>([
    'اسم الصنف',
    'التصنيف',
    'السعر',
    'التوفر',
    'ملاحظات',
  ]);
  const [customRows, setCustomRows] = useState<string[][]>(() => [
    ['ساعة ذكية كلاسيك', 'ساعات', '1450', 'الكمية محدودة', 'ضمان سنة'],
    ['سماعة بلوتوث لاسلكية', 'إلكترونيات', '890', 'الكمية محدودة', 'شحن سريع'],
  ]);
  const [newCustomColName, setNewCustomColName] = useState('');

  // ================= 2. CATALOG BUILDER STATE =================
  const [catalogTitle, setCatalogTitle] = useState<string>(
    `كتالوج منتجات ${storeProfile.storeName}`,
  );
  const [catalogSubtitle, setCatalogSubtitle] = useState<string>(
    'أحدث التشكيلات المختارة بعناية · الكمية محدودة — اطلب الآن عبر واتساب أو فيسبوك',
  );
  const [catalogCategory, setCatalogCategory] = useState<string>('الكل');
  const [catalogLayout, setCatalogLayout] = useState<'grid' | 'priceList'>('grid');
  const [catalogMaskStock, setCatalogMaskStock] = useState<boolean>(true);
  const [catalogShowSku, setCatalogShowSku] = useState<boolean>(true);
  const [catalogShowContact, setCatalogShowContact] = useState<boolean>(true);
  const [excludedCatalogIds, setExcludedCatalogIds] = useState<Set<string>>(() => new Set());

  // ================= 3. INVOICE STUDIO STATE =================
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState<string>(() =>
    generateInvoiceNumber(invoices.length),
  );
  const [issuedDateStr, setIssuedDateStr] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [invoiceStatus, setInvoiceStatus] = useState<InvoiceStatus>('paid');
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('cash');
  const [invoiceCurrency, setInvoiceCurrency] = useState<StoreCurrency>(storeProfile.currency);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [invoiceDiscount, setInvoiceDiscount] = useState<string>('0');
  const [invoiceShipping, setInvoiceShipping] = useState<string>('0');
  const [invoiceTaxPercent, setInvoiceTaxPercent] = useState<string>('0');
  const [invoiceNotes, setInvoiceNotes] = useState<string>(
    'شكراً لتعاملكم مع متجر عيسى علي · الاستبدال والاسترجاع متاح خلال 14 يوماً وفق سياسة المتجر.',
  );
  const [invoiceItems, setInvoiceItems] = useState<InvoiceLineItem[]>(() => [
    products[0]
      ? {
          id: generateSafeId('line'),
          productId: products[0].id,
          name: products[0].name,
          sku: products[0].sku,
          quantity: 1,
          unitPrice: products[0].price,
        }
      : {
          id: generateSafeId('line'),
          name: 'منتج مخصص',
          sku: '',
          quantity: 1,
          unitPrice: 0,
        },
  ]);
  const [selectedCatalogProductId, setSelectedCatalogProductId] = useState<string>(
    products[0]?.id || '',
  );
  const [savingInvoice, setSavingInvoice] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [copiedWhatsappSummary, setCopiedWhatsappSummary] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // Apply prefilled order when launched from Channels & Orders -> "إصدار فاتورة"
  useEffect(() => {
    if (!prefillOrder) return;
    setSubTab('invoices');
    setEditingInvoiceId(null);
    setInvoiceNumber(generateInvoiceNumber(invoices.length));
    setIssuedDateStr(new Date().toISOString().slice(0, 10));
    setCustomerName(prefillOrder.customerName);
    setCustomerPhone(prefillOrder.customerPhone);
    setCustomerAddress(prefillOrder.customerAddress);
    setInvoiceCurrency(prefillOrder.currency);
    setInvoiceStatus('unpaid');
    setInvoiceDiscount('0');
    setInvoiceShipping('0');
    setInvoiceTaxPercent('0');

    // Parse itemsSummary segments like "ساعة ذكية x 2" if possible, else match catalog or fallback line
    const segments = prefillOrder.itemsSummary
      .split(/[،,+]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedLines: InvoiceLineItem[] = [];
    for (const seg of segments) {
      const m = seg.match(/^(.+?)\s*[×xX*]\s*(\d+)$/);
      const rawName = (m ? m[1] : seg).trim();
      const qty = m ? Math.max(1, Number(m[2]) || 1) : 1;
      const foundProduct = products.find(
        (p) =>
          p.name.toLowerCase() === rawName.toLowerCase() ||
          rawName.toLowerCase().includes(p.name.toLowerCase()),
      );
      parsedLines.push({
        id: generateSafeId('line'),
        productId: foundProduct?.id,
        name: foundProduct?.name || rawName,
        sku: foundProduct?.sku || '',
        quantity: qty,
        unitPrice: foundProduct
          ? foundProduct.price
          : segments.length === 1
            ? Math.round((prefillOrder.totalAmount / qty) * 100) / 100
            : 0,
      });
    }
    if (parsedLines.length === 0) {
      parsedLines.push({
        id: generateSafeId('line'),
        name: prefillOrder.itemsSummary || 'طلب من المتجر',
        sku: '',
        quantity: 1,
        unitPrice: prefillOrder.totalAmount,
      });
    }
    setInvoiceItems(parsedLines);
    setInvoiceNotes(
      `فاتورة صادرة عن الطلب (${prefillOrder.orderId}) · شكراً لتعاملكم مع ${storeProfile.storeName}.`,
    );
    setNotice({
      type: 'ok',
      text: `تم تجهيز بيانات الفاتورة من طلب العميل "${prefillOrder.customerName}". راجعها واضغط حفظ أو طباعة PDF.`,
    });
    onClearPrefillOrder?.();
  }, [prefillOrder, invoices.length, products, storeProfile.storeName, onClearPrefillOrder]);

  const categories = useMemo(
    () => ['الكل', ...Array.from(new Set(products.map((p) => p.category).filter(Boolean)))],
    [products],
  );

  // ================= EXCEL BUILDERS =================
  const filteredExcelProducts = useMemo(() => {
    if (excelCategoryFilter === 'الكل') return products;
    return products.filter((p) => p.category === excelCategoryFilter);
  }, [products, excelCategoryFilter]);

  const buildProductsAoa = (): (string | number)[][] => {
    const header = [
      'المنتج',
      'التصنيف',
      'السعر',
      'العملة',
      excelMaskStock ? 'حالة التوفر' : 'الكمية بالمخزون',
      'SKU',
      'الوصف',
    ];
    const rows = filteredExcelProducts.map((p) => [
      p.name,
      p.category,
      Number(p.price) || 0,
      p.currency,
      excelMaskStock
        ? p.stock > 0
          ? 'متوفر (الكمية محدودة)'
          : 'غير متوفر حالياً'
        : Number(p.stock) || 0,
      p.sku || '-',
      p.description,
    ]);
    return [header, ...rows];
  };

  const buildOrdersAoa = (): (string | number)[][] => {
    const header = ['رقم الطلب', 'العميل', 'الهاتف', 'العنوان', 'القناة', 'الحالة', 'المنتجات', 'الإجمالي', 'العملة', 'التاريخ'];
    const rows = orders.map((o) => [
      o.id,
      o.customerName,
      o.customerPhone,
      o.customerAddress,
      o.channel,
      o.status,
      o.itemsSummary,
      Number(o.totalAmount) || 0,
      o.currency,
      new Date(o.createdAtMs).toLocaleDateString('ar-EG'),
    ]);
    return [header, ...rows];
  };

  const buildInvoicesAoa = (): (string | number)[][] => {
    const header = [
      'رقم الفاتورة',
      'التاريخ',
      'العميل',
      'الهاتف',
      'الحالة',
      'طريقة الدفع',
      'المجموع الفرعي',
      'الخصم',
      'الشحن',
      'الضريبة %',
      'الإجمالي النهائي',
      'العملة',
      'الأصناف',
    ];
    const rows = invoices.map((inv) => [
      inv.invoiceNumber,
      new Date(inv.issuedAtMs).toLocaleDateString('ar-EG'),
      inv.customerName,
      inv.customerPhone || '-',
      INVOICE_STATUS_LABELS[inv.status],
      PAYMENT_METHOD_LABELS[inv.paymentMethod],
      inv.subtotal,
      inv.discount,
      inv.shipping,
      inv.taxPercent,
      inv.totalAmount,
      inv.currency,
      inv.items.map((it) => `${it.name} (×${it.quantity})`).join(' + '),
    ]);
    return [header, ...rows];
  };

  const activeExcelPreviewAoa = useMemo<(string | number)[][]>(() => {
    if (excelPreset === 'products') return buildProductsAoa();
    if (excelPreset === 'orders') return buildOrdersAoa();
    if (excelPreset === 'invoices') return buildInvoicesAoa();
    if (excelPreset === 'custom') return [customHeaders, ...customRows];
    return buildProductsAoa();
  }, [
    excelPreset,
    filteredExcelProducts,
    excelMaskStock,
    orders,
    invoices,
    customHeaders,
    customRows,
  ]);

  const handleDownloadXlsx = (mode: ExcelPreset = excelPreset) => {
    try {
      const wb = XLSX.utils.book_new();
      if (mode === 'all') {
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(buildProductsAoa()), 'المنتجات');
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(buildOrdersAoa()), 'الطلبات');
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(buildInvoicesAoa()), 'الفواتير');
        const totalOrdersSum = orders.reduce((s, o) => s + (Number(o.totalAmount) || 0), 0);
        const totalInvoicesSum = invoices.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0);
        const summaryAoa: (string | number)[][] = [
          ['البند', 'القيمة'],
          ['اسم المتجر', storeProfile.storeName],
          ['إجمالي عدد المنتجات', products.length],
          ['إجمالي عدد الطلبات', orders.length],
          ['مجموع قيم الطلبات', totalOrdersSum],
          ['إجمالي عدد الفواتير الصادرة', invoices.length],
          ['مجموع قيم الفواتير', totalInvoicesSum],
          ['تاريخ التصدير', new Date().toLocaleString('ar-EG')],
        ];
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(summaryAoa), 'ملخص_المتجر');
      } else if (mode === 'products') {
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(buildProductsAoa()), 'المنتجات');
      } else if (mode === 'orders') {
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(buildOrdersAoa()), 'الطلبات');
      } else if (mode === 'invoices') {
        XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(buildInvoicesAoa()), 'الفواتير');
      } else {
        XLSX.utils.book_append_sheet(
          wb,
          buildRtlWorksheet([customHeaders, ...customRows]),
          sanitizeSheetName(customSheetTitle),
        );
      }
      const dateStamp = new Date().toISOString().slice(0, 10);
      const fileName = `eissa-aly-${mode}-${dateStamp}.xlsx`;
      XLSX.writeFile(wb, fileName);
      setNotice({ type: 'ok', text: `تم إنشاء وتنزيل ملف الإكسل الحقيقي "${fileName}" بنجاح.` });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تصدير ملف الإكسل.',
      });
    }
  };

  const handleDownloadCsv = () => {
    const aoa = activeExcelPreviewAoa;
    const csvLines = aoa.map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','));
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const fileName = `eissa-aly-${excelPreset}-${new Date().toISOString().slice(0, 10)}.csv`;
    triggerFileDownload(blob, fileName);
    setNotice({ type: 'ok', text: `تم تنزيل ملف CSV متوافق مع Excel (${fileName}).` });
  };

  const handleFillCustomFromProducts = () => {
    setCustomSheetTitle(`قائمة أسعار ${storeProfile.storeName}`);
    setCustomHeaders(['اسم المنتج', 'التصنيف', 'السعر', 'العملة', 'الحالة', 'SKU']);
    setCustomRows(
      products.map((p) => [
        p.name,
        p.category,
        String(p.price),
        p.currency,
        p.stock > 0 ? 'الكمية محدودة' : 'غير متوفر حالياً',
        p.sku || '-',
      ]),
    );
    setNotice({ type: 'ok', text: 'تم تعبئة الجدول المخصص بمنتجات المتجر الحالية للتعديل السريع.' });
  };

  // ================= CATALOG BUILDERS =================
  const catalogPreviewProducts = useMemo(() => {
    return products.filter((p) => {
      if (catalogCategory !== 'الكل' && p.category !== catalogCategory) return false;
      if (excludedCatalogIds.has(p.id)) return false;
      return true;
    });
  }, [products, catalogCategory, excludedCatalogIds]);

  const toggleCatalogProductIncluded = (id: string) => {
    setExcludedCatalogIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const buildPrintableCatalogHtml = (): string => {
    const waClean = storeProfile.whatsappNumber.replace(/[^\d]/g, '');
    const cardsHtml =
      catalogLayout === 'grid'
        ? `<div class="grid">${catalogPreviewProducts
            .map((p) => {
              const img = p.localImageDataUrl || p.staticImageUrl;
              const stockLabel = catalogMaskStock
                ? p.stock > 0
                  ? 'متوفر (الكمية محدودة)'
                  : 'غير متوفر حالياً'
                : `المتاح: ${p.stock} قطعة`;
              return `<article class="card">
                ${
                  img
                    ? `<div class="img-wrap"><img src="${escapeHtml(img)}" alt="${escapeHtml(p.name)}" /></div>`
                    : `<div class="img-placeholder">${escapeHtml(p.category)}</div>`
                }
                <div class="card-body">
                  <div class="meta">${escapeHtml(p.category)}${catalogShowSku && p.sku ? ` · ${escapeHtml(p.sku)}` : ''}</div>
                  <h3>${escapeHtml(p.name)}</h3>
                  <p>${escapeHtml(p.description)}</p>
                  <div class="card-foot">
                    <span class="price">${p.price.toLocaleString('ar-EG')} ${escapeHtml(CURRENCY_LABELS[p.currency] || p.currency)}</span>
                    <span class="avail">${escapeHtml(stockLabel)}</span>
                  </div>
                </div>
              </article>`;
            })
            .join('')}</div>`
        : `<table>
            <thead>
              <tr>
                <th>#</th>
                <th>المنتج</th>
                <th>التصنيف</th>
                ${catalogShowSku ? '<th>الكود</th>' : ''}
                <th>التوفر</th>
                <th>السعر</th>
              </tr>
            </thead>
            <tbody>
              ${catalogPreviewProducts
                .map((p, idx) => {
                  const stockLabel = catalogMaskStock
                    ? p.stock > 0
                      ? 'الكمية محدودة'
                      : 'غير متوفر حالياً'
                    : `${p.stock} قطعة`;
                  return `<tr>
                    <td>${idx + 1}</td>
                    <td><strong>${escapeHtml(p.name)}</strong><div class="subdesc">${escapeHtml(p.description)}</div></td>
                    <td>${escapeHtml(p.category)}</td>
                    ${catalogShowSku ? `<td dir="ltr">${escapeHtml(p.sku || '-')}</td>` : ''}
                    <td>${escapeHtml(stockLabel)}</td>
                    <td><strong>${p.price.toLocaleString('ar-EG')} ${escapeHtml(CURRENCY_LABELS[p.currency] || p.currency)}</strong></td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`;

    const contactFooter = catalogShowContact
      ? `<footer class="footer">
          <div>${escapeHtml(storeProfile.storeName)} — ${escapeHtml(storeProfile.storeTagline)}</div>
          <div>
            ${waClean ? `واتساب: <span dir="ltr">+${escapeHtml(waClean)}</span>` : ''}
            ${storeProfile.facebookPageUrl ? ` · فيسبوك: ${escapeHtml(storeProfile.facebookPageUrl)}` : ''}
          </div>
        </footer>`
      : '';

    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(catalogTitle)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Tahoma, Arial, sans-serif; background:#faf9f6; color:#0f172a; margin:0; padding:28px; line-height:1.6; }
    .header { border-bottom: 2px solid #0f766e; padding-bottom: 16px; margin-bottom: 22px; display:flex; justify-content:space-between; align-items:flex-end; gap:16px; flex-wrap:wrap; }
    .header h1 { margin:0 0 6px; font-size:24px; color:#0f766e; }
    .header p { margin:0; font-size:13px; color:#475569; }
    .date { font-size:12px; color:#64748b; }
    .grid { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:16px; }
    .card { background:#fff; border:1px solid #e2e8f0; border-radius:12px; overflow:hidden; display:flex; flex-direction:column; break-inside:avoid; }
    .img-wrap { height:160px; background:#f3f1ec; overflow:hidden; }
    .img-wrap img { width:100%; height:100%; object-fit:cover; display:block; }
    .img-placeholder { height:160px; background:#f3f1ec; display:flex; align-items:center; justify-content:center; color:#64748b; font-size:13px; }
    .card-body { padding:14px; display:flex; flex-direction:column; flex:1; }
    .meta { font-size:11px; color:#64748b; margin-bottom:4px; }
    .card-body h3 { margin:0 0 6px; font-size:15px; color:#0f172a; }
    .card-body p { margin:0 0 12px; font-size:12px; color:#475569; flex:1; }
    .card-foot { border-top:1px solid #f1f5f9; padding-top:10px; display:flex; justify-content:space-between; align-items:center; gap:8px; }
    .price { font-weight:700; font-size:15px; color:#0f766e; }
    .avail { font-size:11px; color:#475569; }
    table { width:100%; border-collapse:collapse; background:#fff; font-size:13px; }
    th, td { border:1px solid #e2e8f0; padding:9px 11px; text-align:right; vertical-align:top; }
    th { background:#f1f5f9; color:#0f172a; font-weight:700; }
    .subdesc { font-size:11px; color:#64748b; margin-top:2px; }
    .footer { margin-top:26px; padding-top:14px; border-top:1px solid #e2e8f0; font-size:12px; color:#475569; display:flex; justify-content:space-between; flex-wrap:wrap; gap:10px; }
    @media print { body { background:#fff; padding:14px; } .grid { grid-template-columns:repeat(3, minmax(0, 1fr)); } }
  </style>
</head>
<body>
  <header class="header">
    <div>
      <h1>${escapeHtml(catalogTitle)}</h1>
      <p>${escapeHtml(catalogSubtitle)}</p>
    </div>
    <div class="date">تاريخ الإصدار: ${new Date().toLocaleDateString('ar-EG')} · عدد الأصناف: ${catalogPreviewProducts.length}</div>
  </header>
  ${cardsHtml}
  ${contactFooter}
</body>
</html>`;
  };

  // ================= INVOICE CALCULATIONS & BUILDERS =================
  const invoiceCalculations = useMemo(() => {
    const subtotal = invoiceItems.reduce(
      (sum, item) => sum + Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.unitPrice) || 0),
      0,
    );
    const discount = Math.max(0, Number(invoiceDiscount) || 0);
    const shipping = Math.max(0, Number(invoiceShipping) || 0);
    const taxPercent = Math.max(0, Math.min(100, Number(invoiceTaxPercent) || 0));
    const taxableBase = Math.max(0, subtotal - discount);
    const taxAmount = Math.round(taxableBase * (taxPercent / 100) * 100) / 100;
    const total = Math.max(0, Math.round((taxableBase + taxAmount + shipping) * 100) / 100);
    return { subtotal, discount, shipping, taxPercent, taxAmount, total };
  }, [invoiceItems, invoiceDiscount, invoiceShipping, invoiceTaxPercent]);

  const handleAddCatalogProductToInvoice = () => {
    const prod = products.find((p) => p.id === selectedCatalogProductId);
    if (!prod) return;
    setInvoiceItems((prev) => {
      const existing = prev.find((it) => it.productId === prod.id);
      if (existing) {
        return prev.map((it) =>
          it.productId === prod.id ? { ...it, quantity: it.quantity + 1 } : it,
        );
      }
      return [
        ...prev,
        {
          id: generateSafeId('line'),
          productId: prod.id,
          name: prod.name,
          sku: prod.sku,
          quantity: 1,
          unitPrice: prod.price,
        },
      ];
    });
  };

  const handleAddCustomInvoiceLine = () => {
    setInvoiceItems((prev) => [
      ...prev,
      {
        id: generateSafeId('line'),
        name: 'صنف أو خدمة إضافية',
        sku: '',
        quantity: 1,
        unitPrice: 0,
      },
    ]);
  };

  const handleResetNewInvoice = () => {
    setEditingInvoiceId(null);
    setInvoiceNumber(generateInvoiceNumber(invoices.length));
    setIssuedDateStr(new Date().toISOString().slice(0, 10));
    setInvoiceStatus('paid');
    setPaymentMethod('cash');
    setInvoiceCurrency(storeProfile.currency);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setInvoiceDiscount('0');
    setInvoiceShipping('0');
    setInvoiceTaxPercent('0');
    setInvoiceItems(
      products[0]
        ? [
            {
              id: generateSafeId('line'),
              productId: products[0].id,
              name: products[0].name,
              sku: products[0].sku,
              quantity: 1,
              unitPrice: products[0].price,
            },
          ]
        : [{ id: generateSafeId('line'), name: 'صنف جديد', sku: '', quantity: 1, unitPrice: 0 }],
    );
  };

  const handleSaveCurrentInvoice = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (savingInvoice) return;
    const validLines = invoiceItems.filter((it) => it.name.trim().length > 0 && it.quantity > 0);
    if (validLines.length === 0) {
      setNotice({ type: 'err', text: 'أضف صنفاً واحداً على الأقل قبل حفظ الفاتورة.' });
      return;
    }
    setSavingInvoice(true);
    setNotice(null);
    try {
      const id = editingInvoiceId || generateSafeId('inv');
      const isNew = !editingInvoiceId;
      const issuedMs = issuedDateStr ? new Date(issuedDateStr).getTime() || Date.now() : Date.now();
      await onSaveInvoice(
        {
          id,
          ownerId: storeProfile.uid || 'guest',
          invoiceNumber: invoiceNumber.trim() || generateInvoiceNumber(invoices.length),
          customerName: customerName.trim() || 'عميل نقدي',
          customerPhone: customerPhone.trim(),
          customerAddress: customerAddress.trim(),
          paymentMethod,
          status: invoiceStatus,
          currency: invoiceCurrency,
          subtotal: invoiceCalculations.subtotal,
          discount: invoiceCalculations.discount,
          shipping: invoiceCalculations.shipping,
          taxPercent: invoiceCalculations.taxPercent,
          totalAmount: invoiceCalculations.total,
          items: validLines,
          notes: invoiceNotes.trim(),
          issuedAtMs: issuedMs,
        },
        isNew,
      );
      setEditingInvoiceId(id);
      setNotice({
        type: 'ok',
        text: `تم حفظ الفاتورة رقم ${invoiceNumber} (${invoiceCalculations.total.toLocaleString('ar-EG')} ${CURRENCY_LABELS[invoiceCurrency]}) بنجاح.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ الفاتورة.',
      });
    } finally {
      setSavingInvoice(false);
    }
  };

  const loadInvoiceIntoEditor = (inv: StoreInvoiceItem) => {
    setEditingInvoiceId(inv.id);
    setInvoiceNumber(inv.invoiceNumber);
    setIssuedDateStr(new Date(inv.issuedAtMs || Date.now()).toISOString().slice(0, 10));
    setInvoiceStatus(inv.status);
    setPaymentMethod(inv.paymentMethod);
    setInvoiceCurrency(inv.currency);
    setCustomerName(inv.customerName);
    setCustomerPhone(inv.customerPhone);
    setCustomerAddress(inv.customerAddress);
    setInvoiceDiscount(String(inv.discount || 0));
    setInvoiceShipping(String(inv.shipping || 0));
    setInvoiceTaxPercent(String(inv.taxPercent || 0));
    setInvoiceNotes(inv.notes || '');
    setInvoiceItems(inv.items.length > 0 ? inv.items : [{ id: generateSafeId('line'), name: 'صنف', quantity: 1, unitPrice: inv.totalAmount }]);
    setNotice({ type: 'ok', text: `تم تحميل الفاتورة ${inv.invoiceNumber} للمعاينة والتعديل.` });
  };

  const buildSingleInvoiceHtml = (inv: {
    invoiceNumber: string;
    dateLabel: string;
    status: InvoiceStatus;
    paymentMethod: InvoicePaymentMethod;
    currency: StoreCurrency;
    customerName: string;
    customerPhone: string;
    customerAddress: string;
    items: InvoiceLineItem[];
    subtotal: number;
    discount: number;
    shipping: number;
    taxPercent: number;
    taxAmount: number;
    total: number;
    notes: string;
  }): string => {
    const curr = CURRENCY_LABELS[inv.currency] || inv.currency;
    const rowsHtml = inv.items
      .map(
        (it, idx) => `<tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(it.name)}</strong>${it.sku ? `<div style="font-size:11px;color:#64748b;">SKU: ${escapeHtml(it.sku)}</div>` : ''}</td>
          <td>${it.quantity}</td>
          <td>${it.unitPrice.toLocaleString('ar-EG')} ${escapeHtml(curr)}</td>
          <td><strong>${(it.quantity * it.unitPrice).toLocaleString('ar-EG')} ${escapeHtml(curr)}</strong></td>
        </tr>`,
      )
      .join('');

    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>فاتورة رقم ${escapeHtml(inv.invoiceNumber)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Tahoma, Arial, sans-serif; color:#0f172a; background:#fff; margin:0; padding:32px; line-height:1.6; }
    .top { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0f766e; padding-bottom:18px; margin-bottom:22px; gap:16px; }
    .brand h1 { margin:0 0 4px; font-size:22px; color:#0f766e; }
    .brand p { margin:0; font-size:12px; color:#475569; }
    .inv-meta { text-align:left; font-size:12px; color:#334155; }
    .inv-meta h2 { margin:0 0 4px; font-size:18px; color:#0f172a; }
    .customer-box { background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:14px 16px; margin-bottom:20px; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; font-size:13px; }
    table { width:100%; border-collapse:collapse; margin-bottom:20px; font-size:13px; }
    th, td { border:1px solid #e2e8f0; padding:10px 12px; text-align:right; }
    th { background:#f1f5f9; font-weight:700; }
    .summary { width:320px; margin-right:auto; border:1px solid #e2e8f0; border-radius:10px; overflow:hidden; font-size:13px; }
    .sum-row { display:flex; justify-content:space-between; padding:8px 14px; border-bottom:1px solid #f1f5f9; }
    .sum-total { background:#0f766e; color:#fff; font-weight:700; font-size:15px; border-bottom:none; }
    .notes { margin-top:24px; padding-top:14px; border-top:1px dashed #cbd5e1; font-size:12px; color:#475569; }
    @media print { body { padding:14px; } }
  </style>
</head>
<body>
  <div class="top">
    <div class="brand">
      <h1>${escapeHtml(storeProfile.storeName)}</h1>
      <p>${escapeHtml(storeProfile.storeTagline)}</p>
      ${storeProfile.whatsappNumber ? `<p>واتساب خدمة العملاء: <span dir="ltr">${escapeHtml(storeProfile.whatsappNumber)}</span></p>` : ''}
    </div>
    <div class="inv-meta">
      <h2>فاتورة مبيعات</h2>
      <div><strong>رقم الفاتورة:</strong> <span dir="ltr">${escapeHtml(inv.invoiceNumber)}</span></div>
      <div><strong>التاريخ:</strong> ${escapeHtml(inv.dateLabel)}</div>
      <div><strong>الحالة:</strong> ${escapeHtml(INVOICE_STATUS_LABELS[inv.status])}</div>
      <div><strong>الدفع:</strong> ${escapeHtml(PAYMENT_METHOD_LABELS[inv.paymentMethod])}</div>
    </div>
  </div>

  <div class="customer-box">
    <div><strong>اسم العميل:</strong> ${escapeHtml(inv.customerName || 'عميل نقدي')}</div>
    <div><strong>رقم الهاتف:</strong> <span dir="ltr">${escapeHtml(inv.customerPhone || '-')}</span></div>
    <div style="grid-column:span 2;"><strong>العنوان:</strong> ${escapeHtml(inv.customerAddress || '-')}</div>
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:46px;">#</th>
        <th>المنتج / البيان</th>
        <th style="width:80px;">الكمية</th>
        <th style="width:120px;">سعر الوحدة</th>
        <th style="width:130px;">الإجمالي</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="summary">
    <div class="sum-row"><span>المجموع الفرعي</span><span>${inv.subtotal.toLocaleString('ar-EG')} ${escapeHtml(curr)}</span></div>
    ${inv.discount > 0 ? `<div class="sum-row"><span>الخصم</span><span>- ${inv.discount.toLocaleString('ar-EG')} ${escapeHtml(curr)}</span></div>` : ''}
    ${inv.taxPercent > 0 ? `<div class="sum-row"><span>الضريبة (${inv.taxPercent}%)</span><span>${inv.taxAmount.toLocaleString('ar-EG')} ${escapeHtml(curr)}</span></div>` : ''}
    ${inv.shipping > 0 ? `<div class="sum-row"><span>مصاريف الشحن</span><span>${inv.shipping.toLocaleString('ar-EG')} ${escapeHtml(curr)}</span></div>` : ''}
    <div class="sum-row sum-total"><span>الإجمالي المستحق</span><span>${inv.total.toLocaleString('ar-EG')} ${escapeHtml(curr)}</span></div>
  </div>

  ${inv.notes ? `<div class="notes"><strong>ملاحظات وشروط:</strong> ${escapeHtml(inv.notes)}</div>` : ''}
</body>
</html>`;
  };

  const handleExportCurrentInvoiceXlsx = (invData?: StoreInvoiceItem) => {
    const number = invData ? invData.invoiceNumber : invoiceNumber;
    const cName = invData ? invData.customerName : customerName || 'عميل نقدي';
    const cPhone = invData ? invData.customerPhone : customerPhone || '-';
    const cAddr = invData ? invData.customerAddress : customerAddress || '-';
    const curr = invData ? invData.currency : invoiceCurrency;
    const items = invData ? invData.items : invoiceItems;
    const subtotal = invData ? invData.subtotal : invoiceCalculations.subtotal;
    const discount = invData ? invData.discount : invoiceCalculations.discount;
    const shipping = invData ? invData.shipping : invoiceCalculations.shipping;
    const taxPercent = invData ? invData.taxPercent : invoiceCalculations.taxPercent;
    const total = invData ? invData.totalAmount : invoiceCalculations.total;

    const aoa: (string | number)[][] = [
      ['فاتورة مبيعات رسمية', storeProfile.storeName],
      ['رقم الفاتورة', number],
      ['التاريخ', invData ? new Date(invData.issuedAtMs).toLocaleDateString('ar-EG') : issuedDateStr],
      ['اسم العميل', cName],
      ['الهاتف', cPhone],
      ['العنوان', cAddr],
      [],
      ['#', 'الصنف', 'SKU', 'الكمية', 'سعر الوحدة', 'الإجمالي', 'العملة'],
      ...items.map((it, idx) => [
        idx + 1,
        it.name,
        it.sku || '-',
        it.quantity,
        it.unitPrice,
        it.quantity * it.unitPrice,
        curr,
      ]),
      [],
      ['المجموع الفرعي', subtotal, curr],
      ['الخصم', discount, curr],
      ['الضريبة %', taxPercent, '%'],
      ['الشحن', shipping, curr],
      ['الإجمالي النهائي', total, curr],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(aoa), sanitizeSheetName(number));
    XLSX.writeFile(wb, `${number}.xlsx`);
    setNotice({ type: 'ok', text: `تم تنزيل الفاتورة كملف إكسل (${number}.xlsx).` });
  };

  const whatsappShareUrl = useMemo(() => {
    const digits = customerPhone.replace(/[^\d]/g, '');
    const curr = CURRENCY_LABELS[invoiceCurrency] || invoiceCurrency;
    const lines = invoiceItems
      .filter((it) => it.name.trim())
      .map((it) => `• ${it.name} (×${it.quantity}) = ${(it.quantity * it.unitPrice).toLocaleString('ar-EG')} ${curr}`)
      .join('\n');
    const msg = `مرحباً ${customerName || 'عميلنا العزيز'} 🤍\nإليك تفاصيل فاتورتك من *${storeProfile.storeName}*:\nرقم الفاتورة: ${invoiceNumber}\n\n${lines}\n\nالإجمالي المستحق: *${invoiceCalculations.total.toLocaleString('ar-EG')} ${curr}*\nالحالة: ${INVOICE_STATUS_LABELS[invoiceStatus]}\nشكراً لثقتك بنا 🤝🌿`;
    return digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [
    customerName,
    customerPhone,
    invoiceCurrency,
    invoiceItems,
    invoiceNumber,
    invoiceCalculations.total,
    invoiceStatus,
    storeProfile.storeName,
  ]);

  const filteredArchiveInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter(
      (inv) =>
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerPhone.toLowerCase().includes(q),
    );
  }, [invoices, invoiceSearch]);

  return (
    <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header & Interactive Segmented Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-stone-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            الإكسل والكتالوجات وإصدار الفواتير
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            أنشئ جداول إكسل حقيقية (.xlsx)، صمّم كتالوجات قابلة للطباعة وPDF، وأصدر فواتير رسمية للعملاء من مكان واحد.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-stone-200/70 dark:bg-slate-800/80 rounded-xl self-start md:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('excel')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'excel'
                ? 'bg-white dark:bg-[#161B22] text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            جداول إكسل (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('catalog')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'catalog'
                ? 'bg-white dark:bg-[#161B22] text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            صانع الكتالوجات (PDF)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('invoices')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'invoices'
                ? 'bg-white dark:bg-[#161B22] text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Receipt className="w-4 h-4" />
            إصدار الفواتير ({invoices.length})
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* ==================== TAB 1: EXCEL WORKBOOK BUILDER ==================== */}
      {subTab === 'excel' && (
        <section className="space-y-6">
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-50">
                  إنشاء وتصدير جداول إكسل حقيقية (XLSX / CSV)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  اختر نوع الجدول أو أنشئ جدولاً مخصصاً بأعمدتك وصفوفك، ثم نزّل ملف إكسل مرتباً من اليمين لليسار (RTL).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadXlsx(excelPreset)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
                >
                  <Download className="w-4 h-4" />
                  تنزيل ملف إكسل (.xlsx)
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  تصدير CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadXlsx('all')}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border border-teal-700/40 text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 rounded-xl transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  ملف شامل (كل الجداول)
                </button>
              </div>
            </div>

            {/* Preset Switcher & Filters */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-stone-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['products', `جدول المنتجات (${products.length})`],
                    ['orders', `جدول الطلبات (${orders.length})`],
                    ['invoices', `جدول الفواتير (${invoices.length})`],
                    ['custom', 'جدول مخصص حر (تعديل مباشر)'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setExcelPreset(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      excelPreset === key
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-teal-600/50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {excelPreset === 'products' && (
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <select
                    value={excelCategoryFilter}
                    onChange={(e) => setExcelCategoryFilter(e.target.value)}
                    className="px-3 py-1.5 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        القسم: {cat}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={excelMaskStock}
                      onChange={(e) => setExcelMaskStock(e.target.checked)}
                      className="rounded border-stone-300 text-teal-700"
                    />
                    إخفاء عدد المخزون وإظهار «الكمية محدودة»
                  </label>
                </div>
              )}
            </div>

            {/* Custom Spreadsheet Toolbar */}
            {excelPreset === 'custom' && (
              <div className="p-4 bg-stone-50 dark:bg-slate-900/70 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400 shrink-0">
                      اسم ورقة الإكسل:
                    </span>
                    <input
                      type="text"
                      value={customSheetTitle}
                      onChange={(e) => setCustomSheetTitle(e.target.value)}
                      className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleFillCustomFromProducts}
                      className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg hover:border-teal-600"
                    >
                      استيراد منتجات المتجر للجدول
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomRows((prev) => [...prev, customHeaders.map(() => '')])
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      إضافة صف
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newCustomColName}
                    onChange={(e) => setNewCustomColName(e.target.value)}
                    placeholder="اسم عمود جديد (مثال: السعر بعد الخصم)"
                    className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg w-64"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const col = newCustomColName.trim();
                      if (!col) return;
                      setCustomHeaders((prev) => [...prev, col]);
                      setCustomRows((prev) => prev.map((r) => [...r, '']));
                      setNewCustomColName('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-stone-200 dark:bg-slate-800 hover:bg-stone-300 dark:hover:bg-slate-700 rounded-lg"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إضافة عمود
                  </button>
                </div>
              </div>
            )}

            {/* Live Table Preview / Interactive Grid */}
            <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              {excelPreset === 'custom' ? (
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800">
                      {customHeaders.map((hdr, colIdx) => (
                        <th key={colIdx} className="p-2 min-w-[130px]">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={hdr}
                              onChange={(e) =>
                                setCustomHeaders((prev) =>
                                  prev.map((h, i) => (i === colIdx ? e.target.value : h)),
                                )
                              }
                              className="w-full px-2 py-1 font-bold bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                            />
                            {customHeaders.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomHeaders((prev) => prev.filter((_, i) => i !== colIdx));
                                  setCustomRows((prev) =>
                                    prev.map((row) => row.filter((_, i) => i !== colIdx)),
                                  );
                                }}
                                className="p-1 text-slate-400 hover:text-rose-600"
                                title="حذف العمود"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </th>
                      ))}
                      <th className="p-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {customRows.map((row, rowIdx) => (
                      <tr key={rowIdx}>
                        {customHeaders.map((_, colIdx) => (
                          <td key={colIdx} className="p-1.5">
                            <input
                              type="text"
                              value={row[colIdx] ?? ''}
                              onChange={(e) =>
                                setCustomRows((prev) =>
                                  prev.map((r, rI) =>
                                    rI === rowIdx
                                      ? r.map((cell, cI) =>
                                          cI === colIdx ? e.target.value : cell,
                                        )
                                      : r,
                                  ),
                                )
                              }
                              className="w-full px-2 py-1.5 bg-transparent hover:bg-stone-50 dark:hover:bg-slate-900 focus:bg-white dark:focus:bg-slate-950 border border-transparent focus:border-teal-600 rounded"
                            />
                          </td>
                        ))}
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setCustomRows((prev) => prev.filter((_, i) => i !== rowIdx))
                            }
                            className="p-1 text-slate-400 hover:text-rose-600"
                            title="حذف الصف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      {(activeExcelPreviewAoa[0] || []).map((hdr, idx) => (
                        <th key={idx} className="py-2.5 px-3 font-semibold whitespace-nowrap">
                          {hdr}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {activeExcelPreviewAoa.slice(1).length === 0 ? (
                      <tr>
                        <td
                          colSpan={(activeExcelPreviewAoa[0] || []).length || 1}
                          className="py-8 text-center text-slate-500"
                        >
                          لا توجد صفوف في هذا الجدول حالياً.
                        </td>
                      </tr>
                    ) : (
                      activeExcelPreviewAoa.slice(1, 30).map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-stone-50/70 dark:hover:bg-slate-900/40">
                          {row.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className="py-2.5 px-3 text-slate-700 dark:text-slate-200 tabular-nums max-w-[260px] truncate"
                            >
                              {String(cell ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 2: PRINTABLE CATALOG GENERATOR ==================== */}
      {subTab === 'catalog' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="lg:col-span-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
              إعدادات الكتالوج الترويجي
            </h2>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">عنوان الكتالوج</label>
                <input
                  type="text"
                  value={catalogTitle}
                  onChange={(e) => setCatalogTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">وصف أو عرض ترويجي أعلى الصفحة</label>
                <textarea
                  rows={2}
                  value={catalogSubtitle}
                  onChange={(e) => setCatalogSubtitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium mb-1">تصفية القسم</label>
                  <select
                    value={catalogCategory}
                    onChange={(e) => setCatalogCategory(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">شكل الكتالوج</label>
                  <select
                    value={catalogLayout}
                    onChange={(e) => setCatalogLayout(e.target.value as 'grid' | 'priceList')}
                    className="w-full px-2.5 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="grid">بطاقات مصورة</option>
                    <option value="priceList">جدول أسعار منظم</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-stone-100 dark:border-slate-800 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catalogMaskStock}
                  onChange={(e) => setCatalogMaskStock(e.target.checked)}
                />
                <span>إخفاء أرقام المخزون وعرض «الكمية محدودة» للعملاء</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catalogShowSku}
                  onChange={(e) => setCatalogShowSku(e.target.checked)}
                />
                <span>إظهار أكواد المنتجات (SKU)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={catalogShowContact}
                  onChange={(e) => setCatalogShowContact(e.target.checked)}
                />
                <span>إظهار أرقام واتساب وصفحة فيسبوك في التذييل</span>
              </label>
            </div>

            {/* Product selection checklist */}
            <div className="pt-2 border-t border-stone-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">
                  المنتجات المختارة ({catalogPreviewProducts.length})
                </span>
                <button
                  type="button"
                  onClick={() => setExcludedCatalogIds(new Set())}
                  className="text-teal-700 dark:text-teal-400 hover:underline"
                >
                  تحديد الكل
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {products
                  .filter((p) => catalogCategory === 'الكل' || p.category === catalogCategory)
                  .map((p) => (
                    <label
                      key={p.id}
                      className="flex items-center justify-between gap-2 text-xs p-1.5 rounded-lg hover:bg-stone-50 dark:hover:bg-slate-900 cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={!excludedCatalogIds.has(p.id)}
                          onChange={() => toggleCatalogProductIncluded(p.id)}
                        />
                        <span className="truncate">{p.name}</span>
                      </span>
                      <span className="text-slate-500 tabular-nums shrink-0">
                        {p.price} {CURRENCY_LABELS[p.currency]}
                      </span>
                    </label>
                  ))}
              </div>
            </div>

            <div className="space-y-2 pt-3 border-t border-stone-100 dark:border-slate-800">
              <button
                type="button"
                disabled={catalogPreviewProducts.length === 0}
                onClick={() =>
                  printHtmlDocument(buildPrintableCatalogHtml(), (msg) =>
                    setNotice({ type: 'err', text: msg }),
                  )
                }
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl"
              >
                <Printer className="w-4 h-4" />
                طباعة / حفظ الكتالوج PDF
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={catalogPreviewProducts.length === 0}
                  onClick={() => {
                    const html = buildPrintableCatalogHtml();
                    triggerFileDownload(
                      new Blob([html], { type: 'text/html;charset=utf-8' }),
                      `catalog-${new Date().toISOString().slice(0, 10)}.html`,
                    );
                    setNotice({ type: 'ok', text: 'تم تنزيل ملف الكتالوج HTML الجاهز للمشاركة والفتح بدون إنترنت.' });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl"
                >
                  <Download className="w-3.5 h-3.5" />
                  ملف HTML
                </button>
                <button
                  type="button"
                  disabled={catalogPreviewProducts.length === 0}
                  onClick={() => {
                    const aoa: (string | number)[][] = [
                      ['اسم المنتج', 'القسم', 'السعر', 'العملة', 'التوفر', 'SKU', 'الوصف'],
                      ...catalogPreviewProducts.map((p) => [
                        p.name,
                        p.category,
                        p.price,
                        p.currency,
                        catalogMaskStock
                          ? p.stock > 0
                            ? 'الكمية محدودة'
                            : 'غير متوفر'
                          : p.stock,
                        p.sku || '-',
                        p.description,
                      ]),
                    ];
                    const wb = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wb, buildRtlWorksheet(aoa), 'الكتالوج');
                    XLSX.writeFile(wb, `catalog-${new Date().toISOString().slice(0, 10)}.xlsx`);
                    setNotice({ type: 'ok', text: 'تم تصدير هذا الكتالوج كملف إكسل (.xlsx).' });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  تصدير Excel
                </button>
              </div>
            </div>
          </div>

          {/* Live Catalog Preview */}
          <div className="lg:col-span-8 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-teal-700 pb-4">
              <div>
                <h3 className="text-xl font-bold text-teal-800 dark:text-teal-300">
                  {catalogTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {catalogSubtitle}
                </p>
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {new Date().toLocaleDateString('ar-EG')} · {catalogPreviewProducts.length} صنف
              </div>
            </div>

            {catalogPreviewProducts.length === 0 ? (
              <div className="py-16 text-center text-sm text-slate-500">
                اختر منتجاً واحداً على الأقل لعرض معاينة الكتالوج.
              </div>
            ) : catalogLayout === 'grid' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {catalogPreviewProducts.map((p) => {
                  const img = p.localImageDataUrl || p.staticImageUrl;
                  return (
                    <article
                      key={p.id}
                      className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col bg-stone-50/40 dark:bg-slate-900/40"
                    >
                      <div className="h-36 bg-[#F3F1EC] dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                        {img ? (
                          <img
                            src={img}
                            alt={p.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-xs text-slate-400">{p.category}</span>
                        )}
                      </div>
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-slate-500">
                            {p.category}
                            {catalogShowSku && p.sku ? ` · ${p.sku}` : ''}
                          </div>
                          <h4 className="text-sm font-bold mt-0.5 line-clamp-1">{p.name}</h4>
                          <p className="text-xs text-slate-500 line-clamp-2 mt-1">
                            {p.description}
                          </p>
                        </div>
                        <div className="pt-2 border-t border-stone-200/70 dark:border-slate-800 flex items-center justify-between text-xs">
                          <span className="font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                            {p.price.toLocaleString('ar-EG')} {CURRENCY_LABELS[p.currency]}
                          </span>
                          <span className="text-slate-500">
                            {catalogMaskStock
                              ? p.stock > 0
                                ? 'الكمية محدودة'
                                : 'غير متوفر'
                              : `متاح (${p.stock})`}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800">
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">المنتج</th>
                      <th className="py-2.5 px-3">القسم</th>
                      {catalogShowSku && <th className="py-2.5 px-3">الكود</th>}
                      <th className="py-2.5 px-3">التوفر</th>
                      <th className="py-2.5 px-3">السعر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {catalogPreviewProducts.map((p, idx) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-3 tabular-nums">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-semibold">{p.name}</td>
                        <td className="py-2.5 px-3 text-slate-500">{p.category}</td>
                        {catalogShowSku && (
                          <td className="py-2.5 px-3 font-mono text-slate-500">{p.sku || '-'}</td>
                        )}
                        <td className="py-2.5 px-3 text-slate-500">
                          {catalogMaskStock
                            ? p.stock > 0
                              ? 'الكمية محدودة'
                              : 'غير متوفر'
                            : `${p.stock} قطعة`}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                          {p.price.toLocaleString('ar-EG')} {CURRENCY_LABELS[p.currency]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ==================== TAB 3: INVOICE ISSUER & ARCHIVE ==================== */}
      {subTab === 'invoices' && (
        <section className="space-y-6">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Invoice Editor Form */}
            <form
              onSubmit={handleSaveCurrentInvoice}
              className="xl:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
                  {editingInvoiceId ? `تعديل الفاتورة ${invoiceNumber}` : 'إصدار فاتورة جديدة'}
                </h2>
                <button
                  type="button"
                  onClick={handleResetNewInvoice}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  فاتورة جديدة
                </button>
              </div>

              {/* Meta & Customer Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">رقم الفاتورة</label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">التاريخ</label>
                  <input
                    type="date"
                    value={issuedDateStr}
                    onChange={(e) => setIssuedDateStr(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">العملة</label>
                  <select
                    value={invoiceCurrency}
                    onChange={(e) => setInvoiceCurrency(e.target.value as StoreCurrency)}
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="EGP">جنيه مصري (EGP)</option>
                    <option value="SAR">ريال سعودي (SAR)</option>
                    <option value="USD">دولار (USD)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">الحالة</label>
                  <select
                    value={invoiceStatus}
                    onChange={(e) => setInvoiceStatus(e.target.value as InvoiceStatus)}
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="paid">مدفوعة</option>
                    <option value="unpaid">آجل / قيد التحصيل</option>
                    <option value="draft">مسودة</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">طريقة الدفع</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as InvoicePaymentMethod)}
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="cash">نقداً عند الاستلام</option>
                    <option value="transfer">تحويل بنكي / فودافون كاش / انستاباي</option>
                    <option value="card">بطاقة بنكية</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-medium mb-1">اسم العميل *</label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="مثال: أحمد محمد"
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">رقم الهاتف / واتساب</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="2010xxxxxxxx"
                    className="w-full px-3 py-2 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">عنوان التوصيل</label>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="المحافظة · الشارع · علامة مميزة"
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>

              {/* Add Line Items from Catalog or Custom */}
              <div className="space-y-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold">بنود الفاتورة</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {products.length > 0 && (
                      <>
                        <select
                          value={selectedCatalogProductId}
                          onChange={(e) => setSelectedCatalogProductId(e.target.value)}
                          className="px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg max-w-[200px]"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.price} {CURRENCY_LABELS[p.currency]})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleAddCatalogProductToInvoice}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          إضافة من المتجر
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={handleAddCustomInvoiceLine}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      بند يدوي
                    </button>
                  </div>
                </div>

                <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-2 px-2.5">المنتج / البيان</th>
                        <th className="py-2 px-2.5 w-20">الكمية</th>
                        <th className="py-2 px-2.5 w-28">سعر الوحدة</th>
                        <th className="py-2 px-2.5 w-28">الإجمالي</th>
                        <th className="py-2 px-2 w-9"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                      {invoiceItems.map((it) => (
                        <tr key={it.id}>
                          <td className="p-2">
                            <input
                              type="text"
                              value={it.name}
                              onChange={(e) =>
                                setInvoiceItems((prev) =>
                                  prev.map((row) =>
                                    row.id === it.id ? { ...row, name: e.target.value } : row,
                                  ),
                                )
                              }
                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={1}
                              value={it.quantity}
                              onChange={(e) =>
                                setInvoiceItems((prev) =>
                                  prev.map((row) =>
                                    row.id === it.id
                                      ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                      : row,
                                  ),
                                )
                              }
                              className="w-full px-2 py-1.5 text-center tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={it.unitPrice}
                              onChange={(e) =>
                                setInvoiceItems((prev) =>
                                  prev.map((row) =>
                                    row.id === it.id
                                      ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) }
                                      : row,
                                  ),
                                )
                              }
                              className="w-full px-2 py-1.5 tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                            />
                          </td>
                          <td className="p-2 font-bold tabular-nums whitespace-nowrap">
                            {(it.quantity * it.unitPrice).toLocaleString('ar-EG')}{' '}
                            {CURRENCY_LABELS[invoiceCurrency]}
                          </td>
                          <td className="p-2 text-center">
                            {invoiceItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setInvoiceItems((prev) => prev.filter((row) => row.id !== it.id))
                                }
                                className="p-1 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Adjustments & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    الخصم ({CURRENCY_LABELS[invoiceCurrency]})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={invoiceDiscount}
                    onChange={(e) => setInvoiceDiscount(e.target.value)}
                    className="w-full px-3 py-2 text-xs tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    مصاريف الشحن ({CURRENCY_LABELS[invoiceCurrency]})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={invoiceShipping}
                    onChange={(e) => setInvoiceShipping(e.target.value)}
                    className="w-full px-3 py-2 text-xs tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">نسبة الضريبة (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    value={invoiceTaxPercent}
                    onChange={(e) => setInvoiceTaxPercent(e.target.value)}
                    className="w-full px-3 py-2 text-xs tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">ملاحظات الفاتورة وشروط الضمان</label>
                <textarea
                  rows={2}
                  value={invoiceNotes}
                  onChange={(e) => setInvoiceNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="submit"
                  disabled={savingInvoice}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl"
                >
                  <Save className="w-4 h-4" />
                  {savingInvoice ? 'جاري الحفظ...' : editingInvoiceId ? 'تحديث الفاتورة' : 'حفظ وإصدار الفاتورة'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    printHtmlDocument(
                      buildSingleInvoiceHtml({
                        invoiceNumber,
                        dateLabel: issuedDateStr || new Date().toLocaleDateString('ar-EG'),
                        status: invoiceStatus,
                        paymentMethod,
                        currency: invoiceCurrency,
                        customerName: customerName || 'عميل نقدي',
                        customerPhone,
                        customerAddress,
                        items: invoiceItems,
                        ...invoiceCalculations,
                        notes: invoiceNotes,
                      }),
                      (msg) => setNotice({ type: 'err', text: msg }),
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl"
                >
                  <Printer className="w-4 h-4" />
                  طباعة / PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleExportCurrentInvoiceXlsx()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  تصدير إكسل
                </button>
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl"
                >
                  إرسال واتساب
                </a>
              </div>
            </form>

            {/* Right Live Official Invoice Preview */}
            <div className="xl:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b-2 border-teal-700 pb-4">
                <div>
                  <div className="text-lg font-bold text-teal-800 dark:text-teal-300">
                    {storeProfile.storeName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{storeProfile.storeTagline}</div>
                </div>
                <div className="text-left text-xs space-y-0.5 tabular-nums">
                  <div className="font-bold text-slate-900 dark:text-slate-100">فاتورة مبيعات</div>
                  <div dir="ltr" className="font-mono text-slate-600 dark:text-slate-300">
                    {invoiceNumber}
                  </div>
                  <div className="text-slate-500">{issuedDateStr}</div>
                </div>
              </div>

              <div className="p-3.5 bg-stone-50 dark:bg-slate-900/70 rounded-xl text-xs space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">العميل:</span>
                  <span className="font-semibold">{customerName || 'عميل نقدي'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">الهاتف:</span>
                  <span dir="ltr" className="font-mono">
                    {customerPhone || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">العنوان:</span>
                  <span className="text-left">{customerAddress || '-'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">الحالة والدفع:</span>
                  <span>
                    {INVOICE_STATUS_LABELS[invoiceStatus]} · {PAYMENT_METHOD_LABELS[paymentMethod]}
                  </span>
                </div>
              </div>

              <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800">
                      <th className="py-2 px-3">الصنف</th>
                      <th className="py-2 px-2 text-center">الكمية</th>
                      <th className="py-2 px-3 text-left">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {invoiceItems.map((it) => (
                      <tr key={it.id}>
                        <td className="py-2 px-3">{it.name || '-'}</td>
                        <td className="py-2 px-2 text-center tabular-nums">{it.quantity}</td>
                        <td className="py-2 px-3 text-left font-semibold tabular-nums">
                          {(it.quantity * it.unitPrice).toLocaleString('ar-EG')}{' '}
                          {CURRENCY_LABELS[invoiceCurrency]}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs">
                <div className="flex justify-between px-4 py-2 border-b border-stone-100 dark:border-slate-800">
                  <span className="text-slate-500">المجموع الفرعي</span>
                  <span className="tabular-nums">
                    {invoiceCalculations.subtotal.toLocaleString('ar-EG')}{' '}
                    {CURRENCY_LABELS[invoiceCurrency]}
                  </span>
                </div>
                {invoiceCalculations.discount > 0 && (
                  <div className="flex justify-between px-4 py-2 border-b border-stone-100 dark:border-slate-800 text-rose-600">
                    <span>الخصم</span>
                    <span className="tabular-nums">
                      - {invoiceCalculations.discount.toLocaleString('ar-EG')}{' '}
                      {CURRENCY_LABELS[invoiceCurrency]}
                    </span>
                  </div>
                )}
                {invoiceCalculations.taxPercent > 0 && (
                  <div className="flex justify-between px-4 py-2 border-b border-stone-100 dark:border-slate-800">
                    <span className="text-slate-500">
                      الضريبة ({invoiceCalculations.taxPercent}%)
                    </span>
                    <span className="tabular-nums">
                      {invoiceCalculations.taxAmount.toLocaleString('ar-EG')}{' '}
                      {CURRENCY_LABELS[invoiceCurrency]}
                    </span>
                  </div>
                )}
                {invoiceCalculations.shipping > 0 && (
                  <div className="flex justify-between px-4 py-2 border-b border-stone-100 dark:border-slate-800">
                    <span className="text-slate-500">الشحن</span>
                    <span className="tabular-nums">
                      {invoiceCalculations.shipping.toLocaleString('ar-EG')}{' '}
                      {CURRENCY_LABELS[invoiceCurrency]}
                    </span>
                  </div>
                )}
                <div className="flex justify-between px-4 py-3 bg-teal-700 text-white font-bold text-sm">
                  <span>الإجمالي المستحق</span>
                  <span className="tabular-nums">
                    {invoiceCalculations.total.toLocaleString('ar-EG')}{' '}
                    {CURRENCY_LABELS[invoiceCurrency]}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const summary = `فاتورة ${invoiceNumber} · ${customerName || 'عميل'} · الإجمالي: ${invoiceCalculations.total} ${CURRENCY_LABELS[invoiceCurrency]}`;
                  navigator.clipboard.writeText(summary).catch(() => {});
                  setCopiedWhatsappSummary(true);
                  window.setTimeout(() => setCopiedWhatsappSummary(false), 1800);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs text-slate-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl hover:border-teal-600/50"
              >
                {copiedWhatsappSummary ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    تم نسخ ملخص الفاتورة
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    نسخ ملخص الفاتورة نصياً
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Saved Invoices Archive */}
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                أرشيف الفواتير الصادرة ({invoices.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={invoiceSearch}
                    onChange={(e) => setInvoiceSearch(e.target.value)}
                    placeholder="ابحث برقم الفاتورة أو اسم العميل..."
                    className="pr-8 pl-3 py-1.5 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg w-60"
                  />
                </div>
                {invoices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadXlsx('invoices')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    تصدير كل الفواتير (.xlsx)
                  </button>
                )}
              </div>
            </div>

            {filteredArchiveInvoices.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                لا توجد فواتير محفوظة بعد. احفظ أول فاتورة من النموذج أعلاه وستظهر هنا فوراً.
              </div>
            ) : (
              <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-100 dark:bg-slate-900 border-b border-stone-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-3">رقم الفاتورة</th>
                      <th className="py-2.5 px-3">العميل</th>
                      <th className="py-2.5 px-3">الحالة</th>
                      <th className="py-2.5 px-3">الإجمالي</th>
                      <th className="py-2.5 px-3">التاريخ</th>
                      <th className="py-2.5 px-3">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {filteredArchiveInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2.5 px-3 font-mono font-semibold" dir="ltr">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{inv.customerName}</div>
                          {inv.customerPhone && (
                            <div className="text-[11px] text-slate-500 font-mono" dir="ltr">
                              {inv.customerPhone}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {INVOICE_STATUS_LABELS[inv.status]}
                        </td>
                        <td className="py-2.5 px-3 font-bold tabular-nums">
                          {inv.totalAmount.toLocaleString('ar-EG')} {CURRENCY_LABELS[inv.currency]}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 tabular-nums">
                          {new Date(inv.issuedAtMs || inv.createdAtMs).toLocaleDateString('ar-EG')}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => loadInvoiceIntoEditor(inv)}
                              className="px-2.5 py-1 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded text-[11px] font-medium"
                            >
                              فتح / تعديل
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const taxable = Math.max(0, inv.subtotal - inv.discount);
                                const taxAmt =
                                  Math.round(taxable * ((inv.taxPercent || 0) / 100) * 100) / 100;
                                printHtmlDocument(
                                  buildSingleInvoiceHtml({
                                    invoiceNumber: inv.invoiceNumber,
                                    dateLabel: new Date(inv.issuedAtMs).toLocaleDateString('ar-EG'),
                                    status: inv.status,
                                    paymentMethod: inv.paymentMethod,
                                    currency: inv.currency,
                                    customerName: inv.customerName,
                                    customerPhone: inv.customerPhone,
                                    customerAddress: inv.customerAddress,
                                    items: inv.items,
                                    subtotal: inv.subtotal,
                                    discount: inv.discount,
                                    shipping: inv.shipping,
                                    taxPercent: inv.taxPercent,
                                    taxAmount: taxAmt,
                                    total: inv.totalAmount,
                                    notes: inv.notes,
                                  }),
                                  (msg) => setNotice({ type: 'err', text: msg }),
                                );
                              }}
                              className="px-2 py-1 bg-teal-50 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 rounded text-[11px]"
                              title="طباعة / PDF"
                            >
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportCurrentInvoiceXlsx(inv)}
                              className="px-2 py-1 bg-stone-100 dark:bg-slate-800 rounded text-[11px]"
                              title="تنزيل إكسل"
                            >
                              Excel
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteInvoice(inv.id)}
                              className="p-1 text-slate-400 hover:text-rose-600"
                              title="حذف الفاتورة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
