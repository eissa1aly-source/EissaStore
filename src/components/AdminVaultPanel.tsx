import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Code2,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  Trash2,
  Variable,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_STORE_PROFILE,
  type CustomerInquiryItem,
  type ProductItem,
  type StoreOrderItem,
  type StoreProfileItem,
} from '../lib/firebase';
import { TokenInputWithPaste } from './TokenInputWithPaste';
import { BackupAndDriveHub } from './BackupAndDriveHub';
import { FREE_AI_CLIENT_PRESETS } from './QuickAiKeyPromptCard';

export type VaultAiProvider = 'gemini' | 'groq' | 'openai_compatible';
export type AiKeyStatus = 'healthy' | 'rate_limited' | 'error' | 'untested';
export type DbHealthStatus = 'active' | 'nearly_full' | 'full' | 'unreachable' | 'untested';
export type VaultVariableCategory = 'api' | 'token' | 'payment' | 'cloud' | 'channel' | 'other';

export interface PublicVaultExtraFieldView {
  id: string;
  key: string;
  maskedValue: string;
  isSecret: boolean;
}

export interface EditableExtraField {
  id: string;
  key: string;
  value: string;
  isSecret: boolean;
  showValue?: boolean;
  existingMasked?: string;
}

export interface PublicCustomVariableView {
  id: string;
  name: string;
  label: string;
  category: VaultVariableCategory;
  maskedValue: string;
  isSecret: boolean;
  notes?: string;
  extraFields: PublicVaultExtraFieldView[];
  updatedAt: number;
}

export interface SystemEnvVariableView {
  key: string;
  label: string;
  category: 'ai' | 'database' | 'channel' | 'security';
  configured: boolean;
  source: 'vault' | 'env' | 'none';
  maskedPreview: string;
}

export interface PublicMetaChannelsView {
  verifyTokenConfigured: boolean;
  maskedVerifyToken: string;
  whatsappTokenConfigured: boolean;
  maskedWhatsappToken: string;
  whatsappPhoneNumberId: string;
  facebookTokenConfigured: boolean;
  maskedFacebookToken: string;
  facebookPageId: string;
}

export interface PublicAiKeyView {
  id: string;
  label: string;
  provider: VaultAiProvider;
  baseUrl?: string;
  model?: string;
  maskedKey: string;
  enabled: boolean;
  priority: number;
  usageCount: number;
  lastStatus: AiKeyStatus;
  lastError?: string;
  lastCheckedAt?: number;
  source: 'env' | 'vault';
  extraFields?: PublicVaultExtraFieldView[];
}

export interface PublicDatabaseView {
  id: string;
  label: string;
  engine: 'firebase' | 'supabase';
  hostDisplay: string;
  maskedKey: string;
  capacityLimitMb: number;
  usedBytes: number;
  usedMb: number;
  usagePercent: number;
  recordCount: number;
  reachable: boolean | null;
  tablesReady: boolean | null;
  latencyMs: number | null;
  status: DbHealthStatus;
  priority: number;
  autoFailover: boolean;
  lastCheckedAt?: number;
  lastError?: string;
  source: 'env' | 'vault';
}

export interface VaultDbSyncStatus {
  synced: boolean;
  dbLabel?: string;
  tableMissing?: boolean;
  lastSyncedAt?: number;
  lastError?: string;
}

export interface AdminRevealPayload {
  revealedAt: string;
  dbSyncStatus?: VaultDbSyncStatus;
  aiKeys: Array<{
    id: string;
    label: string;
    provider: VaultAiProvider;
    model?: string;
    baseUrl?: string;
    apiKey: string;
    source: 'vault' | 'env';
    lastStatus: AiKeyStatus;
    extraFields: Array<{ id: string; key: string; value: string; isSecret: boolean }>;
  }>;
  databases: Array<{
    id: string;
    label: string;
    projectUrl: string;
    apiKey: string;
    source: 'vault' | 'env';
    status: DbHealthStatus;
  }>;
  customVariables: Array<{
    id: string;
    name: string;
    label: string;
    category: VaultVariableCategory;
    value: string;
    notes?: string;
    isSecret: boolean;
    extraFields: Array<{ id: string; key: string; value: string; isSecret: boolean }>;
  }>;
  metaChannels: Array<{
    key: string;
    label: string;
    value: string;
    source: 'vault' | 'env';
  }>;
  hostEnvSecrets: Array<{
    key: string;
    label: string;
    category: 'ai' | 'database' | 'channel' | 'security' | 'other';
    value: string;
  }>;
}

interface VaultStateResponse {
  aiKeys: PublicAiKeyView[];
  databases: PublicDatabaseView[];
  activeWriteTargetId: string | null;
  orderedDatabaseIds: string[];
  metaChannels?: PublicMetaChannelsView;
  customVariables?: PublicCustomVariableView[];
  systemVariables?: SystemEnvVariableView[];
  dbSyncStatus?: VaultDbSyncStatus;
  error?: string;
}

export type FreeModelStatus = 'working' | 'rate_limited' | 'failed' | 'untested' | 'no_key';

export interface FreeModelProbeItem {
  id: string;
  providerId: string;
  providerLabel: string;
  providerType: VaultAiProvider;
  title: string;
  kind: 'chat' | 'vision' | 'audio';
  freeTierNote: string;
  status: FreeModelStatus;
  latencyMs?: number;
  error?: string;
  isActiveOnKey: boolean;
  discoveredFromLiveApi?: boolean;
}

export interface FreeProviderSummaryItem {
  providerId: string;
  providerLabel: string;
  providerType: VaultAiProvider;
  baseUrl?: string;
  hasKey: boolean;
  activeKeyId?: string;
  activeKeyLabel?: string;
  activeModel?: string;
  liveListedCount?: number;
  models: FreeModelProbeItem[];
}

export interface FreeModelsCatalogResponse {
  probedAt: string;
  configuredKeyCount: number;
  providers: FreeProviderSummaryItem[];
  vaultState?: VaultStateResponse;
  error?: string;
}

interface AdminVaultPanelProps {
  adminToken: string | null;
  firebaseMetrics: {
    connected: boolean;
    usedBytes: number;
    recordCount: number;
  };
  onVaultChanged: () => Promise<void> | void;
  initialSectionTab?: 'variables' | 'reveal' | 'ai' | 'models' | 'databases' | 'diagnose' | 'backup';
  googleUser?: User | null;
  onConnectGoogleDrive?: () => Promise<string | null>;
  products?: ProductItem[];
  orders?: StoreOrderItem[];
  inquiries?: CustomerInquiryItem[];
  storeProfile?: StoreProfileItem;
  onOpenFreeCloudTab?: () => void;
  onAdminSessionInvalid?: () => void;
}

interface AiDiagnoseResult {
  diagnosis: string;
  fixSteps: string[];
  generatedCode: string;
  codeLanguage: string;
  suggestedAction: string;
  engine: string;
}

const VARIABLE_CATEGORY_LABELS: Record<VaultVariableCategory, string> = {
  api: 'مفتاح API خارجي',
  token: 'Token / مصادقة',
  payment: 'بوابة دفع',
  cloud: 'استضافة وسحابة',
  channel: 'قنوات وتواصل',
  other: 'متغير عام',
};

function ExtraFieldsEditor({
  fields,
  onChange,
  title = 'حقول إضافية داخل التوكين / الـ API (اختياري)',
}: {
  fields: EditableExtraField[];
  onChange: (next: EditableExtraField[]) => void;
  title?: string;
}) {
  const addField = () => {
    onChange([
      ...fields,
      {
        id: `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        key: '',
        value: '',
        isSecret: true,
        showValue: false,
      },
    ]);
  };

  const updateField = (id: string, patch: Partial<EditableExtraField>) => {
    onChange(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeField = (id: string) => {
    onChange(fields.filter((f) => f.id !== id));
  };

  return (
    <div className="p-3 bg-stone-50 dark:bg-slate-900/70 border border-stone-200 dark:border-slate-800 rounded-xl space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          <Layers className="w-3.5 h-3.5 text-teal-600" />
          {title}
        </span>
        <button
          type="button"
          onClick={addField}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-teal-700 dark:text-teal-300 bg-white dark:bg-slate-800 border border-teal-500/40 hover:border-teal-600 rounded-lg transition-colors"
        >
          <Plus className="w-3 h-3" />
          إضافة حقل إضافي
        </button>
      </div>

      {fields.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          يمكنك إضافة أي حقول فرعية إضافية مثل: <span className="font-mono">API_SECRET</span> أو{' '}
          <span className="font-mono">HMAC_KEY</span> أو <span className="font-mono">ORG_ID</span> أو{' '}
          <span className="font-mono">WEBHOOK_URL</span>.
        </p>
      ) : (
        <div className="space-y-2">
          {fields.map((fld) => (
            <div
              key={fld.id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white dark:bg-slate-950 p-2 rounded-lg border border-stone-200 dark:border-slate-800"
            >
              <input
                type="text"
                dir="ltr"
                value={fld.key}
                onChange={(e) => updateField(fld.id, { key: e.target.value })}
                placeholder="اسم الحقل (مثلاً API_SECRET)"
                className="sm:col-span-4 px-2.5 py-1.5 text-xs font-mono bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
              <div className="sm:col-span-5">
                <TokenInputWithPaste
                  value={fld.value}
                  onChangeValue={(val) => updateField(fld.id, { value: val })}
                  isSecret={fld.isSecret}
                  showSecret={Boolean(fld.showValue)}
                  onToggleSecret={
                    fld.isSecret
                      ? () => updateField(fld.id, { showValue: !fld.showValue })
                      : undefined
                  }
                  placeholder={
                    fld.existingMasked
                      ? `الحالي: ${fld.existingMasked} (اتركه فارغاً للإبقاء)`
                      : 'قيمة الحقل'
                  }
                  className="py-1.5 text-xs"
                  ariaLabel="قيمة الحقل الإضافي"
                />
              </div>
              <label className="sm:col-span-2 flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fld.isSecret}
                  onChange={(e) => updateField(fld.id, { isSecret: e.target.checked })}
                />
                سري
              </label>
              <button
                type="button"
                onClick={() => removeField(fld.id)}
                className="sm:col-span-1 justify-self-end p-1 text-slate-400 hover:text-rose-600"
                aria-label="حذف الحقل الإضافي"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const SUPABASE_SQL_SCRIPT = `-- نفّذ هذا الكود في Supabase > SQL Editor لإنشاء الجداول ومنح صلاحيات service_role وإصلاح خطأ 42501 / 403
create table if not exists public.store_products (
  id text primary key,
  owner_id text not null default 'store',
  name text not null,
  category text not null default 'عام',
  price numeric not null default 0,
  currency text not null default 'EGP',
  stock integer not null default 0,
  sku text not null default '',
  description text not null default '',
  has_local_image boolean not null default false,
  static_image_url text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.store_orders (
  id text primary key,
  owner_id text not null default 'store',
  customer_name text not null,
  customer_phone text not null,
  customer_address text not null,
  channel text not null default 'storefront',
  status text not null default 'new',
  total_amount numeric not null default 0,
  currency text not null default 'EGP',
  item_count integer not null default 1,
  items_summary text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.store_inquiries (
  id text primary key,
  owner_id text not null default 'store',
  channel text not null default 'whatsapp',
  customer_name text not null,
  customer_message text not null,
  ai_reply text not null,
  status text not null default 'replied',
  created_at timestamptz not null default now()
);

-- جدول خزنة الأسرار والتوكينات المشفرة بـ AES-256-GCM (للأدمن فقط)
create table if not exists public.store_vault_state (
  id text primary key,
  encrypted_blob text not null default '',
  claimed_admin_json text not null default '',
  updated_at timestamptz not null default now()
);

-- دالة لحساب حجم قاعدة البيانات الفعلي بدقة بالبايت
create or replace function public.get_store_db_size()
returns bigint
language sql
security definer
as $$
  select pg_database_size(current_database())::bigint;
$$;

-- منح الصلاحيات المطلوبة لحل خطأ (42501 / 403)
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on table public.store_products to service_role;
grant all privileges on table public.store_orders to service_role;
grant all privileges on table public.store_inquiries to service_role;
grant all privileges on table public.store_vault_state to service_role;
grant select on table public.store_products to anon, authenticated;
grant execute on function public.get_store_db_size() to service_role;
alter default privileges in schema public grant all on tables to service_role;
notify pgrst, 'reload schema';`;

const AI_STATUS_META: Record<AiKeyStatus, { label: string; tone: string }> = {
  healthy: { label: 'يعمل بكفاءة', tone: 'text-emerald-700 dark:text-emerald-400' },
  rate_limited: { label: 'مضغوط (ينتقل للاحتياطي)', tone: 'text-amber-700 dark:text-amber-400' },
  error: { label: 'تعذر الاتصال', tone: 'text-rose-700 dark:text-rose-400' },
  untested: { label: 'لم يُفحص بعد', tone: 'text-slate-500 dark:text-slate-400' },
};

const DB_STATUS_META: Record<DbHealthStatus, { label: string; tone: string; bar: string }> = {
  active: {
    label: 'متاح ومستقر',
    tone: 'text-emerald-700 dark:text-emerald-400',
    bar: 'bg-teal-600',
  },
  nearly_full: {
    label: 'قارب على الامتلاء',
    tone: 'text-amber-700 dark:text-amber-400',
    bar: 'bg-amber-500',
  },
  full: {
    label: 'ممتلئ (تحويل تلقائي)',
    tone: 'text-rose-700 dark:text-rose-400',
    bar: 'bg-rose-600',
  },
  unreachable: {
    label: 'غير متاح حالياً',
    tone: 'text-rose-700 dark:text-rose-400',
    bar: 'bg-rose-600',
  },
  untested: {
    label: 'في انتظار الفحص',
    tone: 'text-slate-500 dark:text-slate-400',
    bar: 'bg-slate-400',
  },
};

export function AdminVaultPanel({
  adminToken,
  firebaseMetrics,
  onVaultChanged,
  initialSectionTab = 'variables',
  googleUser = null,
  onConnectGoogleDrive,
  products = [],
  orders = [],
  inquiries = [],
  storeProfile = DEFAULT_STORE_PROFILE,
  onOpenFreeCloudTab,
  onAdminSessionInvalid,
}: AdminVaultPanelProps) {
  const [aiKeys, setAiKeys] = useState<PublicAiKeyView[]>([]);
  const [databases, setDatabases] = useState<PublicDatabaseView[]>([]);
  const [customVariables, setCustomVariables] = useState<PublicCustomVariableView[]>([]);
  const [systemVariables, setSystemVariables] = useState<SystemEnvVariableView[]>([]);
  const [metaChannels, setMetaChannels] = useState<PublicMetaChannelsView | null>(null);
  const [activeWriteTargetId, setActiveWriteTargetId] = useState<string | null>(null);
  const [dbSyncStatus, setDbSyncStatus] = useState<VaultDbSyncStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [sectionTab, setSectionTab] = useState<
    'variables' | 'reveal' | 'ai' | 'models' | 'databases' | 'diagnose' | 'backup'
  >(initialSectionTab);

  // Free AI Models Explorer & Live Prober State
  const [freeModelsReport, setFreeModelsReport] = useState<FreeModelsCatalogResponse | null>(null);
  const [freeModelsLoading, setFreeModelsLoading] = useState(false);
  const [probingProviderId, setProbingProviderId] = useState<string | null>(null);
  const [overrideSystemKey, setOverrideSystemKey] = useState<string | null>(null);
  const [overrideSystemVal, setOverrideSystemVal] = useState('');
  const [showOverrideSystemVal, setShowOverrideSystemVal] = useState(false);

  // Reveal Secrets Page State (Admin Only)
  const [revealData, setRevealData] = useState<AdminRevealPayload | null>(null);
  const [revealLoading, setRevealLoading] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [revealAll, setRevealAll] = useState(false);
  const [revealSearch, setRevealSearch] = useState('');
  const [copiedRevealId, setCopiedRevealId] = useState<string | null>(null);

  // Smart Multi-line .env Paste Importer
  const [bulkEnvOpen, setBulkEnvOpen] = useState(false);
  const [bulkEnvText, setBulkEnvText] = useState('');

  useEffect(() => {
    setSectionTab(initialSectionTab);
  }, [initialSectionTab]);

  // Add AI Key Form
  const [keyLabel, setKeyLabel] = useState('');
  const [keyProvider, setKeyProvider] = useState<VaultAiProvider>('groq');
  const [keySecret, setKeySecret] = useState('');
  const [showKeySecret, setShowKeySecret] = useState(false);
  const [keyBaseUrl, setKeyBaseUrl] = useState('');
  const [keyModel, setKeyModel] = useState('');
  const [keyPriority, setKeyPriority] = useState(10);
  const [keyExtraFields, setKeyExtraFields] = useState<EditableExtraField[]>([]);

  // Custom Variables & Tokens Form
  const [varName, setVarName] = useState('');
  const [varLabel, setVarLabel] = useState('');
  const [varCategory, setVarCategory] = useState<VaultVariableCategory>('token');
  const [varValue, setVarValue] = useState('');
  const [showVarValue, setShowVarValue] = useState(false);
  const [varIsSecret, setVarIsSecret] = useState(true);
  const [varNotes, setVarNotes] = useState('');
  const [varExtraFields, setVarExtraFields] = useState<EditableExtraField[]>([]);

  // Edit Custom Variable State
  const [editingVarId, setEditingVarId] = useState<string | null>(null);
  const [editVarName, setEditVarName] = useState('');
  const [editVarLabel, setEditVarLabel] = useState('');
  const [editVarCategory, setEditVarCategory] = useState<VaultVariableCategory>('token');
  const [editVarValue, setEditVarValue] = useState('');
  const [showEditVarValue, setShowEditVarValue] = useState(false);
  const [editVarIsSecret, setEditVarIsSecret] = useState(true);
  const [editVarNotes, setEditVarNotes] = useState('');
  const [editVarExtraFields, setEditVarExtraFields] = useState<EditableExtraField[]>([]);

  // Quick Meta Tokens Editor inside Variables Page
  const [metaVerifyEdit, setMetaVerifyEdit] = useState('');
  const [showMetaVerifyEdit, setShowMetaVerifyEdit] = useState(false);
  const [waTokenEdit, setWaTokenEdit] = useState('');
  const [showWaTokenEdit, setShowWaTokenEdit] = useState(false);
  const [waPhoneIdEdit, setWaPhoneIdEdit] = useState('');
  const [fbTokenEdit, setFbTokenEdit] = useState('');
  const [showFbTokenEdit, setShowFbTokenEdit] = useState(false);
  const [fbPageIdEdit, setFbPageIdEdit] = useState('');

  // Add Supabase DB Form
  const [dbLabel, setDbLabel] = useState('');
  const [dbUrl, setDbUrl] = useState('');
  const [dbApiKey, setDbApiKey] = useState('');
  const [showDbApiKey, setShowDbApiKey] = useState(false);
  const [dbCapacityMb, setDbCapacityMb] = useState(500);
  const [dbPriority, setDbPriority] = useState(10);
  const [dbAutoFailover, setDbAutoFailover] = useState(true);

  // Collapsible SQL Guide
  const [sqlOpen, setSqlOpen] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);

  // Inline Edit Database State
  const [editingDbId, setEditingDbId] = useState<string | null>(null);
  const [editDbLabel, setEditDbLabel] = useState('');
  const [editDbUrl, setEditDbUrl] = useState('');
  const [editDbKey, setEditDbKey] = useState('');
  const [showEditDbKey, setShowEditDbKey] = useState(false);
  const [editDbCapacity, setEditDbCapacity] = useState(500);
  const [editDbPriority, setEditDbPriority] = useState(1);
  const [editDbAutoFailover, setEditDbAutoFailover] = useState(true);

  // Inline Edit AI Key State
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editKeyLabel, setEditKeyLabel] = useState('');
  const [editKeyProvider, setEditKeyProvider] = useState<VaultAiProvider>('groq');
  const [editKeySecret, setEditKeySecret] = useState('');
  const [showEditKeySecret, setShowEditKeySecret] = useState(false);
  const [editKeyBaseUrl, setEditKeyBaseUrl] = useState('');
  const [editKeyModel, setEditKeyModel] = useState('');
  const [editKeyPriority, setEditKeyPriority] = useState(1);
  const [editKeyExtraFields, setEditKeyExtraFields] = useState<EditableExtraField[]>([]);

  // AI Error Specialist & Code Generator State
  const [diagContextType, setDiagContextType] = useState<'supabase' | 'ai_key' | 'general'>('supabase');
  const [diagTargetLabel, setDiagTargetLabel] = useState('');
  const [diagErrorText, setDiagErrorText] = useState('');
  const [diagTaskPrompt, setDiagTaskPrompt] = useState('');
  const [diagResult, setDiagResult] = useState<AiDiagnoseResult | null>(null);
  const [diagCopied, setDiagCopied] = useState(false);

  // Direct .env Export State
  const [templateCopied, setTemplateCopied] = useState(false);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken || ''}`,
    }),
    [adminToken],
  );

  const triggerEnvDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const buildEmptyEnvTemplateText = (): string => {
    const fallbackSystemVars: SystemEnvVariableView[] = [
      { key: 'GEMINI_API_KEY', label: 'مفتاح Google Gemini للذكاء والصور', category: 'ai', configured: false, source: 'none', maskedPreview: '' },
      { key: 'GROQ_API_KEY', label: 'مفتاح Groq للرد السريع والصوت', category: 'ai', configured: false, source: 'none', maskedPreview: '' },
      { key: 'SUPABASE_URL', label: 'رابط مشروع Supabase الأساسي', category: 'database', configured: false, source: 'none', maskedPreview: '' },
      { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'مفتاح صلاحية Supabase السري (sb_secret_ / service_role)', category: 'database', configured: false, source: 'none', maskedPreview: '' },
      { key: 'META_VERIFY_TOKEN', label: 'توكن التحقق من Webhook فيسبوك وواتساب', category: 'channel', configured: false, source: 'none', maskedPreview: '' },
      { key: 'WHATSAPP_ACCESS_TOKEN', label: 'توكن WhatsApp Cloud API للإرسال الآلي', category: 'channel', configured: false, source: 'none', maskedPreview: '' },
      { key: 'WHATSAPP_PHONE_NUMBER_ID', label: 'معرّف رقم واتساب للأعمال (Phone Number ID)', category: 'channel', configured: false, source: 'none', maskedPreview: '' },
      { key: 'FACEBOOK_PAGE_ACCESS_TOKEN', label: 'توكن صفحة فيسبوك للرد التلقائي', category: 'channel', configured: false, source: 'none', maskedPreview: '' },
      { key: 'FACEBOOK_PAGE_ID', label: 'معرّف صفحة فيسبوك الرقمي', category: 'channel', configured: false, source: 'none', maskedPreview: '' },
      { key: 'ADMIN_PASSWORD', label: 'كلمة مرور لوحة تحكم الأدمن', category: 'security', configured: false, source: 'none', maskedPreview: '' },
      { key: 'VAULT_MASTER_KEY', label: 'مفتاح التشفير الرئيسي للخزنة (AES-256-GCM)', category: 'security', configured: false, source: 'none', maskedPreview: '' },
      { key: 'SESSION_SECRET', label: 'مفتاح توقيع جلسات الأدمن', category: 'security', configured: false, source: 'none', maskedPreview: '' },
    ];
    const rows = systemVariables.length > 0 ? systemVariables : fallbackSystemVars;
    const lines: string[] = [
      '# ===================================================================',
      '# متجر عيسى علي (Eissa Aly) - قالب المتغيرات الفارغ (.env)',
      `# Generated At: ${new Date().toISOString()}`,
      '# ===================================================================',
      '',
    ];
    for (const sv of rows) {
      lines.push(`# ${sv.label}`);
      lines.push(`${sv.key}=`);
    }
    for (const cv of customVariables) {
      lines.push(`# ${cv.label} [${cv.category}]`);
      lines.push(`${cv.name}=`);
      for (const fld of cv.extraFields || []) {
        const cleanSub = fld.key.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_') || 'EXTRA';
        lines.push(`${cv.name}__${cleanSub}=`);
      }
    }
    lines.push('');
    return lines.join('\n');
  };

  const fetchExportEnvFromServer = async (): Promise<{
    envText: string;
    totalSavedCount: number;
  }> => {
    if (!adminToken) {
      throw new Error('يرجى تسجيل دخول الأدمن أولاً لتنزيل ملف المتغيرات بالقيم.');
    }
    const res = await fetch('/api/admin/vault/export-env', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const data = (await res.json()) as {
      envText?: string;
      stats?: { aiKeys?: number; databases?: number; customVariables?: number; metaFields?: number };
      error?: string;
    };
    if (res.status === 401) {
      onAdminSessionInvalid?.();
      throw new Error('SESSION_REAUTH');
    }
    if (!res.ok || !data.envText) {
      throw new Error(data.error || 'تعذر تجهيز ملف المتغيرات من الخادم.');
    }
    const s = data.stats || {};
    const totalSavedCount =
      (s.aiKeys || 0) + (s.databases || 0) + (s.customVariables || 0) + (s.metaFields || 0);
    return { envText: data.envText, totalSavedCount };
  };

  const handleDownloadEnvWithValues = async () => {
    if (busyAction) return;
    setBusyAction('export-env');
    setFeedback(null);
    try {
      const { envText, totalSavedCount } = await fetchExportEnvFromServer();
      const dateStamp = new Date().toISOString().slice(0, 10);
      triggerEnvDownload(`eissa-aly-store-variables-${dateStamp}.env`, envText);
      setFeedback({
        type: 'ok',
        text:
          totalSavedCount > 0
            ? `تم تنزيل ملف المتغيرات (.env) متضمناً ${totalSavedCount} عنصر بقيمه المحفوظة في الخزنة.`
            : 'تم تنزيل ملف (.env). لا توجد مفاتيح مضافة في الخزنة بعد — أضف مفاتيحك أو الصقها أدناه ليتم تنزيلها بقيمها الكاملة (الأسرار المضبوطة في الاستضافة تبقى محمية على الخادم).',
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'SESSION_REAUTH') return;
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تنزيل ملف المتغيرات.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyEnvWithValues = async () => {
    if (busyAction) return;
    setBusyAction('copy-env');
    setFeedback(null);
    try {
      const { envText, totalSavedCount } = await fetchExportEnvFromServer();
      await navigator.clipboard.writeText(envText);
      setTemplateCopied(true);
      setTimeout(() => setTemplateCopied(false), 2000);
      setFeedback({
        type: 'ok',
        text:
          totalSavedCount > 0
            ? `تم نسخ ملف المتغيرات (.env) متضمناً ${totalSavedCount} عنصر بقيمه إلى الحافظة.`
            : 'تم نسخ ملف المتغيرات إلى الحافظة.',
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'SESSION_REAUTH') return;
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر نسخ المتغيرات إلى الحافظة.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadEmptyTemplate = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerEnvDownload(`eissa-aly-store-template-${dateStamp}.env`, buildEmptyEnvTemplateText());
    setFeedback({
      type: 'ok',
      text: 'تم تنزيل القالب الفارغ للمتغيرات (.env) بدون قيم.',
    });
  };

  const applyState = useCallback((data: VaultStateResponse) => {
    setAiKeys(Array.isArray(data.aiKeys) ? data.aiKeys : []);
    setDatabases(Array.isArray(data.databases) ? data.databases : []);
    setCustomVariables(Array.isArray(data.customVariables) ? data.customVariables : []);
    setSystemVariables(Array.isArray(data.systemVariables) ? data.systemVariables : []);
    if (data.metaChannels) {
      setMetaChannels(data.metaChannels);
      setWaPhoneIdEdit((p) => p || data.metaChannels?.whatsappPhoneNumberId || '');
      setFbPageIdEdit((p) => p || data.metaChannels?.facebookPageId || '');
    }
    if (data.dbSyncStatus) {
      setDbSyncStatus(data.dbSyncStatus);
    }
    setActiveWriteTargetId(data.activeWriteTargetId || null);
  }, []);

  const fetchVaultState = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/vault', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر تحميل إعدادات الخزنة.');
      applyState(data);
      setFeedback((prev) => (prev?.type === 'err' ? null : prev));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل إعدادات المفاتيح وقواعد البيانات.',
      });
    } finally {
      setLoading(false);
    }
  }, [adminToken, applyState, onAdminSessionInvalid]);

  const fetchRevealSecrets = useCallback(async () => {
    if (!adminToken) return;
    setRevealLoading(true);
    try {
      const res = await fetch('/api/admin/vault/reveal', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as AdminRevealPayload & { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر قراءة التوكينات والأسرار.');
      setRevealData(data);
      if (data.dbSyncStatus) setDbSyncStatus(data.dbSyncStatus);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر قراءة التوكينات والأسرار.',
      });
    } finally {
      setRevealLoading(false);
    }
  }, [adminToken, onAdminSessionInvalid]);

  const handleSyncVaultToDb = async () => {
    if (!adminToken || busyAction) return;
    setBusyAction('sync-db');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/sync-db', {
        method: 'POST',
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر مزامنة الخزنة مع قاعدة البيانات.');
      applyState(data);
      const st = data.dbSyncStatus;
      if (st?.synced) {
        setFeedback({
          type: 'ok',
          text: `تم حفظ وتشفير كافة التوكينات والأسرار داخل قاعدة البيانات (${st.dbLabel || 'Supabase'}) بنجاح.`,
        });
      } else if (st?.tableMissing) {
        setSectionTab('databases');
        setSqlOpen(true);
        setFeedback({
          type: 'err',
          text: st.lastError || 'يرجى تشغيل كود SQL المحدّث في Supabase لإنشاء جدول store_vault_state.',
        });
      } else {
        setFeedback({
          type: 'err',
          text: st?.lastError || 'أضف قاعدة بيانات Supabase أولاً ليتم حفظ الأسرار بداخلها.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر مزامنة الخزنة مع القاعدة.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const fetchFreeModels = useCallback(async () => {
    if (!adminToken) return;
    setFreeModelsLoading(true);
    try {
      const res = await fetch('/api/admin/vault/free-models', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as FreeModelsCatalogResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر تحميل قائمة النماذج المجانية.');
      setFreeModelsReport(data);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل قائمة النماذج المجانية.',
      });
    } finally {
      setFreeModelsLoading(false);
    }
  }, [adminToken, onAdminSessionInvalid]);

  const handleProbeFreeModels = async (providerId?: string) => {
    if (!adminToken || probingProviderId) return;
    setProbingProviderId(providerId || '__ALL__');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/free-models/probe', {
        method: 'POST',
        cache: 'no-store',
        headers: authHeaders(),
        body: JSON.stringify(providerId ? { providerId } : {}),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as FreeModelsCatalogResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر فحص النماذج المجانية.');
      setFreeModelsReport(data);
      if (data.vaultState) applyState(data.vaultState);
      await onVaultChanged();

      const workingCount = data.providers
        .flatMap((p) => p.models)
        .filter((m) => m.status === 'working').length;
      setFeedback({
        type: workingCount > 0 ? 'ok' : 'err',
        text:
          workingCount > 0
            ? `اكتمل الفحص المباشر: تم التأكد من عمل ${workingCount} نموذج مجاني بكفاءة الآن.`
            : 'اكتمل الفحص — لم يستجب أي نموذج بنجاح حالياً؛ أضف أو حدّث مفتاح API مجاني ثم أعد الفحص.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر فحص النماذج المجانية.',
      });
    } finally {
      setProbingProviderId(null);
    }
  };

  const handleAdoptFreeModel = async (keyId: string, modelId: string, providerLabel: string) => {
    if (!adminToken || busyAction) return;
    setBusyAction(`adopt-model-${modelId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/ai-keys/${encodeURIComponent(keyId)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ model: modelId }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        testResult?: { ok: boolean; error?: string };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر اعتماد النموذج.');
      applyState(data);
      await fetchFreeModels();
      await onVaultChanged();
      setFeedback({
        type: data.testResult?.ok === false ? 'err' : 'ok',
        text:
          data.testResult?.ok === false
            ? `تم حفظ ${modelId}، لكن الفحص أرجع: ${data.testResult.error || 'تحقق من الحالة'}`
            : `تم اعتماد النموذج "${modelId}" افتراضياً لمزود ${providerLabel} وتفعيله في المساعد الذكي.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر اعتماد النموذج.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAutoRepairAllAiKeys = async () => {
    if (!adminToken || busyAction) return;
    setBusyAction('auto-repair-all');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/ai-keys/auto-repair-all', {
        method: 'POST',
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        repairSummary?: { total: number; fixedCount: number; failedCount: number };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر تشغيل الإصلاح التلقائي للمفاتيح.');
      applyState(data);
      await onVaultChanged();
      const s = data.repairSummary || { total: 0, fixedCount: 0, failedCount: 0 };
      setFeedback({
        type: s.fixedCount > 0 ? 'ok' : 'err',
        text:
          s.total === 0
            ? 'لا توجد مفاتيح مسجلة للإصلاح — أضف مفتاح Groq أو OpenRouter مجاني أولاً.'
            : s.fixedCount > 0
              ? `تم فحص وإصلاح ${s.fixedCount} من أصل ${s.total} مفتاح تلقائياً وضبطها على أفضل نموذج شغال.`
              : `لم ينجح أي مفتاح من ${s.total} (تأكد من صحة قيم المفاتيح أو استبدلها من الزر المجاور).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تشغيل الإصلاح التلقائي.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAutoRepairSingleKey = async (keyId: string) => {
    if (!adminToken || busyAction) return;
    setBusyAction(`repair-key-${keyId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/ai-keys/${encodeURIComponent(keyId)}/auto-repair`, {
        method: 'POST',
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        repairResult?: { ok: boolean; workingModel?: string; message?: string };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر إصلاح المفتاح.');
      applyState(data);
      await onVaultChanged();
      setFeedback({
        type: data.repairResult?.ok ? 'ok' : 'err',
        text: data.repairResult?.message || 'تم فحص المفتاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر إصلاح المفتاح.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSystemOverride = async (e: React.FormEvent, varKey: string) => {
    e.preventDefault();
    if (!adminToken || !overrideSystemVal.trim() || busyAction) return;
    setBusyAction(`override-${varKey}`);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/system-override', {
        method: 'POST',
        cache: 'no-store',
        headers: authHeaders(),
        body: JSON.stringify({ key: varKey, value: overrideSystemVal.trim() }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        testResult?: { ok: boolean; message?: string };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ القيمة الجديدة.');
      applyState(data);
      setOverrideSystemKey(null);
      setOverrideSystemVal('');
      setShowOverrideSystemVal(false);
      await onVaultChanged();
      setFeedback({
        type: data.testResult && !data.testResult.ok ? 'err' : 'ok',
        text: data.testResult
          ? data.testResult.ok
            ? `تم تحديث ${varKey} داخل المتجر وتجربته بنجاح بدون مغادرة الصفحة.`
            : `تم حفظ ${varKey}، لكن الفحص أرجع: ${data.testResult.message || 'تحقق من المفتاح'}`
          : `تم حفظ وتفعيل ${varKey} داخل الخزنة بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ القيمة الجديدة.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    fetchVaultState();
  }, [fetchVaultState]);

  useEffect(() => {
    if (sectionTab === 'reveal') {
      fetchRevealSecrets();
    }
    if (sectionTab === 'models') {
      fetchFreeModels();
    }
  }, [sectionTab, fetchRevealSecrets, fetchFreeModels]);

  const serializeExtraFieldsForApi = (list: EditableExtraField[]) =>
    list
      .filter((f) => f.key.trim().length > 0)
      .map((f) => ({
        id: f.id,
        key: f.key.trim(),
        value: f.value.trim(),
        isSecret: f.isSecret,
      }));

  const handleAddVariable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!varName.trim() || !varValue.trim() || busyAction) return;
    setBusyAction('add-var');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/variables', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          name: varName.trim(),
          label: varLabel.trim() || varName.trim(),
          category: varCategory,
          value: varValue.trim(),
          isSecret: varIsSecret,
          notes: varNotes.trim(),
          extraFields: serializeExtraFieldsForApi(varExtraFields),
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ المتغير أو التوكين.');
      applyState(data);
      setVarName('');
      setVarLabel('');
      setVarValue('');
      setShowVarValue(false);
      setVarNotes('');
      setVarExtraFields([]);
      await onVaultChanged();
      setFeedback({
        type: 'ok',
        text: 'تم تشفير وحفظ المتغير والتوكين وحقوله الإضافية في الخزنة بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل إضافة المتغير.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const openEditVar = (v: PublicCustomVariableView) => {
    setEditingVarId(v.id);
    setEditVarName(v.name);
    setEditVarLabel(v.label);
    setEditVarCategory(v.category);
    setEditVarValue('');
    setShowEditVarValue(false);
    setEditVarIsSecret(v.isSecret);
    setEditVarNotes(v.notes || '');
    setEditVarExtraFields(
      (v.extraFields || []).map((f) => ({
        id: f.id,
        key: f.key,
        value: f.isSecret ? '' : f.maskedValue,
        isSecret: f.isSecret,
        showValue: false,
        existingMasked: f.isSecret ? f.maskedValue : undefined,
      })),
    );
  };

  const handleSaveEditVar = async (e: React.FormEvent, varId: string) => {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction(`edit-var-${varId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/variables/${encodeURIComponent(varId)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          name: editVarName.trim(),
          label: editVarLabel.trim(),
          category: editVarCategory,
          ...(editVarValue.trim() ? { value: editVarValue.trim() } : {}),
          isSecret: editVarIsSecret,
          notes: editVarNotes.trim(),
          extraFields: serializeExtraFieldsForApi(editVarExtraFields),
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر تعديل المتغير.');
      applyState(data);
      setEditingVarId(null);
      setEditVarValue('');
      await onVaultChanged();
      setFeedback({ type: 'ok', text: 'تم تحديث المتغير وحقوله الإضافية بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تعديل المتغير.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteVariable = async (varId: string) => {
    if (busyAction) return;
    setBusyAction(`del-var-${varId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/variables/${encodeURIComponent(varId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر حذف المتغير.');
      applyState(data);
      await onVaultChanged();
      setFeedback({ type: 'ok', text: 'تمت إزالة المتغير من الخزنة.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف المتغير.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveQuickMetaTokens = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction('save-meta');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/meta-channels', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          metaVerifyToken: metaVerifyEdit.trim() || undefined,
          whatsappAccessToken: waTokenEdit.trim() || undefined,
          whatsappPhoneNumberId: waPhoneIdEdit.trim() || undefined,
          facebookPageAccessToken: fbTokenEdit.trim() || undefined,
          facebookPageId: fbPageIdEdit.trim() || undefined,
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as PublicMetaChannelsView & { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ توكينات Meta.');
      setMetaChannels(data);
      setMetaVerifyEdit('');
      setWaTokenEdit('');
      setFbTokenEdit('');
      await fetchVaultState();
      await onVaultChanged();
      setFeedback({ type: 'ok', text: 'تم حفظ توكينات واتساب وفيسبوك مشفرة على الخادم بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حفظ توكينات Meta.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkEnvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkEnvText.trim() || busyAction) return;
    const entries: Array<{ key: string; value: string }> = [];
    for (const rawLine of bulkEnvText.split(/\r?\n/)) {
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
      setFeedback({
        type: 'err',
        text: 'الصق أسطراً بصيغة KEY=VALUE (مثل GEMINI_API_KEY=AIza... أو TOKEN_NAME=xyz).',
      });
      return;
    }

    setBusyAction('bulk-import');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/bulk-import', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ entries }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        importedCount?: number;
        summary?: string[];
      };
      if (!res.ok) throw new Error(data.error || 'تعذر استيراد المتغيرات.');
      applyState(data);
      setBulkEnvText('');
      setBulkEnvOpen(false);
      await onVaultChanged();
      setFeedback({
        type: 'ok',
        text: `تم استيراد وحفظ ${data.importedCount || entries.length} توكن ومتغير دفعة واحدة بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل الاستيراد السريع.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keySecret.trim() || busyAction) return;
    setBusyAction('add-key');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/ai-keys', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          label: keyLabel.trim(),
          provider: keyProvider,
          apiKey: keySecret.trim(),
          baseUrl: keyProvider === 'openai_compatible' ? keyBaseUrl.trim() : undefined,
          model: keyModel.trim() || undefined,
          priority: Number(keyPriority) || 10,
          extraFields: serializeExtraFieldsForApi(keyExtraFields),
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        testResult?: { ok: boolean; status: AiKeyStatus; error?: string };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر إضافة المفتاح.');
      applyState(data);
      setKeyLabel('');
      setKeySecret('');
      setKeyBaseUrl('');
      setKeyModel('');
      setKeyExtraFields([]);
      setShowKeySecret(false);
      await onVaultChanged();
      setFeedback({
        type: data.testResult?.ok ? 'ok' : 'err',
        text: data.testResult?.ok
          ? 'تم حفظ وتشفير مفتاح الذكاء الاصطناعي والتحقق من اتصاله بنجاح.'
          : `تم حفظ المفتاح المشفر، لكن فحص الاتصال أرجع: ${data.testResult?.error || 'تأكد من صلاحية المفتاح'}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل إضافة مفتاح الذكاء الاصطناعي.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanAllAiKeys = async () => {
    if (busyAction || !adminToken) return;
    setBusyAction('scan-all-keys');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/ai-keys/scan-all', {
        method: 'POST',
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        scanSummary?: { total: number; working: number; failed: number };
        summary?: { total: number; working: number; failed: number };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر فحص جميع المفاتيح.');
      applyState(data);
      await onVaultChanged();
      const s = data.scanSummary || data.summary || { total: 0, working: 0, failed: 0 };
      setFeedback({
        type: s.working > 0 ? 'ok' : 'err',
        text:
          s.total === 0
            ? 'لم يتم العثور على أي مفاتيح AI في المتغيرات أو الخزنة. أضف أي مفتاح مجاني من النموذج المجاور.'
            : s.working > 0
              ? `تم فحص ${s.total} مفتاح في المتغيرات والخزنة: يعمل الآن ${s.working} مفتاح${
                  s.failed > 0 ? ` (${s.failed} متعطل أو انتهت حصته)` : ''
                }.`
              : `تم فحص ${s.total} مفتاح ولم يعمل أي منها حالياً (${s.failed} خطأ). أضف مفتاحاً مجانياً جديداً.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل فحص المفاتيح.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTestAiKey = async (id: string) => {
    if (busyAction) return;
    setBusyAction(`test-key-${id}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/ai-keys/${encodeURIComponent(id)}/test`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        testResult?: { ok: boolean; error?: string };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر فحص المفتاح.');
      applyState(data);
      await onVaultChanged();
      setFeedback({
        type: data.testResult?.ok ? 'ok' : 'err',
        text: data.testResult?.ok
          ? 'المفتاح متصل ويعمل بنجاح.'
          : data.testResult?.error || 'تعذر الاتصال بهذا المفتاح.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل فحص المفتاح.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAiKey = async (key: PublicAiKeyView) => {
    if (busyAction || key.source === 'env') return;
    setBusyAction(`toggle-key-${key.id}`);
    try {
      const res = await fetch(`/api/admin/vault/ai-keys/${encodeURIComponent(key.id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ enabled: !key.enabled }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر تحديث المفتاح.');
      applyState(data);
      await onVaultChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل التحديث.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteAiKey = async (id: string) => {
    if (busyAction) return;
    setBusyAction(`del-key-${id}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/ai-keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر حذف المفتاح.');
      applyState(data);
      await onVaultChanged();
      setFeedback({ type: 'ok', text: 'تمت إزالة المفتاح من الخزنة.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'تعذر حذف المفتاح.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddDatabase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbUrl.trim() || !dbApiKey.trim() || busyAction) return;
    setBusyAction('add-db');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/databases', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          label: dbLabel.trim(),
          projectUrl: dbUrl.trim(),
          apiKey: dbApiKey.trim(),
          capacityLimitMb: Number(dbCapacityMb) || 500,
          priority: Number(dbPriority) || 10,
          autoFailover: dbAutoFailover,
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر ربط قاعدة بيانات Supabase.');
      applyState(data);
      setDbLabel('');
      setDbUrl('');
      setDbApiKey('');
      setShowDbApiKey(false);
      await onVaultChanged();
      setFeedback({
        type: 'ok',
        text: 'تم تشفير بيانات قاعدة Supabase وإضافتها وفحص جاهزيتها بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل ربط قاعدة البيانات.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckDatabase = async (id: string) => {
    if (busyAction) return;
    setBusyAction(`check-db-${id}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/databases/${encodeURIComponent(id)}/check`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر فحص قاعدة البيانات.');
      applyState(data);
      await onVaultChanged();
      setFeedback({ type: 'ok', text: 'تم تحديث مؤشر الامتلاء وزمن الاستجابة لقاعدة البيانات.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر فحص قاعدة البيانات.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleShiftDbPriority = async (db: PublicDatabaseView, delta: number) => {
    if (busyAction || db.source === 'env') return;
    const nextPriority = Math.max(1, db.priority + delta);
    setBusyAction(`prio-db-${db.id}`);
    try {
      const res = await fetch(`/api/admin/vault/databases/${encodeURIComponent(db.id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ priority: nextPriority }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر تغيير الأولوية.');
      applyState(data);
      await onVaultChanged();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'فشل التحديث.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteDatabase = async (id: string) => {
    if (busyAction) return;
    setBusyAction(`del-db-${id}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/databases/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر حذف قاعدة البيانات.');
      applyState(data);
      await onVaultChanged();
      setFeedback({ type: 'ok', text: 'تمت إزالة قاعدة البيانات من القائمة.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر حذف قاعدة البيانات.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const openEditDb = (db: PublicDatabaseView) => {
    setEditingDbId(db.id);
    setEditDbLabel(db.label);
    setEditDbUrl(db.hostDisplay.startsWith('http') ? db.hostDisplay : `https://${db.hostDisplay}`);
    setEditDbKey('');
    setShowEditDbKey(false);
    setEditDbCapacity(db.capacityLimitMb);
    setEditDbPriority(db.priority);
    setEditDbAutoFailover(db.autoFailover);
  };

  const handleSaveEditDb = async (e: React.FormEvent, dbId: string) => {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction(`edit-db-${dbId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/databases/${encodeURIComponent(dbId)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          label: editDbLabel.trim(),
          projectUrl: editDbUrl.trim(),
          ...(editDbKey.trim() ? { apiKey: editDbKey.trim() } : {}),
          capacityLimitMb: Number(editDbCapacity) || 500,
          priority: Number(editDbPriority) || 1,
          autoFailover: editDbAutoFailover,
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse;
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ تعديلات قاعدة البيانات.');
      applyState(data);
      setEditingDbId(null);
      setEditDbKey('');
      await onVaultChanged();
      setFeedback({
        type: 'ok',
        text: 'تم تحديث بيانات ومفاتيح قاعدة البيانات وإعادة فحص الاتصال بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تعديل قاعدة البيانات.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const openEditAiKey = (k: PublicAiKeyView) => {
    setEditingKeyId(k.id);
    setEditKeyLabel(k.label);
    setEditKeyProvider(k.provider);
    setEditKeySecret('');
    setShowEditKeySecret(false);
    setEditKeyBaseUrl(k.baseUrl || '');
    setEditKeyModel(k.model || '');
    setEditKeyPriority(k.priority);
    setEditKeyExtraFields(
      (k.extraFields || []).map((f) => ({
        id: f.id,
        key: f.key,
        value: f.isSecret ? '' : f.maskedValue,
        isSecret: f.isSecret,
        showValue: false,
        existingMasked: f.isSecret ? f.maskedValue : undefined,
      })),
    );
  };

  const handleSaveEditAiKey = async (e: React.FormEvent, keyId: string) => {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction(`edit-key-${keyId}`);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/vault/ai-keys/${encodeURIComponent(keyId)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          label: editKeyLabel.trim(),
          provider: editKeyProvider,
          ...(editKeySecret.trim() ? { apiKey: editKeySecret.trim() } : {}),
          ...(editKeyProvider === 'openai_compatible' ? { baseUrl: editKeyBaseUrl.trim() } : {}),
          model: editKeyModel.trim(),
          priority: Number(editKeyPriority) || 1,
          extraFields: serializeExtraFieldsForApi(editKeyExtraFields),
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as VaultStateResponse & {
        testResult?: { ok: boolean; error?: string };
      };
      if (!res.ok) throw new Error(data.error || 'تعذر تعديل مفتاح الذكاء الاصطناعي.');
      applyState(data);
      setEditingKeyId(null);
      setEditKeySecret('');
      await onVaultChanged();
      setFeedback({
        type: data.testResult?.ok === false ? 'err' : 'ok',
        text:
          data.testResult?.ok === false
            ? `تم حفظ المفتاح، لكن فحص الاتصال أرجع: ${data.testResult.error || 'تحقق من المفتاح'}`
            : 'تم تحديث مفتاح الذكاء الاصطناعي وحقوله الإضافية بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تعديل مفتاح الذكاء الاصطناعي.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const runAiDiagnose = async (opts?: {
    contextType?: 'supabase' | 'ai_key' | 'general';
    targetLabel?: string;
    errorText?: string;
    taskPrompt?: string;
  }) => {
    if (busyAction) return;
    const nextContext = opts?.contextType ?? diagContextType;
    const nextLabel = opts?.targetLabel ?? diagTargetLabel;
    const nextErr = opts?.errorText ?? diagErrorText;
    const nextTask = opts?.taskPrompt ?? diagTaskPrompt;

    if (opts) {
      setDiagContextType(nextContext);
      setDiagTargetLabel(nextLabel);
      setDiagErrorText(nextErr);
      if (opts.taskPrompt !== undefined) setDiagTaskPrompt(opts.taskPrompt);
    }

    if (!nextErr.trim() && !nextTask.trim()) {
      setFeedback({ type: 'err', text: 'يرجى كتابة نص الخطأ أو وصف الكود المطلوب إنشاؤه.' });
      return;
    }

    setBusyAction('ai-diagnose');
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/vault/ai-diagnose', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          contextType: nextContext,
          targetLabel: nextLabel,
          errorText: nextErr,
          taskPrompt: nextTask,
        }),
      });
      if (res.status === 401) {
        onAdminSessionInvalid?.();
        return;
      }
      const data = (await res.json()) as AiDiagnoseResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر تشغيل المصلح الذكي.');
      setDiagResult(data);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل تحليل الخطأ بالذكاء الاصطناعي.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const isItemRevealed = (id: string) => Boolean(revealAll || revealedIds[id]);
  const toggleRevealItem = (id: string) =>
    setRevealedIds((prev) => ({ ...prev, [id]: !isItemRevealed(id) }));

  const copySecretText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedRevealId(id);
      window.setTimeout(() => setCopiedRevealId((p) => (p === id ? null : p)), 1600);
    } catch {
      // clipboard blocked
    }
  };

  const maskValuePreview = (val: string) => {
    if (!val) return '—';
    if (val.length <= 8) return '••••••••';
    return `${val.slice(0, 4)}••••••••${val.slice(-4)}`;
  };

  const firebaseQuotaMb = 1024;
  const firebaseUsedMb = Number((firebaseMetrics.usedBytes / (1024 * 1024)).toFixed(3));
  const firebasePercent = Math.min(100, Number(((firebaseUsedMb / firebaseQuotaMb) * 100).toFixed(2)));
  const activeSupabaseDb = databases.find((d) => d.id === activeWriteTargetId) || null;

  return (
    <div className="space-y-6">
      {/* Security Assurance Card + DB Vault Sync Status */}
      <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3 max-w-3xl">
          <div className="p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-400 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
              خزنة المفاتيح وقواعد البيانات المحمية بتشفير AES-256-GCM
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              تُحفظ جميع التوكينات ومفاتيح الـ AI وأسرار القنوات مشفرةً بتشفير AES-256-GCM داخل قاعدة
              البيانات السحابية، ويمكنك استعراض قيمها أو نسخها من صفحة «كشف التوكينات والأسرار» بصلاحية الأدمن.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
              {dbSyncStatus?.synced ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  التوكينات والأسرار محفوظة تلقائياً في القاعدة ({dbSyncStatus.dbLabel || 'Supabase'})
                </span>
              ) : dbSyncStatus?.tableMissing ? (
                <button
                  type="button"
                  onClick={() => {
                    setSectionTab('databases');
                    setSqlOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 font-medium hover:border-amber-500"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  يلزم تشغيل كود SQL المحدّث لجدول store_vault_state — اضغط لفتح الكود
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700">
                  <Database className="w-3.5 h-3.5" />
                  {dbSyncStatus?.lastError || 'أضف قاعدة Supabase لتفعيل المزامنة السحابية التلقائية للأسرار'}
                </span>
              )}
              {googleUser && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/30 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  Firebase Firestore متصل للمزامنة السحابية
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncVaultToDb}
            disabled={busyAction === 'sync-db'}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            {busyAction === 'sync-db' ? 'جاري الحفظ...' : 'حفظ الأسرار في القاعدة الآن'}
          </button>
          <button
            type="button"
            onClick={() => {
              fetchVaultState();
              if (sectionTab === 'reveal') fetchRevealSecrets();
            }}
            disabled={loading || revealLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || revealLoading ? 'animate-spin' : ''}`} />
            تحديث الحالة
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Section Switcher inside Admin Secrets & Variables Page */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl w-fit">
        {(
          [
            { id: 'variables', label: `كل المتغيرات والتوكينات (${customVariables.length})` },
            { id: 'reveal', label: 'كشف التوكينات والأسرار' },
            { id: 'ai', label: `مفاتيح الـ AI (${aiKeys.length})` },
            { id: 'models', label: 'النماذج المجانية وفحصها' },
            { id: 'databases', label: `قواعد البيانات (${databases.length + 1})` },
            { id: 'diagnose', label: 'مصلح الأخطاء الذكي' },
            { id: 'backup', label: 'النسخ الاحتياطي وجوجل درايف' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSectionTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              sectionTab === tab.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* SECTION: Admin Secrets & API Tokens Reveal Page */}
      {sectionTab === 'reveal' && (
        <section className="space-y-5">
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-slate-50">
                <Eye className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                صفحة كشف وعرض التوكينات والأسرار (للأدمن فقط)
              </h3>
              <p className="text-xs text-slate-500">
                استعرض وانسخ جميع التوكينات ومفاتيح الـ API وأسرار الاستضافة وقواعد البيانات المحفوظة لديك.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={revealSearch}
                  onChange={(e) => setRevealSearch(e.target.value)}
                  placeholder="بحث باسم المفتاح أو الخدمة..."
                  className="pr-8 pl-3 py-1.5 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={() => setRevealAll((p) => !p)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 border border-amber-300 dark:border-amber-700 hover:border-amber-500 rounded-lg"
              >
                {revealAll ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {revealAll ? 'إخفاء كل القيم' : 'إظهار كل القيم'}
              </button>
              <button
                type="button"
                onClick={fetchRevealSecrets}
                disabled={revealLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${revealLoading ? 'animate-spin' : ''}`} />
                تحديث
              </button>
            </div>
          </div>

          {revealLoading && !revealData ? (
            <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
              جاري فك تشفير وقراءة التوكينات والأسرار بصلاحية الأدمن...
            </div>
          ) : (
            (() => {
              const q = revealSearch.trim().toLowerCase();
              const matchesQuery = (...fields: Array<string | undefined>) =>
                !q || fields.some((f) => (f || '').toLowerCase().includes(q));

              const aiList = (revealData?.aiKeys || []).filter((k) =>
                matchesQuery(k.label, k.provider, k.model, k.baseUrl),
              );
              const dbList = (revealData?.databases || []).filter((d) =>
                matchesQuery(d.label, d.projectUrl),
              );
              const varList = (revealData?.customVariables || []).filter((v) =>
                matchesQuery(v.name, v.label, v.category, v.notes),
              );
              const metaList = (revealData?.metaChannels || []).filter((m) =>
                matchesQuery(m.key, m.label),
              );
              const envList = (revealData?.hostEnvSecrets || []).filter((e) =>
                matchesQuery(e.key, e.label, e.category),
              );

              const renderSecretRow = (
                rowId: string,
                title: string,
                subtitle: string,
                secretVal: string,
                badge?: string,
              ) => {
                const shown = isItemRevealed(rowId);
                return (
                  <div
                    key={rowId}
                    className="p-3.5 rounded-xl bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span dir="ltr" className="text-xs font-mono font-bold text-slate-900 dark:text-slate-100">
                          {title}
                        </span>
                        {badge && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                            {badge}
                          </span>
                        )}
                      </div>
                      {subtitle && <div className="text-[11px] text-slate-500">{subtitle}</div>}
                      <div
                        dir="ltr"
                        className="text-xs font-mono text-teal-800 dark:text-teal-300 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 break-all select-all text-left"
                      >
                        {shown ? secretVal : maskValuePreview(secretVal)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleRevealItem(rowId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
                      >
                        {shown ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        {shown ? 'إخفاء' : 'إظهار'}
                      </button>
                      <button
                        type="button"
                        onClick={() => copySecretText(rowId, secretVal)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                      >
                        {copiedRevealId === rowId ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedRevealId === rowId ? 'تم النسخ' : 'نسخ'}
                      </button>
                    </div>
                  </div>
                );
              };

              const totalFound =
                aiList.length + dbList.length + varList.length + metaList.length + envList.length;

              return (
                <div className="space-y-5">
                  {totalFound === 0 && (
                    <div className="bg-white dark:bg-[#161B22] border border-dashed border-stone-300 dark:border-slate-700 rounded-2xl p-8 text-center text-xs text-slate-500">
                      لا توجد توكينات أو أسرار مطابقة أو لم يتم ضبط مفاتيح بعد. أضف مفاتيحك من تبويب «كل المتغيرات والتوكينات» أو «مفاتيح الـ AI».
                    </div>
                  )}

                  {aiList.length > 0 && (
                    <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        مفاتيح الذكاء الاصطناعي ({aiList.length})
                      </h4>
                      <div className="space-y-2.5">
                        {aiList.map((k) => (
                          <div key={k.id} className="space-y-2">
                            {renderSecretRow(
                              `rev_ai_${k.id}`,
                              k.label,
                              `${k.provider.toUpperCase()}${k.model ? ` · ${k.model}` : ''}${
                                k.baseUrl ? ` · ${k.baseUrl}` : ''
                              }`,
                              k.apiKey,
                              k.source === 'vault' ? 'الخزنة المشفرة' : 'متغيرات الاستضافة',
                            )}
                            {k.extraFields.map((fld) =>
                              renderSecretRow(
                                `rev_ai_fld_${k.id}_${fld.id}`,
                                `${k.label} › ${fld.key}`,
                                'حقل إضافي تابع لمفتاح الذكاء',
                                fld.value,
                              ),
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {dbList.length > 0 && (
                    <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        قواعد بيانات Supabase ومفاتيحها ({dbList.length})
                      </h4>
                      <div className="space-y-2.5">
                        {dbList.map((d) => (
                          <div key={d.id} className="space-y-2">
                            {renderSecretRow(
                              `rev_db_url_${d.id}`,
                              `${d.label} (SUPABASE_URL)`,
                              'رابط المشروع',
                              d.projectUrl,
                              d.source === 'vault' ? 'الخزنة المشفرة' : 'متغيرات الاستضافة',
                            )}
                            {renderSecretRow(
                              `rev_db_key_${d.id}`,
                              `${d.label} (SUPABASE_KEY)`,
                              'مفتاح الاتصال السري (Service Role / Secret)',
                              d.apiKey,
                              d.source === 'vault' ? 'الخزنة المشفرة' : 'متغيرات الاستضافة',
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {varList.length > 0 && (
                    <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        المتغيرات والتوكينات المخصصة ({varList.length})
                      </h4>
                      <div className="space-y-2.5">
                        {varList.map((v) => (
                          <div key={v.id} className="space-y-2">
                            {renderSecretRow(
                              `rev_var_${v.id}`,
                              v.name,
                              `${v.label}${v.notes ? ` · ${v.notes}` : ''}`,
                              v.value,
                              VARIABLE_CATEGORY_LABELS[v.category],
                            )}
                            {v.extraFields.map((fld) =>
                              renderSecretRow(
                                `rev_var_fld_${v.id}_${fld.id}`,
                                `${v.name}__${fld.key}`,
                                `حقل فرعي داخل ${v.name}`,
                                fld.value,
                              ),
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {metaList.length > 0 && (
                    <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        توكينات القنوات (واتساب وفيسبوك) ({metaList.length})
                      </h4>
                      <div className="space-y-2.5">
                        {metaList.map((m) =>
                          renderSecretRow(
                            `rev_meta_${m.key}`,
                            m.key,
                            m.label,
                            m.value,
                            m.source === 'vault' ? 'الخزنة المشفرة' : 'متغيرات الاستضافة',
                          ),
                        )}
                      </div>
                    </div>
                  )}

                  {envList.length > 0 && (
                    <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        أسرار ومتغيرات الاستضافة والخادم ({envList.length})
                      </h4>
                      <div className="space-y-2.5">
                        {envList.map((e) =>
                          renderSecretRow(
                            `rev_env_${e.key}`,
                            e.key,
                            e.label,
                            e.value,
                            e.category,
                          ),
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </section>
      )}

      {/* SECTION: Unified Variables, Tokens & Extra Custom Fields */}
      {sectionTab === 'variables' && (
        <div className="space-y-6">
          {/* Smart Multi-Token Paste & Direct .env Download Bar */}
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ClipboardPaste className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span className="text-sm font-bold">ملف المتغيرات (.env) والاستيراد دفعة واحدة</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadEnvWithValues}
                  disabled={busyAction === 'export-env'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {busyAction === 'export-env' ? 'جاري التجهيز...' : 'تنزيل ملف المتغيرات بالقيم (.env)'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyEnvWithValues}
                  disabled={busyAction === 'copy-env'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {templateCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                  )}
                  {templateCopied ? 'تم النسخ بالقيم' : 'نسخ بالقيم'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadEmptyTemplate}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg transition-colors"
                >
                  قالب فارغ
                </button>
                <button
                  type="button"
                  onClick={() => setSectionTab('backup')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
                >
                  <HardDrive className="w-3.5 h-3.5 text-teal-600" />
                  Google Drive
                </button>
                <button
                  type="button"
                  onClick={() => setBulkEnvOpen((p) => !p)}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  {bulkEnvOpen ? 'إغلاق اللصق المتعدد' : 'لصق عدة متغيرات معاً'}
                </button>
              </div>
            </div>

            {bulkEnvOpen && (
              <form onSubmit={handleBulkEnvImport} className="space-y-2.5 pt-2 border-t border-stone-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">
                  الصق أي نص بصيغة <span className="font-mono">.env</span> (سطر لكل متغير مثل{' '}
                  <span className="font-mono">GEMINI_API_KEY=...</span> أو <span className="font-mono">PAYMOB_KEY=...</span>)
                  وسيتم توزيع المفاتيح والقواعد والتوكينات وتشفيرها تلقائياً.
                </p>
                <textarea
                  rows={5}
                  dir="ltr"
                  value={bulkEnvText}
                  onChange={(e) => setBulkEnvText(e.target.value)}
                  placeholder={`GEMINI_API_KEY=AIza...\nGROQ_API_KEY=gsk_...\nSUPABASE_URL=https://xxx.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=sb_secret_...\nPAYMOB_TOKEN=...`}
                  className="w-full p-3 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const txt = await navigator.clipboard.readText();
                        if (txt) setBulkEnvText((prev) => (prev ? `${prev}\n${txt}` : txt));
                      } catch {
                        // Browser requires manual Ctrl+V directly inside textarea above
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    قراءة من الحافظة
                  </button>
                  <button
                    type="submit"
                    disabled={busyAction === 'bulk-import' || !bulkEnvText.trim()}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                  >
                    {busyAction === 'bulk-import' ? 'جاري التشفير والاستيراد...' : 'استيراد وحفظ الكل'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Custom Variables & Tokens List */}
            <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Variable className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                  <h3 className="text-base font-bold">سجل المتغيرات والتوكينات المخصصة</h3>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {customVariables.length} متغير مسجّل
                </span>
              </div>

              {customVariables.length === 0 ? (
                <div className="p-6 border border-dashed border-stone-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-500 leading-relaxed">
                  لا توجد متغيرات أو توكينات مخصصة بعد. استخدم النموذج المجاور لإضافة أي توكين أو API
                  (مثل بوابات الدفع، الشحن، Cloudflare، Telegram، إلخ) مع إمكانية إضافة حقول فرعية إضافية بداخله.
                </div>
              ) : (
                <div className="space-y-3">
                  {customVariables.map((v) => (
                    <div
                      key={v.id}
                      className="p-4 rounded-xl border bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span dir="ltr" className="text-sm font-mono font-bold text-slate-900 dark:text-slate-100">
                              {v.name}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-700 rounded-md text-slate-600 dark:text-slate-300">
                              {VARIABLE_CATEGORY_LABELS[v.category]}
                            </span>
                            <span className="text-xs text-slate-500">{v.label}</span>
                          </div>
                          <div dir="ltr" className="text-xs font-mono text-slate-600 dark:text-slate-400 text-right truncate">
                            {v.maskedValue}
                          </div>
                          {v.notes && (
                            <p className="text-[11px] text-slate-500">{v.notes}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => (editingVarId === v.id ? setEditingVarId(null) : openEditVar(v))}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVariable(v.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600"
                            aria-label="حذف المتغير"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {v.extraFields.length > 0 && (
                        <div className="pt-2 border-t border-stone-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {v.extraFields.map((fld) => (
                            <div
                              key={fld.id}
                              dir="ltr"
                              className="px-2.5 py-1.5 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg text-[11px] font-mono flex items-center justify-between gap-2"
                            >
                              <span className="text-teal-700 dark:text-teal-400 font-semibold truncate">
                                {fld.key}
                              </span>
                              <span className="text-slate-500 truncate">{fld.maskedValue}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {editingVarId === v.id && (
                        <form
                          onSubmit={(e) => handleSaveEditVar(e, v.id)}
                          className="mt-2 p-3.5 bg-white dark:bg-slate-950 border border-teal-500/40 rounded-xl space-y-3"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-teal-700 dark:text-teal-400">
                              تعديل المتغير والحقول الإضافية ({v.name})
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingVarId(null)}
                              className="text-slate-400 hover:text-slate-600"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-medium mb-1">اسم المتغير (KEY)</label>
                              <input
                                type="text"
                                dir="ltr"
                                value={editVarName}
                                onChange={(e) => setEditVarName(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium mb-1">التصنيف</label>
                              <select
                                value={editVarCategory}
                                onChange={(e) =>
                                  setEditVarCategory(e.target.value as VaultVariableCategory)
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                              >
                                {Object.entries(VARIABLE_CATEGORY_LABELS).map(([k, lbl]) => (
                                  <option key={k} value={k}>
                                    {lbl}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-medium mb-1">الاسم التوضيحي</label>
                              <input
                                type="text"
                                value={editVarLabel}
                                onChange={(e) => setEditVarLabel(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium mb-1">
                                القيمة الجديدة (اتركها فارغة للإبقاء على الحالية)
                              </label>
                              <TokenInputWithPaste
                                value={editVarValue}
                                onChangeValue={setEditVarValue}
                                isSecret={editVarIsSecret}
                                showSecret={showEditVarValue}
                                onToggleSecret={() => setShowEditVarValue((p) => !p)}
                                placeholder={v.maskedValue}
                                className="py-1.5 text-xs"
                                ariaLabel="القيمة الجديدة"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                            <input
                              type="text"
                              value={editVarNotes}
                              onChange={(e) => setEditVarNotes(e.target.value)}
                              placeholder="ملاحظة (اختياري)"
                              className="px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                            <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editVarIsSecret}
                                onChange={(e) => setEditVarIsSecret(e.target.checked)}
                              />
                              تشفير وإخفاء القيمة (Secret)
                            </label>
                          </div>

                          <ExtraFieldsEditor
                            fields={editVarExtraFields}
                            onChange={setEditVarExtraFields}
                          />

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingVarId(null)}
                              className="px-3 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
                            >
                              إلغاء
                            </button>
                            <button
                              type="submit"
                              disabled={busyAction === `edit-var-${v.id}`}
                              className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                            >
                              {busyAction === `edit-var-${v.id}` ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add Custom Variable / Token Form with Dynamic Extra Fields */}
            <form
              onSubmit={handleAddVariable}
              className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <h3 className="text-base font-bold">إضافة متغير أو توكين جديد</h3>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                سجّل أي متغير بيئي أو توكين خارجي وأضف له ما تشاء من حقول إضافية فرعية مع معاينة القيمة بالعين قبل الحفظ.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">اسم المتغير (KEY)</label>
                  <input
                    required
                    type="text"
                    dir="ltr"
                    value={varName}
                    onChange={(e) => setVarName(e.target.value)}
                    placeholder="PAYMOB_API_KEY"
                    className="w-full px-3 py-2 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">التصنيف</label>
                  <select
                    value={varCategory}
                    onChange={(e) => setVarCategory(e.target.value as VaultVariableCategory)}
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  >
                    {Object.entries(VARIABLE_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">الاسم التوضيحي</label>
                <input
                  type="text"
                  value={varLabel}
                  onChange={(e) => setVarLabel(e.target.value)}
                  placeholder="مثال: بوابة الدفع الإلكتروني أو توكن الشحن"
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">قيمة المتغير / التوكين (يدعم اللصق المباشر)</label>
                <TokenInputWithPaste
                  required
                  value={varValue}
                  onChangeValue={setVarValue}
                  isSecret={varIsSecret}
                  showSecret={showVarValue}
                  onToggleSecret={() => setShowVarValue((p) => !p)}
                  placeholder="الصق التوكين أو القيمة هنا..."
                  ariaLabel="قيمة المتغير أو التوكين"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <input
                  type="text"
                  value={varNotes}
                  onChange={(e) => setVarNotes(e.target.value)}
                  placeholder="ملاحظة استخدام (اختياري)"
                  className="px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={varIsSecret}
                    onChange={(e) => setVarIsSecret(e.target.checked)}
                    className="rounded border-stone-300 text-teal-700"
                  />
                  تشفير وإخفاء كقيمة سرية
                </label>
              </div>

              <ExtraFieldsEditor fields={varExtraFields} onChange={setVarExtraFields} />

              <button
                type="submit"
                disabled={busyAction === 'add-var'}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
              >
                {busyAction === 'add-var' ? 'جاري التشفير والحفظ...' : 'حفظ المتغير والتوكين مشفراً'}
              </button>
            </form>
          </section>

          {/* System Standard Env Variables Overview & Quick Meta Tokens Editor */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold">متغيرات النظام الأساسية (Environment Status)</h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadEnvWithValues}
                    disabled={busyAction === 'export-env'}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 rounded-lg transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    تنزيل بالقيم (.env)
                  </button>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {systemVariables.filter((s) => s.configured).length} / {systemVariables.length} مضبوط
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 px-2">المتغير</th>
                      <th className="py-2 px-2">الوصف</th>
                      <th className="py-2 px-2">الحالة</th>
                      <th className="py-2 px-2">معاينة</th>
                      <th className="py-2 px-2">تعديل / إصلاح</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                    {systemVariables.map((sv) => {
                      const canOverride =
                        sv.key !== 'ADMIN_PASSWORD' &&
                        sv.key !== 'VAULT_MASTER_KEY' &&
                        sv.key !== 'SESSION_SECRET';
                      const isEditingRow = overrideSystemKey === sv.key;
                      return (
                        <React.Fragment key={sv.key}>
                          <tr>
                            <td dir="ltr" className="py-2.5 px-2 font-mono font-semibold text-right">
                              {sv.key}
                            </td>
                            <td className="py-2.5 px-2 text-slate-600 dark:text-slate-300">{sv.label}</td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              {sv.configured ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                  {sv.source === 'vault' ? 'مضبوط (الخزنة)' : 'مضبوط (Secrets)'}
                                </span>
                              ) : (
                                <span className="text-amber-600 dark:text-amber-400">غير مضبوط</span>
                              )}
                            </td>
                            <td dir="ltr" className="py-2.5 px-2 font-mono text-slate-500 text-right">
                              {sv.maskedPreview || '—'}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              {canOverride ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditingRow) {
                                      setOverrideSystemKey(null);
                                      setOverrideSystemVal('');
                                    } else {
                                      setOverrideSystemKey(sv.key);
                                      setOverrideSystemVal('');
                                      setShowOverrideSystemVal(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-stone-100 dark:bg-slate-800 hover:border-teal-600 border border-stone-200 dark:border-slate-700 rounded-lg"
                                >
                                  <Pencil className="w-3 h-3" />
                                  {isEditingRow ? 'إغلاق' : sv.configured ? 'إصلاح / استبدال' : 'ضبط هنا'}
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">من إعدادات الخادم</span>
                              )}
                            </td>
                          </tr>
                          {isEditingRow && (
                            <tr className="bg-teal-50/50 dark:bg-teal-950/20">
                              <td colSpan={5} className="p-3">
                                <form
                                  onSubmit={(e) => handleSaveSystemOverride(e, sv.key)}
                                  className="flex flex-wrap items-center gap-2"
                                >
                                  <div className="flex-1 min-w-[220px]">
                                    <TokenInputWithPaste
                                      required
                                      value={overrideSystemVal}
                                      onChangeValue={setOverrideSystemVal}
                                      isSecret
                                      showSecret={showOverrideSystemVal}
                                      onToggleSecret={() => setShowOverrideSystemVal((p) => !p)}
                                      placeholder={`الصق القيمة الجديدة لـ ${sv.key}`}
                                      className="py-1.5 text-xs"
                                      ariaLabel={sv.key}
                                    />
                                  </div>
                                  <button
                                    type="submit"
                                    disabled={busyAction === `override-${sv.key}` || !overrideSystemVal.trim()}
                                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                                  >
                                    {busyAction === `override-${sv.key}` ? 'جاري الحفظ...' : 'حفظ وتشغيل الآن'}
                                  </button>
                                </form>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <form
              onSubmit={handleSaveQuickMetaTokens}
              className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-3"
            >
              <h3 className="text-base font-bold">تعديل توكينات واتساب وفيسبوك بسرعة</h3>
              <p className="text-xs text-slate-500">
                كل حقل مزود بأيقونة العين لمراجعة التوكين وتصحيحه قبل الحفظ المشفر.
              </p>

              <div>
                <label className="block text-xs font-medium mb-1">
                  META_VERIFY_TOKEN {metaChannels?.verifyTokenConfigured ? `(${metaChannels.maskedVerifyToken})` : ''}
                </label>
                <TokenInputWithPaste
                  value={metaVerifyEdit}
                  onChangeValue={setMetaVerifyEdit}
                  isSecret
                  showSecret={showMetaVerifyEdit}
                  onToggleSecret={() => setShowMetaVerifyEdit((p) => !p)}
                  placeholder="اتركه فارغاً للإبقاء على الحالي"
                  className="text-xs"
                  ariaLabel="Verify Token"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  WHATSAPP_ACCESS_TOKEN {metaChannels?.whatsappTokenConfigured ? `(${metaChannels.maskedWhatsappToken})` : ''}
                </label>
                <TokenInputWithPaste
                  value={waTokenEdit}
                  onChangeValue={setWaTokenEdit}
                  isSecret
                  showSecret={showWaTokenEdit}
                  onToggleSecret={() => setShowWaTokenEdit((p) => !p)}
                  placeholder="EAA..."
                  className="text-xs"
                  ariaLabel="WhatsApp Token"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">WHATSAPP_PHONE_NUMBER_ID</label>
                <TokenInputWithPaste
                  value={waPhoneIdEdit}
                  onChangeValue={setWaPhoneIdEdit}
                  placeholder="109876543210123"
                  className="text-xs"
                  ariaLabel="WHATSAPP_PHONE_NUMBER_ID"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  FACEBOOK_PAGE_ACCESS_TOKEN {metaChannels?.facebookTokenConfigured ? `(${metaChannels.maskedFacebookToken})` : ''}
                </label>
                <TokenInputWithPaste
                  value={fbTokenEdit}
                  onChangeValue={setFbTokenEdit}
                  isSecret
                  showSecret={showFbTokenEdit}
                  onToggleSecret={() => setShowFbTokenEdit((p) => !p)}
                  placeholder="EAA..."
                  className="text-xs"
                  ariaLabel="Facebook Token"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">FACEBOOK_PAGE_ID</label>
                <TokenInputWithPaste
                  value={fbPageIdEdit}
                  onChangeValue={setFbPageIdEdit}
                  placeholder="معرّف الصفحة الرقمي"
                  className="text-xs"
                  ariaLabel="FACEBOOK_PAGE_ID"
                />
              </div>

              <button
                type="submit"
                disabled={busyAction === 'save-meta'}
                className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
              >
                {busyAction === 'save-meta' ? 'جاري التشفير والحفظ...' : 'حفظ توكينات القنوات'}
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Database Capacity & Live Reachability Section */}
      {sectionTab === 'databases' && (
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              <h3 className="text-base font-bold">مؤشر امتلاء وإتاحة قواعد البيانات</h3>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400">
              القاعدة النشطة للكتابة:{' '}
              <span className="font-semibold text-teal-700 dark:text-teal-400">
                {activeSupabaseDb ? `${activeSupabaseDb.label} (Supabase)` : 'Firebase Firestore'}
              </span>
            </div>
          </div>

          {/* Primary Firebase Firestore Card */}
          <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold">Firebase Firestore (الأساسية)</div>
                <div className="text-xs text-slate-500">المزامنة السحابية الفورية للكتالوج والطلبات</div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                  firebaseMetrics.connected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {firebaseMetrics.connected ? (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5" />
                )}
                {firebaseMetrics.connected ? 'متصل وجاهز للوصول' : 'وضع محلي / في انتظار المزامنة'}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-slate-600 dark:text-slate-300">
                  الاستهلاك التقديري: {firebaseUsedMb} MB من {firebaseQuotaMb} MB
                </span>
                <span className="font-semibold">
                  {firebasePercent}% · {firebaseMetrics.recordCount} سجل
                </span>
              </div>
              <div className="w-full h-2 bg-stone-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-teal-600 transition-all duration-300"
                  style={{ width: `${Math.max(2, firebasePercent)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Supabase Databases List */}
          {databases.length === 0 ? (
            <div className="p-6 border border-dashed border-stone-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-500 leading-relaxed">
              لم تتم إضافة قواعد بيانات Supabase إضافية بعد. أضف أول قاعدة بيانات أو عدة قواعد احتياطية
              من النموذج المجاور ليتم التحويل إليها تلقائياً عند الامتلاء.
            </div>
          ) : (
            <div className="space-y-3">
              {databases.map((db) => {
                const meta = DB_STATUS_META[db.status];
                const isActiveWrite = db.id === activeWriteTargetId;
                return (
                  <div
                    key={db.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      isActiveWrite
                        ? 'bg-teal-50/40 dark:bg-teal-950/20 border-teal-600/50'
                        : 'bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold">{db.label}</span>
                          <span className="text-[11px] font-mono px-2 py-0.5 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-700 rounded-md tabular-nums">
                            أولوية #{db.priority}
                          </span>
                          {isActiveWrite && (
                            <span className="text-[11px] font-medium px-2 py-0.5 bg-teal-700 text-white rounded-md">
                              القاعدة النشطة الآن
                            </span>
                          )}
                        </div>
                        <div dir="ltr" className="text-xs font-mono text-slate-500 text-right">
                          {db.hostDisplay} · {db.maskedKey}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCheckDatabase(db.id)}
                          disabled={busyAction === `check-db-${db.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg transition-colors"
                        >
                          <Activity className="w-3.5 h-3.5 text-teal-600" />
                          فحص السعة
                        </button>
                        <button
                          type="button"
                          onClick={() => (editingDbId === db.id ? setEditingDbId(null) : openEditDb(db))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                          تعديل
                        </button>
                        {(db.lastError || db.tablesReady === false) && (
                          <button
                            type="button"
                            onClick={() =>
                              runAiDiagnose({
                                contextType: 'supabase',
                                targetLabel: db.label,
                                errorText:
                                  db.lastError || 'الجداول غير جاهزة أو تحتاج صلاحيات GRANT في Supabase',
                                taskPrompt: 'اكتشف سبب الخطأ وأنشئ كود SQL التصحيحي الكامل فوراً.',
                              })
                            }
                            disabled={busyAction === 'ai-diagnose'}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-teal-700 hover:bg-teal-800 text-white rounded-lg transition-colors"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            إصلاح بالذكاء
                          </button>
                        )}
                        {db.source === 'vault' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleShiftDbPriority(db, -1)}
                              title="رفع الأولوية"
                              className="px-2 py-1.5 text-xs bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShiftDbPriority(db, 1)}
                              title="خفض الأولوية"
                              className="px-2 py-1.5 text-xs bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDatabase(db.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600"
                              aria-label="حذف قاعدة البيانات"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Capacity Bar */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                        <span className="text-slate-600 dark:text-slate-300">
                          المساحة: {db.usedMb} MB / {db.capacityLimitMb} MB ({db.usagePercent}%)
                        </span>
                        <span className={`font-medium ${meta.tone}`}>
                          {meta.label}
                          {db.latencyMs !== null ? ` · ${db.latencyMs}ms` : ''} · {db.recordCount} صف
                        </span>
                      </div>
                      <div className="w-full h-2 bg-stone-200 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${meta.bar}`}
                          style={{ width: `${Math.min(100, Math.max(2, db.usagePercent))}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>
                        {db.tablesReady === true
                          ? 'جداول المتجر جاهزة للمزامنة'
                          : db.tablesReady === false
                            ? 'الجداول أو الصلاحيات تحتاج تهيئة — انسخ ونفّذ كود SQL بالأسفل في Supabase'
                            : 'اضغط "فحص السعة" للتحقق من الجداول وسرعة الوصول'}
                      </span>
                      <span>
                        {db.autoFailover ? 'تحويل تلقائي عند الامتلاء: مفعّل' : 'تحويل تلقائي: متوقف'}
                      </span>
                    </div>

                    {db.lastError && (
                      <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-lg p-2.5">
                        ملاحظة الاتصال: {db.lastError}
                      </div>
                    )}

                    {editingDbId === db.id && (
                      <form
                        onSubmit={(e) => handleSaveEditDb(e, db.id)}
                        className="mt-2 p-3.5 bg-white dark:bg-slate-950 border border-teal-500/40 rounded-xl space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-teal-700 dark:text-teal-400">
                            تعديل مفاتيح وإعدادات القاعدة ({db.label})
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingDbId(null)}
                            className="text-slate-400 hover:text-slate-600"
                            aria-label="إغلاق التعديل"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium mb-1">الاسم</label>
                            <input
                              type="text"
                              value={editDbLabel}
                              onChange={(e) => setEditDbLabel(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium mb-1">رابط المشروع (HTTPS)</label>
                            <TokenInputWithPaste
                              inputType="url"
                              value={editDbUrl}
                              onChangeValue={setEditDbUrl}
                              className="py-1.5 text-xs"
                              ariaLabel="رابط مشروع Supabase"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium mb-1">
                            مفتاح Supabase الجديد (اتركه فارغاً للإبقاء على المفتاح الحالي)
                          </label>
                          <TokenInputWithPaste
                            value={editDbKey}
                            onChangeValue={setEditDbKey}
                            isSecret
                            showSecret={showEditDbKey}
                            onToggleSecret={() => setShowEditDbKey((p) => !p)}
                            placeholder="sb_secret_... أو eyJhbGciOiJIUzI1NiIs..."
                            className="py-1.5 text-xs"
                            ariaLabel="مفتاح Supabase الجديد"
                          />
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
                          <div>
                            <label className="block text-[11px] font-medium mb-1">الحد (MB)</label>
                            <input
                              type="number"
                              min={10}
                              max={100000}
                              value={editDbCapacity}
                              onChange={(e) => setEditDbCapacity(Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium mb-1">الأولوية</label>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              value={editDbPriority}
                              onChange={(e) => setEditDbPriority(Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                          <label className="flex items-center gap-1.5 text-[11px] cursor-pointer py-1.5">
                            <input
                              type="checkbox"
                              checked={editDbAutoFailover}
                              onChange={(e) => setEditDbAutoFailover(e.target.checked)}
                            />
                            تحويل تلقائي
                          </label>
                        </div>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingDbId(null)}
                            className="px-3 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
                          >
                            إلغاء
                          </button>
                          <button
                            type="submit"
                            disabled={busyAction === `edit-db-${db.id}`}
                            className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                          >
                            {busyAction === `edit-db-${db.id}` ? 'جاري الحفظ والفحص...' : 'حفظ وفحص القاعدة'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Collapsible 1-Click Supabase SQL Setup */}
          <div className="border border-stone-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setSqlOpen((p) => !p)}
              className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-900 flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <span>كود تهيئة جداول المتجر وقياس السعة في Supabase (SQL)</span>
              {sqlOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {sqlOpen && (
              <div className="p-4 space-y-3 bg-white dark:bg-[#161B22]">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-slate-500">
                    الصق هذا الكود في Supabase &gt; SQL Editor لإنشاء جداول المنتجات والطلبات والاستفسارات وقياس المساحة الفعلية.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(SUPABASE_SQL_SCRIPT).catch(() => {});
                      setSqlCopied(true);
                      window.setTimeout(() => setSqlCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 rounded-lg shrink-0"
                  >
                    {sqlCopied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {sqlCopied ? 'تم النسخ' : 'نسخ الكود'}
                  </button>
                </div>
                <pre
                  dir="ltr"
                  className="p-3 bg-stone-950 text-stone-100 rounded-lg text-[11px] font-mono overflow-x-auto max-h-56"
                >
                  {SUPABASE_SQL_SCRIPT}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Add New Supabase Database Form */}
        <form
          onSubmit={handleAddDatabase}
          className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h3 className="text-base font-bold">إضافة قاعدة بيانات Supabase</h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            أضف قاعدة أساسية وقواعد احتياطية إضافية؛ عند وصول السعة إلى 95% يتحول الحفظ تلقائياً للقاعدة التالية.
          </p>

          <div>
            <label className="block text-xs font-medium mb-1">اسم توضيحي للقاعدة</label>
            <input
              type="text"
              value={dbLabel}
              onChange={(e) => setDbLabel(e.target.value)}
              placeholder="مثال: قاعدة المتجر الرئيسية أو الاحتياطية #2"
              className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">رابط مشروع Supabase (HTTPS فقط)</label>
            <TokenInputWithPaste
              required
              inputType="url"
              value={dbUrl}
              onChangeValue={setDbUrl}
              placeholder="https://yourproject.supabase.co"
              ariaLabel="رابط مشروع Supabase"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              مفتاح Supabase API (يدعم الجديد sb_secret_ و القديم service_role / anon)
            </label>
            <TokenInputWithPaste
              required
              value={dbApiKey}
              onChangeValue={setDbApiKey}
              isSecret
              showSecret={showDbApiKey}
              onToggleSecret={() => setShowDbApiKey((p) => !p)}
              placeholder="sb_secret_... أو eyJhbGciOiJIUzI1NiIs..."
              ariaLabel="مفتاح Supabase API"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">الحد الأقصى (MB)</label>
              <input
                type="number"
                min={10}
                max={100000}
                value={dbCapacityMb}
                onChange={(e) => setDbCapacityMb(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">الأولوية (الأقل أولاً)</label>
              <input
                type="number"
                min={1}
                max={999}
                value={dbPriority}
                onChange={(e) => setDbPriority(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={dbAutoFailover}
              onChange={(e) => setDbAutoFailover(e.target.checked)}
              className="rounded border-stone-300 text-teal-700"
            />
            تفعيل التبديل التلقائي لقاعدة أخرى عند الامتلاء
          </label>

          <button
            type="submit"
            disabled={busyAction === 'add-db'}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
          >
            {busyAction === 'add-db' ? 'جاري التشفير وفحص الاتصال...' : 'حفظ مشفر وربط القاعدة'}
          </button>
        </form>
      </section>
      )}

      {/* Multi-AI API Keys Section */}
      {sectionTab === 'ai' && (
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              <h3 className="text-base font-bold">مفاتيح الذكاء الاصطناعي والتبديل الاحتياطي</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleScanAllAiKeys}
                disabled={busyAction === 'scan-all-keys'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 disabled:opacity-50 rounded-lg transition-colors"
              >
                <SearchCheck className="w-3.5 h-3.5" />
                {busyAction === 'scan-all-keys' ? 'جاري الفحص...' : 'فحص كل المفاتيح'}
              </button>
              <button
                type="button"
                onClick={handleAutoRepairAllAiKeys}
                disabled={busyAction === 'auto-repair-all'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                <Wrench className="w-3.5 h-3.5" />
                {busyAction === 'auto-repair-all' ? 'جاري الإصلاح...' : 'إصلاح كل المفاتيح تلقائياً'}
              </button>
              <button
                type="button"
                onClick={() => setSectionTab('models')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:border-teal-600 border border-stone-200 dark:border-slate-700 rounded-lg transition-colors"
              >
                عرض النماذج المجانية
              </button>
              <span className="text-xs text-slate-500 tabular-nums">
                {aiKeys.length} مفتاح مكتشف
              </span>
            </div>
          </div>

          {aiKeys.length === 0 ? (
            <div className="p-6 border border-dashed border-stone-300 dark:border-slate-700 rounded-xl text-center text-xs text-slate-500">
              لا توجد مفاتيح مضافة بعد. يمكنك إضافة أي مفتاح مجاني من Groq أو OpenRouter (:free) أو Cerebras أو SambaNova أو Mistral أو Hugging Face أو رابط OpenAI-Compatible للتبديل التلقائي.
            </div>
          ) : (
            <div className="space-y-3">
              {aiKeys.map((k) => {
                const statusMeta = AI_STATUS_META[k.lastStatus];
                return (
                  <div
                    key={k.id}
                    className={`p-4 rounded-xl border space-y-3 ${
                      k.enabled
                        ? 'bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-800'
                        : 'bg-stone-100/50 dark:bg-slate-950/50 border-stone-200 dark:border-slate-800 opacity-65'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold">{k.label}</span>
                          <span className="text-[11px] font-mono px-2 py-0.5 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-700 rounded-md">
                            {k.provider === 'openai_compatible' ? 'OpenAI-Compatible' : k.provider.toUpperCase()}
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            أولوية #{k.priority}
                          </span>
                        </div>
                        <div dir="ltr" className="text-xs font-mono text-slate-500 text-right truncate">
                          {k.maskedKey}
                          {k.model ? ` · ${k.model}` : ''}
                          {k.baseUrl ? ` · ${k.baseUrl}` : ''}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                          <span className={`font-medium ${statusMeta.tone}`}>
                            {k.lastStatus === 'error' ? (
                              <XCircle className="w-3.5 h-3.5 inline ml-1" />
                            ) : k.lastStatus === 'healthy' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 inline ml-1" />
                            ) : null}
                            {statusMeta.label}
                          </span>
                          <span className="text-slate-500">طلبات ناجحة: {k.usageCount}</span>
                        </div>
                        {k.lastError && (
                          <div className="text-[11px] text-rose-600 dark:text-rose-400">
                            {k.lastError}
                          </div>
                        )}
                        {k.extraFields && k.extraFields.length > 0 && (
                          <div className="pt-1 flex flex-wrap gap-1.5">
                            {k.extraFields.map((fld) => (
                              <span
                                key={fld.id}
                                dir="ltr"
                                className="px-2 py-0.5 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-700 rounded-md text-[10px] font-mono text-slate-600 dark:text-slate-300"
                              >
                                {fld.key}: {fld.maskedValue}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTestAiKey(k.id)}
                          disabled={busyAction === `test-key-${k.id}`}
                          className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
                        >
                          {busyAction === `test-key-${k.id}` ? 'فحص...' : 'فحص'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAutoRepairSingleKey(k.id)}
                          disabled={busyAction === `repair-key-${k.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-lg"
                        >
                          <Wrench className="w-3 h-3" />
                          {busyAction === `repair-key-${k.id}` ? 'جاري الإصلاح...' : 'إصلاح تلقائي'}
                        </button>
                        <button
                          type="button"
                          onClick={() => (editingKeyId === k.id ? setEditingKeyId(null) : openEditAiKey(k))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 hover:border-teal-600 rounded-lg"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                        {k.lastError && (
                          <button
                            type="button"
                            onClick={() =>
                              runAiDiagnose({
                                contextType: 'ai_key',
                                targetLabel: k.label,
                                errorText: k.lastError || '',
                                taskPrompt: 'شخص سبب تعطل مفتاح الذكاء الاصطناعي وأرشدني لتصحيحه.',
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-teal-700 text-white rounded-lg"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            تشخيص
                          </button>
                        )}
                        {k.source === 'vault' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleAiKey(k)}
                              className="px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                            >
                              {k.enabled ? 'تعطيل' : 'تفعيل'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteAiKey(k.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600"
                              aria-label="حذف المفتاح"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {editingKeyId === k.id && (
                      <form
                        onSubmit={(e) => handleSaveEditAiKey(e, k.id)}
                        className="p-3.5 bg-white dark:bg-slate-950 border border-teal-500/40 rounded-xl space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-teal-700 dark:text-teal-400">
                            تعديل بيانات المفتاح ({k.label})
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingKeyId(null)}
                            className="text-slate-400 hover:text-slate-600"
                            aria-label="إغلاق التعديل"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium mb-1">اسم المفتاح</label>
                            <input
                              type="text"
                              value={editKeyLabel}
                              onChange={(e) => setEditKeyLabel(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium mb-1">المزود</label>
                            <select
                              value={editKeyProvider}
                              onChange={(e) => setEditKeyProvider(e.target.value as VaultAiProvider)}
                              className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            >
                              <option value="groq">Groq</option>
                              <option value="gemini">Google Gemini</option>
                              <option value="openai_compatible">OpenAI-Compatible</option>
                            </select>
                          </div>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium mb-1">
                            مفتاح API الجديد (اتركه فارغاً للإبقاء على المفتاح الحالي)
                          </label>
                          <TokenInputWithPaste
                            value={editKeySecret}
                            onChangeValue={setEditKeySecret}
                            isSecret
                            showSecret={showEditKeySecret}
                            onToggleSecret={() => setShowEditKeySecret((p) => !p)}
                            placeholder={editKeyProvider === 'groq' ? 'gsk_...' : 'AIza...'}
                            className="py-1.5 text-xs"
                            ariaLabel="مفتاح API الجديد"
                          />
                        </div>
                        {editKeyProvider === 'openai_compatible' && (
                          <div>
                            <label className="block text-[11px] font-medium mb-1">Base URL (HTTPS)</label>
                            <TokenInputWithPaste
                              inputType="url"
                              value={editKeyBaseUrl}
                              onChangeValue={setEditKeyBaseUrl}
                              className="py-1.5 text-xs"
                              ariaLabel="Base URL"
                            />
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-medium mb-1">النموذج</label>
                            <input
                              type="text"
                              dir="ltr"
                              value={editKeyModel}
                              onChange={(e) => setEditKeyModel(e.target.value)}
                              placeholder="اختياري"
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium mb-1">الأولوية</label>
                            <input
                              type="number"
                              min={1}
                              max={999}
                              value={editKeyPriority}
                              onChange={(e) => setEditKeyPriority(Number(e.target.value))}
                              className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                        </div>
                        <ExtraFieldsEditor
                          fields={editKeyExtraFields}
                          onChange={setEditKeyExtraFields}
                          title="حقول إضافية لمفتاح الـ API (اختياري)"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingKeyId(null)}
                            className="px-3 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
                          >
                            إلغاء
                          </button>
                          <button
                            type="submit"
                            disabled={busyAction === `edit-key-${k.id}`}
                            className="px-3.5 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                          >
                            {busyAction === `edit-key-${k.id}` ? 'جاري الحفظ والفحص...' : 'حفظ وفحص المفتاح'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add AI Key Form */}
        <form
          onSubmit={handleAddAiKey}
          className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Plus className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <h3 className="text-base font-bold">إضافة أي مفتاح AI مجاني (API / Token)</h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            اختر أي مزود مجاني بنقرة واحدة أو الصق أي رابط API متوافق مع OpenAI — وسيقوم النظام بفحصه وتشغيله تلقائياً بدون الحاجة لـ Gemini.
          </p>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              اختيار سريع للمزودات المجانية:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {FREE_AI_CLIENT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setKeyProvider(preset.provider);
                    setKeyLabel(preset.label);
                    setKeyBaseUrl(preset.provider === 'openai_compatible' ? preset.baseUrl : '');
                    setKeyModel(preset.defaultModel);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium bg-stone-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/40 hover:border-teal-600 border border-stone-200 dark:border-slate-700 rounded-lg transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">مزود الذكاء الاصطناعي</label>
            <select
              value={keyProvider}
              onChange={(e) => setKeyProvider(e.target.value as VaultAiProvider)}
              className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            >
              <option value="groq">Groq (مجاني فائق السرعة)</option>
              <option value="openai_compatible">أي API مجاني متوافق مع OpenAI (OpenRouter / Cerebras / HF / مخصص)</option>
              <option value="gemini">Google Gemini (اختياري)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">اسم تعريفي للمفتاح</label>
            <input
              type="text"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              placeholder="مثال: Groq حساب #2 أو Gemini الاحتياطي"
              className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">مفتاح API / Token (يدعم اللصق المباشر)</label>
            <TokenInputWithPaste
              required
              value={keySecret}
              onChangeValue={setKeySecret}
              isSecret
              showSecret={showKeySecret}
              onToggleSecret={() => setShowKeySecret((p) => !p)}
              placeholder={keyProvider === 'groq' ? 'gsk_...' : 'AIza...'}
              ariaLabel="مفتاح API"
            />
          </div>

          {keyProvider === 'openai_compatible' && (
            <div>
              <label className="block text-xs font-medium mb-1">رابط Base URL (HTTPS)</label>
              <TokenInputWithPaste
                required
                inputType="url"
                value={keyBaseUrl}
                onChangeValue={setKeyBaseUrl}
                placeholder="https://openrouter.ai/api/v1"
                ariaLabel="رابط Base URL"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">النموذج (اختياري)</label>
              <input
                type="text"
                dir="ltr"
                value={keyModel}
                onChange={(e) => setKeyModel(e.target.value)}
                placeholder={keyProvider === 'groq' ? 'llama-3.3-70b-versatile' : 'default'}
                className="w-full px-3 py-2 text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">الأولوية</label>
              <input
                type="number"
                min={1}
                max={999}
                value={keyPriority}
                onChange={(e) => setKeyPriority(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <ExtraFieldsEditor
            fields={keyExtraFields}
            onChange={setKeyExtraFields}
            title="حقول إضافية لمفتاح الـ API (اختياري)"
          />

          <button
            type="submit"
            disabled={busyAction === 'add-key'}
            className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
          >
            {busyAction === 'add-key' ? 'جاري التشفير والفحص...' : 'إضافة وتشفير المفتاح'}
          </button>
        </form>
      </section>
      )}

      {/* Free AI Models Explorer & Live Per-Model Tester */}
      {sectionTab === 'models' && (
        <section className="space-y-5">
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h3 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-slate-50">
                <Sparkles className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                دليل وفحص جميع نماذج الذكاء الاصطناعي المجانية (Groq و OpenRouter والمزودات المجانية)
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                اضغط «فحص كل النماذج المجانية الآن» للتجربة الحية المباشرة لكل نموذج على حدة (بما فيها كل نماذج Groq المتوفرة)، ومعرفة أي نموذج يعمل حالياً وأيها متوقف أو محدود، واعتماد أي نموذج شغال بنقرة واحدة.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleProbeFreeModels()}
                disabled={Boolean(probingProviderId) || freeModelsLoading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
              >
                <SearchCheck className="w-4 h-4" />
                {probingProviderId === '__ALL__'
                  ? 'جاري الفحص الحقيقي لكل النماذج...'
                  : 'فحص كل النماذج المجانية الآن'}
              </button>
              <button
                type="button"
                onClick={() => fetchFreeModels()}
                disabled={freeModelsLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${freeModelsLoading ? 'animate-spin' : ''}`} />
                تحديث
              </button>
            </div>
          </div>

          {freeModelsLoading && !freeModelsReport ? (
            <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-500">
              جاري تحميل قائمة النماذج المجانية وفحص حالة المفاتيح...
            </div>
          ) : (
            <div className="space-y-5">
              {(freeModelsReport?.providers || []).map((prov) => {
                const workingCount = prov.models.filter((m) => m.status === 'working').length;
                const isProbingThis =
                  probingProviderId === prov.providerId || probingProviderId === '__ALL__';
                return (
                  <div
                    key={prov.providerId}
                    className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-100 dark:border-slate-800">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {prov.providerLabel}
                          </h4>
                          {prov.hasKey ? (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              مربوط: {prov.activeKeyLabel || 'مفتاح نشط'}
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              غير مربوط بمفتاح بعد
                            </span>
                          )}
                          {typeof prov.liveListedCount === 'number' && prov.liveListedCount > 0 && (
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-stone-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300">
                              متاح في الحساب: {prov.liveListedCount} نموذج
                            </span>
                          )}
                          {workingCount > 0 && (
                            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              يعمل الآن: {workingCount}
                            </span>
                          )}
                        </div>
                        {prov.baseUrl && (
                          <div dir="ltr" className="text-[11px] font-mono text-slate-400 text-right">
                            {prov.baseUrl}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {prov.hasKey ? (
                          <button
                            type="button"
                            onClick={() => handleProbeFreeModels(prov.providerId)}
                            disabled={Boolean(probingProviderId)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 disabled:opacity-50 rounded-lg"
                          >
                            <Activity className={`w-3.5 h-3.5 ${isProbingThis ? 'animate-spin' : ''}`} />
                            {isProbingThis ? 'جاري الفحص...' : `فحص نماذج ${prov.providerLabel}`}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const preset = FREE_AI_CLIENT_PRESETS.find((p) => p.id === prov.providerId);
                              if (preset) {
                                setKeyProvider(preset.provider);
                                setKeyLabel(preset.label);
                                setKeyBaseUrl(preset.provider === 'openai_compatible' ? preset.baseUrl : '');
                                setKeyModel(preset.defaultModel);
                              }
                              setSectionTab('ai');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            إضافة مفتاح {prov.providerLabel}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {prov.models.map((m) => {
                        const statusText =
                          m.status === 'working'
                            ? `شغال الآن${m.latencyMs ? ` (${m.latencyMs}ms)` : ''}`
                            : m.status === 'rate_limited'
                              ? 'مضغوط (429)'
                              : m.status === 'failed'
                                ? 'غير شغال حالياً'
                                : m.status === 'no_key'
                                  ? 'بانتظار المفتاح'
                                  : 'جاهز للفحص';
                        const statusColor =
                          m.status === 'working'
                            ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                            : m.status === 'rate_limited'
                              ? 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
                              : m.status === 'failed'
                                ? 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'
                                : 'text-slate-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-800';
                        const kindLabel =
                          m.kind === 'vision' ? 'رؤية وصور' : m.kind === 'audio' ? 'تفريغ صوت' : 'دردشة سريعة';

                        return (
                          <div
                            key={`${prov.providerId}_${m.id}`}
                            className={`p-3.5 rounded-xl border space-y-2 flex flex-col justify-between ${statusColor}`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-bold truncate">{m.title}</div>
                                  <div dir="ltr" className="text-[11px] font-mono opacity-80 truncate text-right">
                                    {m.id}
                                  </div>
                                </div>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-950/70 border border-current/20 shrink-0">
                                  {kindLabel}
                                </span>
                              </div>
                              <p className="text-[11px] opacity-85 leading-relaxed">{m.freeTierNote}</p>
                              {m.error && (
                                <p className="text-[10px] text-rose-700 dark:text-rose-300 break-words">
                                  {m.error}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-current/15">
                              <span className="text-[11px] font-semibold inline-flex items-center gap-1">
                                {m.status === 'working' && <CheckCircle2 className="w-3.5 h-3.5" />}
                                {m.status === 'failed' && <XCircle className="w-3.5 h-3.5" />}
                                {statusText}
                              </span>
                              {prov.hasKey && prov.activeKeyId && m.kind !== 'audio' && (
                                <button
                                  type="button"
                                  disabled={m.isActiveOnKey || busyAction === `adopt-model-${m.id}`}
                                  onClick={() =>
                                    handleAdoptFreeModel(prov.activeKeyId!, m.id, prov.providerLabel)
                                  }
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors ${
                                    m.isActiveOnKey
                                      ? 'bg-emerald-700 text-white opacity-90 cursor-default'
                                      : 'bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 border border-stone-300 dark:border-slate-700 hover:border-teal-600'
                                  }`}
                                >
                                  {m.isActiveOnKey
                                    ? 'معتمد حالياً'
                                    : busyAction === `adopt-model-${m.id}`
                                      ? 'جاري الحفظ...'
                                      : 'اعتماد النموذج'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* AI Error Specialist & Code Generator */}
      {sectionTab === 'diagnose' && (
      <section className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-400 shrink-0">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                مصلح الأخطاء ومولّد الأكواد بالذكاء الاصطناعي (AI)
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed mt-0.5">
                الصق أي رسالة خطأ من Supabase أو مفاتيح الـ API أو اطلب إنشاء أي كود SQL / TypeScript
                مطلوب للمتجر وسيقوم الذكاء الاصطناعي بتشخيصه وتوليد الكود الجاهز للتنفيذ فوراً.
              </p>
            </div>
          </div>
          {diagResult && (
            <span className="text-[11px] font-mono px-2.5 py-1 bg-stone-100 dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-lg text-slate-600 dark:text-slate-300">
              المحرك: {diagResult.engine}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAiDiagnose();
            }}
            className="lg:col-span-5 space-y-3"
          >
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium mb-1">نطاق المشكلة أو الكود</label>
                <select
                  value={diagContextType}
                  onChange={(e) =>
                    setDiagContextType(e.target.value as 'supabase' | 'ai_key' | 'general')
                  }
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="supabase">قاعدة بيانات Supabase / SQL</option>
                  <option value="ai_key">مفاتيح الذكاء (Gemini / Groq)</option>
                  <option value="general">إنشاء كود مخصص أو خطأ عام</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">العنصر المستهدف (اختياري)</label>
                <input
                  type="text"
                  value={diagTargetLabel}
                  onChange={(e) => setDiagTargetLabel(e.target.value)}
                  placeholder="مثال: store_inquiries"
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">رسالة الخطأ (إن وجدت)</label>
              <textarea
                rows={3}
                dir="ltr"
                value={diagErrorText}
                onChange={(e) => setDiagErrorText(e.target.value)}
                placeholder='مثال: {"code":"42501","hint":"GRANT SELECT ON public.store_inquiries..."}'
                className="w-full px-3 py-2 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">وصف الحل أو الكود المطلوب إنشاؤه</label>
              <textarea
                rows={2}
                value={diagTaskPrompt}
                onChange={(e) => setDiagTaskPrompt(e.target.value)}
                placeholder="مثال: أنشئ كود SQL لإصلاح صلاحيات الجداول أو كود ربط ميزة جديدة..."
                className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={busyAction === 'ai-diagnose'}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              {busyAction === 'ai-diagnose'
                ? 'جاري التشخيص وكتابة الكود...'
                : 'تشخيص الخطأ وتوليد الكود الحل'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl p-4 min-h-[240px] flex flex-col justify-between">
            {!diagResult ? (
              <div className="m-auto text-center space-y-2 max-w-md py-6">
                <Code2 className="w-8 h-8 text-teal-600 mx-auto opacity-80" />
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  المختص الذكي جاهز لاكتشاف الأعطال وتوليد الأكواد
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  اضغط على زر "إصلاح بالذكاء" بجانب أي قاعدة بيانات أو مفتاح به خطأ، أو اكتب طلبك
                  في النموذج المجاور لإنشاء الكود المناسب فوراً.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-teal-700 dark:text-teal-400">
                    التشخيص الفني:
                  </div>
                  <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                    {diagResult.diagnosis}
                  </p>
                </div>

                {diagResult.fixSteps.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      خطوات التنفيذ المقترحة:
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300">
                      {diagResult.fixSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {diagResult.generatedCode && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        الكود المُولّد ({diagResult.codeLanguage.toUpperCase()})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(diagResult.generatedCode).catch(() => {});
                          setDiagCopied(true);
                          window.setTimeout(() => setDiagCopied(false), 1800);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                      >
                        {diagCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {diagCopied ? 'تم النسخ' : 'نسخ الكود'}
                      </button>
                    </div>
                    <pre
                      dir="ltr"
                      className="p-3 bg-stone-950 text-stone-100 rounded-lg text-[11px] font-mono overflow-x-auto max-h-60"
                    >
                      {diagResult.generatedCode}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
      )}

      {/* Backup, Full Vault Export & Google Drive File Manager */}
      {sectionTab === 'backup' && (
        <BackupAndDriveHub
          adminToken={adminToken}
          googleUser={googleUser}
          onConnectGoogleDrive={
            onConnectGoogleDrive || (async () => null)
          }
          products={products}
          orders={orders}
          inquiries={inquiries}
          storeProfile={storeProfile}
          onVaultRestored={async () => {
            await fetchVaultState();
            await onVaultChanged();
          }}
          onOpenFreeCloudTab={onOpenFreeCloudTab}
          onAdminSessionInvalid={onAdminSessionInvalid}
        />
      )}
    </div>
  );
}
