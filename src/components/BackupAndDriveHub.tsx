import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Lock,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  clearDriveAccessToken,
  fetchConversationMessages,
  fetchUserConversations,
  getDriveAccessToken,
  type CustomerInquiryItem,
  type ProductItem,
  type StoreOrderItem,
  type StoreProfileItem,
} from '../lib/firebase';
import {
  deleteDriveFile,
  downloadDriveFile,
  ensureAppDriveFolder,
  listAppDriveFiles,
  uploadBlobToDrive,
  type DriveApiError,
  type DriveFileItem,
} from '../lib/googleDrive';
import { listAllLocalImages } from '../lib/localMediaStore';

interface BackupAndDriveHubProps {
  adminToken: string | null;
  googleUser: User | null;
  onConnectGoogleDrive: () => Promise<string | null>;
  products: ProductItem[];
  orders: StoreOrderItem[];
  inquiries: CustomerInquiryItem[];
  storeProfile: StoreProfileItem;
  onVaultRestored: () => Promise<void>;
  onOpenFreeCloudTab?: () => void;
  onAdminSessionInvalid?: () => void;
}

interface ExportBundleResponse {
  exportedAt: string;
  stats: {
    aiKeys: number;
    databases: number;
    customVariables: number;
    metaFields: number;
  };
  envText: string;
  jsonBundle: unknown;
  encryptedBlob?: string;
  error?: string;
}

interface StoredImageEntry {
  id: string;
  label: string;
  src: string;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function sourceToBlob(src: string): Promise<{ blob: Blob; ext: string; mime: string }> {
  if (src.startsWith('data:')) {
    const commaIdx = src.indexOf(',');
    const header = src.slice(5, commaIdx);
    const body = src.slice(commaIdx + 1);
    const mime = header.split(';')[0] || 'image/png';
    const isBase64 = header.includes(';base64');
    const ext = mime.includes('svg')
      ? 'svg'
      : mime.includes('jpeg') || mime.includes('jpg')
        ? 'jpg'
        : mime.includes('webp')
          ? 'webp'
          : 'png';
    if (isBase64) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { blob: new Blob([bytes], { type: mime }), ext, mime };
    }
    return { blob: new Blob([decodeURIComponent(body)], { type: mime }), ext, mime };
  }
  const res = await fetch(src);
  if (!res.ok) throw new Error('تعذر قراءة ملف الصورة.');
  const blob = await res.blob();
  const mime = blob.type || 'image/jpeg';
  const ext = mime.includes('png') ? 'png' : mime.includes('svg') ? 'svg' : 'jpg';
  return { blob, ext, mime };
}

function escapeXml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

function formatBytes(rawSize?: string): string {
  const n = Number(rawSize);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupAndDriveHub({
  adminToken,
  googleUser,
  onConnectGoogleDrive,
  products,
  orders,
  inquiries,
  storeProfile,
  onVaultRestored,
  onOpenFreeCloudTab,
  onAdminSessionInvalid,
}: BackupAndDriveHubProps) {
  const [driveToken, setDriveToken] = useState<string | null>(() => getDriveAccessToken());
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);
  const [pendingDeleteFile, setPendingDeleteFile] = useState<DriveFileItem | null>(null);

  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [unlockedBundle, setUnlockedBundle] = useState<ExportBundleResponse | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);

  const [storedImages, setStoredImages] = useState<StoredImageEntry[]>([]);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const restoreFileInputRef = useRef<HTMLInputElement | null>(null);
  const driveUploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDriveToken(getDriveAccessToken());
  }, [googleUser]);

  const loadLocalGallery = useCallback(async () => {
    const map = new Map<string, StoredImageEntry>();
    for (const p of products) {
      const src = p.localImageDataUrl || p.staticImageUrl;
      if (src) {
        map.set(`prod_${p.id}`, {
          id: `prod_${p.id}`,
          label: p.name,
          src,
        });
      }
    }
    const localImgs = await listAllLocalImages();
    for (const item of localImgs) {
      if (!map.has(item.id) && item.dataUrl) {
        map.set(item.id, {
          id: item.id,
          label: item.id.startsWith('img_') ? 'صورة من الاستوديو' : item.id,
          src: item.dataUrl,
        });
      }
    }
    setStoredImages(Array.from(map.values()));
  }, [products]);

  useEffect(() => {
    loadLocalGallery();
  }, [loadLocalGallery]);

  const handleDriveAuthFailure = useCallback((err: unknown, fallbackText: string): boolean => {
    const driveErr = err as DriveApiError | undefined;
    const isScopeErr =
      Boolean(driveErr?.isInsufficientScope) ||
      (driveErr?.status === 403 &&
        err instanceof Error &&
        /insufficient|scope|صلاحيات/i.test(err.message));
    if (driveErr?.status === 401 || isScopeErr) {
      clearDriveAccessToken();
      setDriveToken(null);
      setDriveFiles([]);
      setNotice({
        type: 'err',
        text: isScopeErr
          ? 'صلاحيات جلسة جوجل الحالية لا تشمل Google Drive. اضغط "تسجيل الدخول والربط مع Google Drive" وحدد مربع الموافقة على Google Drive.'
          : 'انتهت جلسة Google Drive. اضغط "تسجيل الدخول والربط مع Google Drive" لتجديد التصريح.',
      });
      return true;
    }
    setNotice({
      type: 'err',
      text: err instanceof Error ? err.message : fallbackText,
    });
    return false;
  }, []);

  const refreshDriveFiles = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride ?? getDriveAccessToken();
      if (!token) return;
      setDriveLoading(true);
      try {
        const files = await listAppDriveFiles(token);
        setDriveFiles(files);
      } catch (err) {
        handleDriveAuthFailure(err, 'تعذر قراءة ملفات Google Drive.');
      } finally {
        setDriveLoading(false);
      }
    },
    [handleDriveAuthFailure],
  );

  useEffect(() => {
    if (driveToken) {
      refreshDriveFiles(driveToken);
    }
  }, [driveToken, refreshDriveFiles]);

  const ensureDriveToken = async (): Promise<string | null> => {
    const current = getDriveAccessToken();
    if (current) {
      setDriveToken(current);
      return current;
    }
    setDriveBusy(true);
    setNotice(null);
    try {
      const token = await onConnectGoogleDrive();
      if (token) {
        setDriveToken(token);
        return token;
      }
      setNotice({
        type: 'err',
        text: 'لم يكتمل تسجيل الدخول أو منح صلاحية Google Drive.',
      });
      return null;
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر الاتصال بـ Google Drive.',
      });
      return null;
    } finally {
      setDriveBusy(false);
    }
  };

  const uploadToDriveWithFeedback = async (
    fileName: string,
    blob: Blob,
    mimeType: string,
  ) => {
    const token = await ensureDriveToken();
    if (!token) return;
    setDriveBusy(true);
    setNotice(null);
    try {
      const folderId = await ensureAppDriveFolder(token);
      await uploadBlobToDrive({
        accessToken: token,
        fileName,
        blob,
        mimeType,
        folderId,
      });
      await refreshDriveFiles(token);
      setNotice({
        type: 'ok',
        text: `تم رفع الملف "${fileName}" إلى مجلد Eissa_Aly_Store_Backups في Google Drive بنجاح.`,
      });
    } catch (err) {
      handleDriveAuthFailure(err, `تعذر رفع "${fileName}" إلى Google Drive.`);
    } finally {
      setDriveBusy(false);
    }
  };

  // === Vault Export Handlers ===
  const handleDownloadEncryptedVault = async (toDrive = false) => {
    if (!adminToken) return;
    setNotice(null);
    try {
      const res = await fetch('/api/admin/vault/export-encrypted', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as { encryptedBlob?: string; error?: string };
      if (!res.ok || !data.encryptedBlob) {
        throw new Error(data.error || 'تعذر تصدير النسخة المشفرة.');
      }
      const payload = JSON.stringify(
        {
          format: 'eissa-vault-encrypted',
          version: 1,
          exportedAt: new Date().toISOString(),
          encryptedBlob: data.encryptedBlob,
        },
        null,
        2,
      );
      const fileName = `eissa-vault-encrypted-${new Date().toISOString().slice(0, 10)}.eissa-vault.json`;
      const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
      if (toDrive) {
        await uploadToDriveWithFeedback(fileName, blob, 'application/json');
      } else {
        triggerBlobDownload(blob, fileName);
        setNotice({ type: 'ok', text: 'تم تنزيل ملف الخزنة المشفر بنجاح.' });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تصدير النسخة المشفرة.',
      });
    }
  };

  const handleUnlockFullBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !unlockPassword.trim() || unlockBusy) return;
    setUnlockBusy(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/vault/export-bundle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ password: unlockPassword }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as ExportBundleResponse;
      if (!res.ok) {
        throw new Error(data.error || 'تعذر فتح ملف التوكينات الكامل.');
      }
      setUnlockedBundle(data);
      setUnlockPassword('');
      setShowUnlockPassword(false);
      setNotice({
        type: 'ok',
        text: 'تم التحقق من كلمة المرور وتجهيز الملف الكامل للتوكينات ومفاتيح API.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تجهيز ملف التوكينات.',
      });
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleRestoreVaultFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !adminToken) return;
    setNotice(null);
    try {
      const text = await file.text();
      if (file.name.endsWith('.json') || text.trim().startsWith('{')) {
        const parsed = JSON.parse(text) as {
          encryptedBlob?: string;
          format?: string;
          aiKeys?: unknown[];
          databases?: unknown[];
          customVariables?: unknown[];
          metaChannels?: unknown;
        };
        if (parsed.encryptedBlob && typeof parsed.encryptedBlob === 'string') {
          const res = await fetch('/api/admin/vault/import-encrypted', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`,
            },
            body: JSON.stringify({ encryptedBlob: parsed.encryptedBlob }),
          });
          if (res.status === 401) {
            onAdminSessionInvalid?.();
            return;
          }
          const data = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(data.error || 'تعذر فك تشفير الملف.');
          await onVaultRestored();
          setNotice({ type: 'ok', text: `تمت استعادة النسخة المشفرة من "${file.name}" بنجاح.` });
          return;
        }
        const res = await fetch('/api/admin/vault/bulk-import', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ jsonBundle: parsed }),
        });
        if (res.status === 401) {
          onAdminSessionInvalid?.();
          return;
        }
        const data = (await res.json()) as { importedCount?: number; error?: string };
        if (!res.ok) throw new Error(data.error || 'تعذر استيراد ملف JSON.');
        await onVaultRestored();
        setNotice({
          type: 'ok',
          text: `تم استيراد ${data.importedCount || 0} عنصر من ملف "${file.name}" بنجاح.`,
        });
        return;
      }

      // Parse .env / text key=value file
      const entries: Array<{ key: string; value: string }> = [];
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).replace(/^export\s+/i, '').trim();
        let value = line.slice(eqIdx + 1).trim();
        if (value === '<CONFIGURED_IN_HOST_SECRETS>' || value === '<NOT_SET_IN_HOST_SECRETS>') {
          continue;
        }
        if (
          (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
          (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
        ) {
          value = value.slice(1, -1);
        }
        if (key && value) entries.push({ key, value });
      }
      if (entries.length === 0) {
        throw new Error('لم يتم العثور على أسطر KEY=VALUE صالحة داخل الملف.');
      }
      const res = await fetch('/api/admin/vault/bulk-import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ entries }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as { importedCount?: number; error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر استيراد المتغيرات من الملف.');
      await onVaultRestored();
      setNotice({
        type: 'ok',
        text: `تم استيراد وحفظ ${data.importedCount || entries.length} توكن ومتغير من "${file.name}".`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة أو استيراد الملف.',
      });
    }
  };

  // === Store Data & Media Builders ===
  const buildExcelWorkbookBlob = (): Blob => {
    const productRows = products
      .map(
        (p) => `<Row>
          <Cell><Data ss:Type="String">${escapeXml(p.name)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(p.category)}</Data></Cell>
          <Cell><Data ss:Type="Number">${Number(p.price) || 0}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(p.currency)}</Data></Cell>
          <Cell><Data ss:Type="Number">${Number(p.stock) || 0}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(p.sku)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(p.description)}</Data></Cell>
        </Row>`,
      )
      .join('');

    const orderRows = orders
      .map(
        (o) => `<Row>
          <Cell><Data ss:Type="String">${escapeXml(o.id)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(o.customerName)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(o.customerPhone)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(o.customerAddress)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(o.status)}</Data></Cell>
          <Cell><Data ss:Type="Number">${Number(o.totalAmount) || 0}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(o.currency)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(o.itemsSummary)}</Data></Cell>
        </Row>`,
      )
      .join('');

    const inquiryRows = inquiries
      .map(
        (inq) => `<Row>
          <Cell><Data ss:Type="String">${escapeXml(inq.channel)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(inq.customerName)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(inq.customerMessage)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(inq.aiReply)}</Data></Cell>
          <Cell><Data ss:Type="String">${escapeXml(new Date(inq.createdAtMs).toLocaleString('ar-EG'))}</Data></Cell>
        </Row>`,
      )
      .join('');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="المنتجات">
    <Table>
      <Row>
        <Cell><Data ss:Type="String">المنتج</Data></Cell>
        <Cell><Data ss:Type="String">القسم</Data></Cell>
        <Cell><Data ss:Type="String">السعر</Data></Cell>
        <Cell><Data ss:Type="String">العملة</Data></Cell>
        <Cell><Data ss:Type="String">المخزون</Data></Cell>
        <Cell><Data ss:Type="String">SKU</Data></Cell>
        <Cell><Data ss:Type="String">الوصف</Data></Cell>
      </Row>
      ${productRows}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="الطلبات">
    <Table>
      <Row>
        <Cell><Data ss:Type="String">رقم الطلب</Data></Cell>
        <Cell><Data ss:Type="String">العميل</Data></Cell>
        <Cell><Data ss:Type="String">الهاتف</Data></Cell>
        <Cell><Data ss:Type="String">العنوان</Data></Cell>
        <Cell><Data ss:Type="String">الحالة</Data></Cell>
        <Cell><Data ss:Type="String">الإجمالي</Data></Cell>
        <Cell><Data ss:Type="String">العملة</Data></Cell>
        <Cell><Data ss:Type="String">المنتجات</Data></Cell>
      </Row>
      ${orderRows}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="المحادثات_والاستفسارات">
    <Table>
      <Row>
        <Cell><Data ss:Type="String">القناة</Data></Cell>
        <Cell><Data ss:Type="String">العميل</Data></Cell>
        <Cell><Data ss:Type="String">الرسالة</Data></Cell>
        <Cell><Data ss:Type="String">الرد</Data></Cell>
        <Cell><Data ss:Type="String">التاريخ</Data></Cell>
      </Row>
      ${inquiryRows}
    </Table>
  </Worksheet>
</Workbook>`;

    return new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  };

  const buildCsvBlob = (): Blob => {
    const header = ['النوع', 'الاسم / العميل', 'القسم / القناة', 'القيمة / السعر', 'التفاصيل'].map(escapeCsvCell).join(',');
    const lines = [header];
    for (const p of products) {
      lines.push([escapeCsvCell('منتج'), escapeCsvCell(p.name), escapeCsvCell(p.category), escapeCsvCell(`${p.price} ${p.currency}`), escapeCsvCell(`متوفر: ${p.stock} | ${p.description}`)].join(','));
    }
    for (const o of orders) {
      lines.push([escapeCsvCell('طلب'), escapeCsvCell(o.customerName), escapeCsvCell(o.customerPhone), escapeCsvCell(`${o.totalAmount} ${o.currency}`), escapeCsvCell(o.itemsSummary)].join(','));
    }
    for (const inq of inquiries) {
      lines.push([escapeCsvCell('محادثة'), escapeCsvCell(inq.customerName), escapeCsvCell(inq.channel), escapeCsvCell(inq.status), escapeCsvCell(`${inq.customerMessage} => ${inq.aiReply}`)].join(','));
    }
    return new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  };

  const buildStandaloneStoreHtml = (): string => {
    const prodCards = products
      .map(
        (p) => `<div style="border:1px solid #e5e7eb;border-radius:12px;padding:16px;background:#fff;">
          <h3 style="margin:0 0 6px;font-size:16px;">${escapeHtml(p.name)}</h3>
          <div style="color:#0f766e;font-weight:700;font-size:14px;margin-bottom:6px;">${p.price} ${escapeHtml(p.currency)} · متاح (${p.stock})</div>
          <div style="color:#64748b;font-size:12px;margin-bottom:8px;">${escapeHtml(p.category)} · ${escapeHtml(p.sku)}</div>
          <p style="margin:0;color:#334155;font-size:13px;line-height:1.6;">${escapeHtml(p.description)}</p>
        </div>`,
      )
      .join('');

    const orderRows = orders
      .map(
        (o) => `<tr>
          <td>${escapeHtml(o.customerName)}</td>
          <td>${escapeHtml(o.customerPhone)}</td>
          <td>${escapeHtml(o.itemsSummary)}</td>
          <td>${o.totalAmount} ${escapeHtml(o.currency)}</td>
          <td>${escapeHtml(o.status)}</td>
        </tr>`,
      )
      .join('');

    const chatRows = inquiries
      .map(
        (c) => `<tr>
          <td>${escapeHtml(c.customerName)} (${escapeHtml(c.channel)})</td>
          <td>${escapeHtml(c.customerMessage)}</td>
          <td>${escapeHtml(c.aiReply)}</td>
        </tr>`,
      )
      .join('');

    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(storeProfile.storeName)} - نسخة المتجر الشاملة</title>
  <style>
    body { font-family: Tahoma, Arial, sans-serif; background:#faf9f6; color:#0f172a; margin:0; padding:24px; line-height:1.6; }
    h1, h2 { color:#0f766e; }
    .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(240px,1fr)); gap:14px; margin-bottom:28px; }
    table { width:100%; border-collapse:collapse; background:#fff; margin-bottom:24px; font-size:13px; }
    th, td { border:1px solid #e2e8f0; padding:8px 10px; text-align:right; }
    th { background:#f1f5f9; }
    @media print { body { background:#fff; padding:12px; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(storeProfile.storeName)}</h1>
  <p>${escapeHtml(storeProfile.storeTagline)}</p>
  <p style="font-size:12px;color:#64748b;">تاريخ التصدير: ${new Date().toLocaleString('ar-EG')} · عدد المنتجات: ${products.length} · الطلبات: ${orders.length} · المحادثات: ${inquiries.length}</p>
  <h2>المنتجات والأسعار</h2>
  <div class="grid">${prodCards}</div>
  ${orders.length > 0 ? `<h2>سجل الطلبات</h2><table><thead><tr><th>العميل</th><th>الهاتف</th><th>المنتجات</th><th>الإجمالي</th><th>الحالة</th></tr></thead><tbody>${orderRows}</tbody></table>` : ''}
  ${inquiries.length > 0 ? `<h2>سجل استفسارات ومحادثات العملاء</h2><table><thead><tr><th>العميل / القناة</th><th>الرسالة</th><th>الرد</th></tr></thead><tbody>${chatRows}</tbody></table>` : ''}
</body>
</html>`;
  };

  const handlePrintArabicPdf = () => {
    const html = buildStandaloneStoreHtml();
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
      setNotice({ type: 'err', text: 'تعذر فتح نافذة الطباعة لملف PDF.' });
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
        window.setTimeout(() => iframe.remove(), 2000);
      }
    }, 300);
  };

  const collectChatsArchive = async () => {
    const aiChats: Array<{
      id: string;
      title: string;
      provider: string;
      messages: Array<{ role: string; text: string; createdAtMs: number }>;
    }> = [];

    if (googleUser) {
      try {
        const convs = await fetchUserConversations(googleUser.uid);
        for (const conv of convs.slice(0, 20)) {
          const msgs = await fetchConversationMessages(googleUser.uid, conv.id);
          aiChats.push({
            id: conv.id,
            title: conv.title,
            provider: conv.provider,
            messages: msgs.map((m) => ({
              role: m.role,
              text: m.text,
              createdAtMs: m.createdAtMs,
            })),
          });
        }
      } catch {
        // Non-fatal if Firestore offline
      }
    }

    const lines: string[] = [
      `=== أرشيف محادثات ${storeProfile.storeName} ===`,
      `تاريخ التصدير: ${new Date().toLocaleString('ar-EG')}`,
      '',
      `--- استفسارات واتساب وفيسبوك (${inquiries.length}) ---`,
    ];
    for (const inq of inquiries) {
      lines.push(
        `[${inq.channel}] ${inq.customerName} (${new Date(inq.createdAtMs).toLocaleString('ar-EG')}):`,
        `  العميل: ${inq.customerMessage}`,
        `  الرد: ${inq.aiReply}`,
        '',
      );
    }
    lines.push(`--- محادثات المساعد الذكي (${aiChats.length}) ---`);
    for (const ch of aiChats) {
      lines.push(`## ${ch.title} (${ch.provider})`);
      for (const m of ch.messages) {
        lines.push(`  [${m.role === 'assistant' ? 'المساعد' : 'المستخدم'}]: ${m.text}`);
      }
      lines.push('');
    }

    return {
      jsonText: JSON.stringify({ exportedAt: new Date().toISOString(), inquiries, aiChats }, null, 2),
      plainText: lines.join('\n'),
    };
  };

  const handleExportChats = async (format: 'txt' | 'json', toDrive: boolean) => {
    setNotice(null);
    const { jsonText, plainText } = await collectChatsArchive();
    const content = format === 'json' ? jsonText : plainText;
    const mime = format === 'json' ? 'application/json' : 'text/plain';
    const fileName = `eissa-chats-${new Date().toISOString().slice(0, 10)}.${format}`;
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    if (toDrive) {
      await uploadToDriveWithFeedback(fileName, blob, mime);
    } else {
      triggerBlobDownload(blob, fileName);
      setNotice({ type: 'ok', text: `تم تنزيل ملف المحادثات (${fileName}).` });
    }
  };

  const handleUploadAllImagesToDrive = async () => {
    if (storedImages.length === 0) return;
    const token = await ensureDriveToken();
    if (!token) return;
    setDriveBusy(true);
    setNotice(null);
    let uploaded = 0;
    try {
      const folderId = await ensureAppDriveFolder(token);
      for (const img of storedImages) {
        try {
          const { blob, ext, mime } = await sourceToBlob(img.src);
          const safeName = `${img.label.replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, '_').slice(0, 32)}_${img.id}.${ext}`;
          await uploadBlobToDrive({
            accessToken: token,
            fileName: safeName,
            blob,
            mimeType: mime,
            folderId,
          });
          uploaded++;
        } catch (imgErr) {
          const driveErr = imgErr as DriveApiError | undefined;
          if (driveErr?.status === 401 || driveErr?.isInsufficientScope) {
            throw imgErr;
          }
          // continue remaining images on single-image read failure
        }
      }
      await refreshDriveFiles(token);
      setNotice({
        type: 'ok',
        text: `تم رفع ${uploaded} من أصل ${storedImages.length} صورة إلى Google Drive بنجاح.`,
      });
    } catch (err) {
      handleDriveAuthFailure(err, 'تعذر رفع الصور إلى Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleUploadCustomFilesToDrive = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const token = await ensureDriveToken();
    if (!token) return;
    setDriveBusy(true);
    setNotice(null);
    let uploaded = 0;
    try {
      const folderId = await ensureAppDriveFolder(token);
      for (const file of files) {
        await uploadBlobToDrive({
          accessToken: token,
          fileName: file.name,
          blob: file,
          mimeType: file.type || 'application/octet-stream',
          folderId,
        });
        uploaded++;
      }
      await refreshDriveFiles(token);
      setNotice({
        type: 'ok',
        text: `تم رفع ${uploaded} ملف إلى مجلد Eissa_Aly_Store_Backups في Google Drive.`,
      });
    } catch (err) {
      handleDriveAuthFailure(err, 'تعذر رفع الملفات إلى Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDownloadDriveFile = async (file: DriveFileItem) => {
    if (!driveToken) return;
    setDriveBusy(true);
    try {
      const blob = await downloadDriveFile(driveToken, file.id);
      triggerBlobDownload(blob, file.name);
    } catch (err) {
      handleDriveAuthFailure(err, 'تعذر تنزيل الملف من Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleConfirmDeleteDriveFile = async () => {
    if (!pendingDeleteFile || !driveToken) return;
    setDriveBusy(true);
    try {
      await deleteDriveFile(driveToken, pendingDeleteFile.id);
      setDriveFiles((prev) => prev.filter((f) => f.id !== pendingDeleteFile.id));
      setNotice({
        type: 'ok',
        text: `تم حذف الملف "${pendingDeleteFile.name}" من Google Drive.`,
      });
      setPendingDeleteFile(null);
    } catch (err) {
      handleDriveAuthFailure(err, 'تعذر حذف الملف من Google Drive.');
    } finally {
      setDriveBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Section A: Complete Tokens & API Keys Export / Restore */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              <h3 className="text-base font-bold">تنزيل ملف كامل بالتوكينات ومفاتيح API</h3>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
              محمي بتحقق كلمة مرور الأدمن
            </span>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            يمكنك تنزيل نسخة مشفرة (<span className="font-mono">.eissa-vault.json</span>) أو تأكيد كلمة مرور
            الأدمن لتنزيل ملف <span className="font-mono">.env</span> و<span className="font-mono">.json</span>{' '}
            كامل يضم جميع التوكينات ومفاتيح الذكاء وقواعد Supabase والمتغيرات وحقولها الإضافية، أو رفعه
            مباشرة إلى Google Drive.
          </p>

          {/* Encrypted Vault Export & File Restore */}
          <div className="p-3.5 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-teal-600" />
                النسخة المشفرة (AES-256-GCM) والاستعادة
              </div>
              <div className="text-[11px] text-slate-500">
                آمنة للمشاركة السحابية ويمكن استعادتها بنقرة واحدة في أي وقت
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownloadEncryptedVault(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل المشفر
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={() => handleDownloadEncryptedVault(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                <Cloud className="w-3.5 h-3.5" />
                حفظ المشفر في Drive
              </button>
              <button
                type="button"
                onClick={() => restoreFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-200/80 dark:bg-slate-800 hover:bg-stone-300 dark:hover:bg-slate-700 rounded-lg"
              >
                <Upload className="w-3.5 h-3.5" />
                استعادة من ملف (.env / .json)
              </button>
              <input
                ref={restoreFileInputRef}
                type="file"
                accept=".env,.json,.txt"
                onChange={handleRestoreVaultFile}
                className="hidden"
              />
            </div>
          </div>

          {/* Unlock Readable .env & .json Export */}
          {!unlockedBundle ? (
            <form
              onSubmit={handleUnlockFullBundle}
              className="p-4 border border-amber-300/70 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 rounded-xl space-y-3"
            >
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Unlock className="w-3.5 h-3.5 text-amber-600" />
                تصدير ملف التوكينات ومفاتيح API كامل مقروء (<span className="font-mono">.env</span> و<span className="font-mono">.json</span>)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <input
                    required
                    type={showUnlockPassword ? 'text' : 'password'}
                    dir="ltr"
                    value={unlockPassword}
                    onChange={(e) => setUnlockPassword(e.target.value)}
                    placeholder="أدخل كلمة مرور الأدمن للتأكيد"
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowUnlockPassword((p) => !p)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showUnlockPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showUnlockPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={unlockBusy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-teal-700 hover:opacity-90 disabled:opacity-50 rounded-lg"
                >
                  {unlockBusy ? 'جاري التحقق...' : 'فتح وتجهيز الملف الكامل'}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-4 border border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-xl space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  ملف التوكينات جاهز ({unlockedBundle.stats.aiKeys} AI · {unlockedBundle.stats.databases}{' '}
                  قواعد · {unlockedBundle.stats.customVariables} متغير · {unlockedBundle.stats.metaFields}{' '}
                  قنوات)
                </div>
                <button
                  type="button"
                  onClick={() => setUnlockedBundle(null)}
                  className="text-xs text-slate-500 hover:text-slate-700 inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  إغلاق
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    triggerBlobDownload(
                      new Blob([unlockedBundle.envText], { type: 'text/plain;charset=utf-8' }),
                      `eissa-tokens-${new Date().toISOString().slice(0, 10)}.env`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5 text-teal-600" />
                  تنزيل ملف .env كامل
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerBlobDownload(
                      new Blob([JSON.stringify(unlockedBundle.jsonBundle, null, 2)], {
                        type: 'application/json;charset=utf-8',
                      }),
                      `eissa-tokens-${new Date().toISOString().slice(0, 10)}.json`,
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
                >
                  <Download className="w-3.5 h-3.5 text-teal-600" />
                  تنزيل ملف .json كامل
                </button>
                <button
                  type="button"
                  disabled={driveBusy}
                  onClick={() =>
                    uploadToDriveWithFeedback(
                      `eissa-tokens-${new Date().toISOString().slice(0, 10)}.env`,
                      new Blob([unlockedBundle.envText], { type: 'text/plain;charset=utf-8' }),
                      'text/plain',
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  حفظ .env في Google Drive
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Google Drive Connection & Live File Manager */}
        <div className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              <h3 className="text-base font-bold">مدير ملفات Google Drive</h3>
            </div>
            {driveToken && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => refreshDriveFiles(driveToken)}
                  disabled={driveLoading}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${driveLoading ? 'animate-spin' : ''}`} />
                  تحديث
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearDriveAccessToken();
                    setDriveToken(null);
                    setDriveFiles([]);
                    ensureDriveToken();
                  }}
                  disabled={driveBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-lg"
                >
                  تبديل / إعادة الصلاحية
                </button>
              </div>
            )}
          </div>

          {!driveToken ? (
            <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                اربط حسابك في Google لمنح المتجر صلاحية إنشاء وقراءة وحفظ ملفات النسخ الاحتياطي والصور
                والإكسل وملفات PDF والمحادثات داخل مجلد خاص على Google Drive فقط (
                <span className="font-mono">Eissa_Aly_Store_Backups</span>).
              </p>
              <button
                type="button"
                onClick={() => ensureDriveToken()}
                disabled={driveBusy}
                className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs font-semibold bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-stone-300 dark:border-slate-700 hover:border-teal-600 rounded-xl shadow-sm transition-colors"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                {driveBusy ? 'جاري الربط بـ Google Drive...' : 'تسجيل الدخول والربط مع Google Drive'}
              </button>
              {onOpenFreeCloudTab && (
                <button
                  type="button"
                  onClick={onOpenFreeCloudTab}
                  className="w-full text-[11px] text-teal-700 dark:text-teal-400 hover:underline text-center"
                >
                  تصفح جميع مواقع الحفظ السحابي المجانية الأخرى (R2, MEGA, Supabase...) ←
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3 py-2 rounded-lg">
                <span className="text-emerald-800 dark:text-emerald-200 font-medium">
                  متصل بـ Google Drive {googleUser?.email ? `(${googleUser.email})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => driveUploadInputRef.current?.click()}
                  disabled={driveBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md"
                >
                  <Upload className="w-3 h-3" />
                  رفع أي ملف من جهازك
                </button>
                <input
                  ref={driveUploadInputRef}
                  type="file"
                  multiple
                  accept="image/*,video/*,.pdf,.xls,.xlsx,.csv,.html,.txt,.json,.doc,.docx"
                  onChange={handleUploadCustomFilesToDrive}
                  className="hidden"
                />
              </div>

              {driveLoading ? (
                <div className="p-4 text-center text-xs text-slate-500">جاري تحميل ملفات Google Drive...</div>
              ) : driveFiles.length === 0 ? (
                <div className="p-4 border border-dashed border-stone-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-500">
                  لا توجد ملفات محفوظة في مجلد المتجر على Google Drive حتى الآن. استخدم أزرار الحفظ بالأسفل لرفع ملفاتك.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {driveFiles.map((f) => (
                    <div
                      key={f.id}
                      className="p-2.5 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{f.name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {formatBytes(f.size)}
                          {f.modifiedTime
                            ? ` · ${new Date(f.modifiedTime).toLocaleDateString('ar-EG')}`
                            : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleDownloadDriveFile(f)}
                          disabled={driveBusy}
                          title="تنزيل"
                          className="p-1.5 text-slate-500 hover:text-teal-700 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {f.webViewLink && (
                          <a
                            href={f.webViewLink}
                            target="_blank"
                            rel="noreferrer"
                            title="فتح في Google Drive"
                            className="p-1.5 text-slate-500 hover:text-teal-700 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingDeleteFile(f)}
                          title="حذف من Drive"
                          className="p-1.5 text-slate-400 hover:text-rose-600 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section B: Export & Save All Store Info (Excel, PDF, Chats, Pages, Images, Custom Files) */}
      <section className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <h3 className="text-base font-bold">
              تنزيل وحفظ معلومات المتجر والملفات (إكسل · PDF · محادثات · صفحات · صور)
            </h3>
          </div>
          {onOpenFreeCloudTab && (
            <button
              type="button"
              onClick={onOpenFreeCloudTab}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              عرض مواقع الحفظ السحابي المجانية ←
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Excel / CSV */}
          <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                ملفات إكسل (Excel / CSV)
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                جدول متكامل للمنتجات ({products.length}) والطلبات ({orders.length}) والاستفسارات ({inquiries.length}).
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    buildExcelWorkbookBlob(),
                    `eissa-store-${new Date().toISOString().slice(0, 10)}.xls`,
                  )
                }
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل إكسل (.xls)
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    buildCsvBlob(),
                    `eissa-store-${new Date().toISOString().slice(0, 10)}.csv`,
                  )
                }
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل CSV عربي
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={() =>
                  uploadToDriveWithFeedback(
                    `eissa-store-${new Date().toISOString().slice(0, 10)}.xls`,
                    buildExcelWorkbookBlob(),
                    'application/vnd.ms-excel',
                  )
                }
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                <Cloud className="w-3.5 h-3.5" />
                حفظ في Google Drive
              </button>
            </div>
          </div>

          {/* Arabic PDF */}
          <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <FileText className="w-4 h-4 text-rose-600" />
                ملفات PDF وتقارير عربية
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                تقرير كتالوج عربي RTL جاهز للطباعة والحفظ كملف PDF أو رفعه مباشرة للسحابة.
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handlePrintArabicPdf}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تصدير وطباعة PDF
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={() =>
                  uploadToDriveWithFeedback(
                    `eissa-catalog-report-${new Date().toISOString().slice(0, 10)}.html`,
                    new Blob([buildStandaloneStoreHtml()], { type: 'text/html;charset=utf-8' }),
                    'text/html',
                  )
                }
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                <Cloud className="w-3.5 h-3.5" />
                حفظ التقرير في Drive
              </button>
            </div>
          </div>

          {/* Chats Archive */}
          <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                المحادثات والردود
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                يحفظ محادثات المساعد الذكي وردود واتساب وفيسبوك بصيغة نصية أو JSON منظمة.
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => handleExportChats('txt', false)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل نص (.txt)
              </button>
              <button
                type="button"
                onClick={() => handleExportChats('json', false)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل JSON
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={() => handleExportChats('txt', true)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                <Cloud className="w-3.5 h-3.5" />
                حفظ في Google Drive
              </button>
            </div>
          </div>

          {/* Standalone Web Page & Custom File Upload */}
          <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold">
                <FileCode2 className="w-4 h-4 text-amber-600" />
                صفحات وأي ملف خارجي
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                تنزيل صفحة كتالوج المتجر المستقلة (.html) أو رفع أي صورة/PDF/إكسل من جهازك للسحابة.
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() =>
                  triggerBlobDownload(
                    new Blob([buildStandaloneStoreHtml()], { type: 'text/html;charset=utf-8' }),
                    `eissa-store-page-${new Date().toISOString().slice(0, 10)}.html`,
                  )
                }
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                تنزيل صفحة المتجر (.html)
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={() => driveUploadInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                <Upload className="w-3.5 h-3.5" />
                رفع ملف من جهازك لـ Drive
              </button>
            </div>
          </div>
        </div>

        {/* Images Gallery Export / Upload */}
        <div className="pt-4 border-t border-stone-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              <ImageIcon className="w-4 h-4 text-teal-600" />
              صور المنتجات واستوديو الصور المحفوظة ({storedImages.length})
            </div>
            {storedImages.length > 0 && (
              <button
                type="button"
                disabled={driveBusy}
                onClick={handleUploadAllImagesToDrive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
              >
                <Cloud className="w-3.5 h-3.5" />
                رفع كل الصور إلى Google Drive
              </button>
            )}
          </div>

          {storedImages.length === 0 ? (
            <p className="text-xs text-slate-500">لا توجد صور محفوظة محلياً بعد.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
              {storedImages.map((img) => (
                <div
                  key={img.id}
                  className="bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-2 space-y-2"
                >
                  <img
                    src={img.src}
                    alt={img.label}
                    className="w-full h-24 object-cover rounded-lg bg-white dark:bg-slate-950"
                  />
                  <div className="text-[11px] font-medium truncate">{img.label}</div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={async () => {
                        const { blob, ext } = await sourceToBlob(img.src);
                        triggerBlobDownload(blob, `${img.id}.${ext}`);
                      }}
                      className="flex-1 py-1 text-[10px] bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded hover:border-teal-600"
                    >
                      تنزيل
                    </button>
                    <button
                      type="button"
                      disabled={driveBusy}
                      onClick={async () => {
                        const { blob, ext, mime } = await sourceToBlob(img.src);
                        await uploadToDriveWithFeedback(`${img.id}.${ext}`, blob, mime);
                      }}
                      className="flex-1 py-1 text-[10px] text-white bg-teal-700 hover:bg-teal-800 rounded disabled:opacity-50"
                    >
                      Drive
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Explicit React Delete Confirmation Modal for Google Drive Files */}
      {pendingDeleteFile && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
              تأكيد حذف الملف من Google Drive
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              هل أنت متأكد من حذف الملف{' '}
              <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                "{pendingDeleteFile.name}"
              </span>{' '}
              من مجلد المتجر على Google Drive؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteFile(null)}
                className="px-4 py-2 text-xs font-medium bg-stone-100 dark:bg-slate-800 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={driveBusy}
                onClick={handleConfirmDeleteDriveFile}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-lg"
              >
                {driveBusy ? 'جاري الحذف...' : 'حذف نهائياً من Drive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
