import React, { useMemo, useState } from 'react';
import {
  Cloud,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FolderArchive,
  HardDrive,
  Image as ImageIcon,
  Lock,
  ShieldCheck,
} from 'lucide-react';

type StorageCategory = 'all' | 'files' | 'media' | 'database' | 'backup';

interface FreeCloudProviderItem {
  id: string;
  name: string;
  category: Exclude<StorageCategory, 'all'>;
  freeQuota: string;
  bestFor: string;
  supportedFiles: string;
  securityNote: string;
  url: string;
  builtIn?: boolean;
}

const FREE_CLOUD_PROVIDERS: FreeCloudProviderItem[] = [
  {
    id: 'google-drive',
    name: 'Google Drive (مدمج مباشرة في التطبيق)',
    category: 'files',
    freeQuota: '15 جيجابايت مجاناً',
    bestFor: 'حفظ ملفات الإكسل، PDF، المحادثات، الصور، وصفحات المتجر والنسخ الاحتياطية بنقرة واحدة',
    supportedFiles: 'PDF · Excel (.xls/.csv) · صور · JSON · HTML · .env',
    securityNote: 'تطبيق بصلاحية drive.file المحدودة بمجلد المتجر فقط',
    url: 'https://drive.google.com',
    builtIn: true,
  },
  {
    id: 'cloudflare-r2',
    name: 'Cloudflare R2 Object Storage',
    category: 'backup',
    freeQuota: '10 جيجابايت مجاناً شهرياً + بدون رسوم سحب Egress',
    bestFor: 'استضافة صور المنتجات، ملفات PDF الثقيلة، ونسخ الخزنة المشفرة',
    supportedFiles: 'جميع صيغ الملفات (S3 API Compatible)',
    securityNote: 'تشفير تلقائي عند السكون + تكامل مثالي مع Cloudflare Workers',
    url: 'https://dash.cloudflare.com',
  },
  {
    id: 'supabase-storage',
    name: 'Supabase Storage (مدمج مع قواعد البيانات)',
    category: 'database',
    freeQuota: '1 جيجابايت ملفات + 500 ميجابايت Postgres مجاناً',
    bestFor: 'ربط صور المنتجات والفواتير والطلبات في مشروع واحد',
    supportedFiles: 'صور · PDF · CSV · جداول قواعد البيانات',
    securityNote: 'صلاحيات RLS ومفاتيح sb_secret_ لحماية الملفات الخاصة',
    url: 'https://supabase.com/dashboard',
  },
  {
    id: 'mega',
    name: 'MEGA Cloud Storage',
    category: 'backup',
    freeQuota: '20 جيجابايت مجاناً بتشفير كامل',
    bestFor: 'تخزين النسخ الاحتياطية الكبيرة (.eissa-vault.json) والأرشيفات والمحادثات',
    supportedFiles: 'جميع أنواع الملفات والمجلدات المضغوطة',
    securityNote: 'تشفير طرف لطرف (Zero-Knowledge Encryption)',
    url: 'https://mega.io',
  },
  {
    id: 'pcloud',
    name: 'pCloud',
    category: 'files',
    freeQuota: 'حتى 10 جيجابايت مجاناً',
    bestFor: 'حفظ مستندات المتجر، فواتير PDF، وجداول الإكسل مع روابط مشاركة مرنة',
    supportedFiles: 'مستندات · Excel · PDF · صور · ملفات نصية',
    securityNote: 'استضافة أوروبية/أمريكية متوافقة مع الخصوصية',
    url: 'https://www.pcloud.com',
  },
  {
    id: 'cloudinary',
    name: 'Cloudinary Media Cloud',
    category: 'media',
    freeQuota: '25 رصيد شهري مجاني (تخزين وضغط تلقائي)',
    bestFor: 'رفع صور المتجر ومنتجات الذكاء الاصطناعي وتحويلها لـ WebP سريع التصفح',
    supportedFiles: 'PNG · JPG · WebP · SVG · PDF · Video',
    securityNote: 'دعم توقيعات رفع آمنة وروابط HTTPS CDN فورية',
    url: 'https://cloudinary.com',
  },
  {
    id: 'backblaze-b2',
    name: 'Backblaze B2 Cloud',
    category: 'backup',
    freeQuota: '10 جيجابايت تخزين مجاني دائم',
    bestFor: 'أرشفة النسخ الاحتياطية للخزنة والمحادثات والملفات الكبيرة',
    supportedFiles: 'جميع الملفات بصيغة S3 القياسية',
    securityNote: 'دعم صلاحيات مفاتيح مقيدة ومشفرة لكل حاوية (Bucket)',
    url: 'https://www.backblaze.com/cloud-storage',
  },
  {
    id: 'github-private',
    name: 'GitHub Private Repositories',
    category: 'files',
    freeQuota: 'مستودعات خاصة مجانية غير محدودة',
    bestFor: 'حفظ صفحات المتجر (.html) وأكواد SQL والملفات النصية وتاريخ التعديلات',
    supportedFiles: 'HTML · JSON · CSV · SQL · نصوص ومحادثات',
    securityNote: 'تحذير: لا ترفع ملفات .env غير المشفرة؛ ارفع فقط .eissa-vault.json المشفر',
    url: 'https://github.com/new',
  },
  {
    id: 'firebase-storage',
    name: 'Firebase Cloud Storage / Firestore',
    category: 'database',
    freeQuota: 'طبقة Spark مجانية (5 GB Storage + 1 GB Firestore)',
    bestFor: 'المزامنة السحابية الفورية لبيانات المتجر والطلبات والمحادثات',
    supportedFiles: 'سجلات المتجر · المحادثات · الخزنة المشفرة',
    securityNote: 'محمي بقواعد Firestore Security Rules حسب هوية المستخدم',
    url: 'https://console.firebase.google.com',
  },
];

interface FreeCloudStorageTabProps {
  isAdmin: boolean;
  onOpenDriveHub?: () => void;
}

export function FreeCloudStorageTab({ isAdmin, onOpenDriveHub }: FreeCloudStorageTabProps) {
  const [category, setCategory] = useState<StorageCategory>('all');

  const filtered = useMemo(
    () =>
      category === 'all'
        ? FREE_CLOUD_PROVIDERS
        : FREE_CLOUD_PROVIDERS.filter((item) => item.category === category),
    [category],
  );

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-3xl">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            مواقع الحفظ السحابي المجانية للملفات والنسخ الاحتياطية
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            دليل منظم لأفضل الخدمات السحابية المجانية لحفظ صور متجرك، ملفات إكسل وPDF، المحادثات، صفحات الويب،
            والنسخ الاحتياطية المشفرة للتوكينات بدون أي تكلفة شهرية.
          </p>
        </div>

        {isAdmin && onOpenDriveHub && (
          <button
            type="button"
            onClick={onOpenDriveHub}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap"
          >
            <HardDrive className="w-4 h-4" />
            افتح الحفظ المباشر على Google Drive الآن
          </button>
        )}
      </div>

      {/* Category Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'all', label: 'كل المواقع (9)' },
            { id: 'files', label: 'مستندات وصفحات وإكسل' },
            { id: 'media', label: 'صور وميديا' },
            { id: 'database', label: 'قواعد بيانات ومزامنة' },
            { id: 'backup', label: 'نسخ احتياطية وتخزين سحابي' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategory(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              category === tab.id
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white dark:bg-[#161B22] text-slate-600 dark:text-slate-300 border-stone-200 dark:border-slate-800 hover:border-teal-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Provider Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((item) => (
          <article
            key={item.id}
            className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 ${
              item.builtIn
                ? 'bg-teal-50/40 dark:bg-teal-950/20 border-teal-600/50'
                : 'bg-white dark:bg-[#161B22] border-stone-200 dark:border-slate-800'
            }`}
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-stone-100 dark:bg-slate-900 text-teal-700 dark:text-teal-400">
                    {item.category === 'media' ? (
                      <ImageIcon className="w-4 h-4" />
                    ) : item.category === 'database' ? (
                      <Database className="w-4 h-4" />
                    ) : item.category === 'backup' ? (
                      <FolderArchive className="w-4 h-4" />
                    ) : (
                      <FileSpreadsheet className="w-4 h-4" />
                    )}
                  </div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">{item.name}</h2>
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                <Cloud className="w-3.5 h-3.5" />
                {item.freeQuota}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{item.bestFor}</p>

              <div className="text-[11px] text-slate-500 space-y-1 pt-2 border-t border-stone-200 dark:border-slate-800">
                <div>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">الملفات المدعومة: </span>
                  {item.supportedFiles}
                </div>
                <div className="flex items-start gap-1 text-slate-600 dark:text-slate-400">
                  <Lock className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />
                  <span>{item.securityNote}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              {item.builtIn && isAdmin && onOpenDriveHub && (
                <button
                  type="button"
                  onClick={onOpenDriveHub}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  فتح من الخزنة
                </button>
              )}
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                زيارة الموقع
              </a>
            </div>
          </article>
        ))}
      </div>

      {/* Security Reminder Box */}
      <div className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl flex items-start gap-3 text-xs text-slate-600 dark:text-slate-300">
        <ShieldCheck className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
        <div className="space-y-1 leading-relaxed">
          <div className="font-bold text-slate-900 dark:text-slate-100">
            نصيحة أمان مهمة عند حفظ التوكينات ومفاتيح الـ API على أي سحابة:
          </div>
          <div>
            عند رفع ملف التوكينات إلى خدمات عامة أو GitHub استخدم دائماً النسخة المشفرة{' '}
            <span className="font-mono">.eissa-vault.json</span>؛ واحتفظ بملف <span className="font-mono">.env</span>{' '}
            غير المشفر في مجلدك الخاص على Google Drive أو جهازك الآمن فقط.
          </div>
        </div>
      </div>
    </div>
  );
}
