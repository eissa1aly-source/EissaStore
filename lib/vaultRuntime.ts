export type VaultAiProvider = 'gemini' | 'groq' | 'openai_compatible';
export type AiKeyStatus = 'healthy' | 'rate_limited' | 'error' | 'untested';
export type DbHealthStatus = 'active' | 'nearly_full' | 'full' | 'unreachable' | 'untested';

export interface VaultEnvHints {
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  CEREBRAS_API_KEY?: string;
  SAMBANOVA_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  HUGGINGFACE_API_KEY?: string;
  HF_TOKEN?: string;
  NVIDIA_API_KEY?: string;
  TOGETHER_API_KEY?: string;
  FIREWORKS_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  OPENAI_COMPATIBLE_API_KEY?: string;
  OPENAI_COMPATIBLE_BASE_URL?: string;
  OPENAI_BASE_URL?: string;
  OPENAI_API_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  VAULT_MASTER_KEY?: string;
  SESSION_SECRET?: string;
  ADMIN_PASSWORD?: string;
  META_VERIFY_TOKEN?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  FACEBOOK_PAGE_ACCESS_TOKEN?: string;
  FACEBOOK_PAGE_ID?: string;
}

export interface VaultExtraField {
  id: string;
  key: string;
  value: string;
  isSecret: boolean;
}

export interface PublicVaultExtraFieldView {
  id: string;
  key: string;
  maskedValue: string;
  isSecret: boolean;
}

export type VaultVariableCategory = 'api' | 'token' | 'payment' | 'cloud' | 'channel' | 'other';

export interface VaultCustomVariableRecord {
  id: string;
  name: string;
  label: string;
  category: VaultVariableCategory;
  value: string;
  isSecret: boolean;
  notes?: string;
  extraFields: VaultExtraField[];
  updatedAt: number;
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

export interface VaultAiKeyRecord {
  id: string;
  label: string;
  provider: VaultAiProvider;
  apiKey: string;
  baseUrl?: string;
  model?: string;
  priority: number;
  enabled: boolean;
  usageCount: number;
  lastStatus: AiKeyStatus;
  lastError?: string;
  lastCheckedAt?: number;
  extraFields?: VaultExtraField[];
}

export interface VaultDatabaseRecord {
  id: string;
  label: string;
  engine: 'supabase';
  projectUrl: string;
  apiKey: string;
  capacityLimitMb: number;
  usedBytes: number;
  recordCount: number;
  reachable: boolean | null;
  tablesReady: boolean | null;
  latencyMs: number | null;
  status: DbHealthStatus;
  priority: number;
  autoFailover: boolean;
  lastCheckedAt?: number;
  lastError?: string;
}

export interface MetaChannelsConfig {
  metaVerifyToken?: string;
  whatsappAccessToken?: string;
  whatsappPhoneNumberId?: string;
  facebookPageAccessToken?: string;
  facebookPageId?: string;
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
  source: {
    verifyToken: 'vault' | 'env' | 'none';
    whatsapp: 'vault' | 'env' | 'none';
    facebook: 'vault' | 'env' | 'none';
  };
}

export interface VaultSecretsPayload {
  aiKeys: VaultAiKeyRecord[];
  databases: VaultDatabaseRecord[];
  replacedEnvIds?: string[];
  metaChannels?: MetaChannelsConfig;
  customVariables?: VaultCustomVariableRecord[];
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
  extraFields: PublicVaultExtraFieldView[];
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

export interface StoreProductRecord {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  price: number;
  currency: string;
  stock: number;
  sku: string;
  description: string;
  hasLocalImage: boolean;
  staticImageUrl: string;
}

export interface StoreOrderRecord {
  id: string;
  ownerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  channel: string;
  status: string;
  totalAmount: number;
  currency: string;
  itemCount: number;
  itemsSummary: string;
}

export interface StoreInquiryRecord {
  id: string;
  ownerId: string;
  channel: string;
  customerName: string;
  customerMessage: string;
  aiReply: string;
  status: string;
}

export function createVaultId(prefix: string): string {
  const rand = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now()}_${hex}`;
}

export function maskSecret(raw: string): string {
  const s = raw.trim();
  if (!s) return '••••';
  if (s.length <= 8) return `${s.slice(0, 2)}••••`;
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(secretMaterial: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`eissa-aly-vault:${secretMaterial}`),
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export function getMasterKeyMaterial(env: VaultEnvHints, fallbackKey: string): string {
  return (
    (env.VAULT_MASTER_KEY || '').trim() ||
    (env.SESSION_SECRET || '').trim() ||
    (env.ADMIN_PASSWORD || '').trim() ||
    (env.SUPABASE_SERVICE_ROLE_KEY || '').trim() ||
    fallbackKey
  );
}

export async function encryptVaultPayload(
  payload: VaultSecretsPayload,
  masterSecret: string,
): Promise<string> {
  const key = await deriveAesKey(masterSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes);
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptVaultPayload(
  encryptedBlob: string,
  masterSecret: string,
): Promise<VaultSecretsPayload> {
  if (!encryptedBlob.startsWith('v1:')) {
    throw new Error('صيغة الخزنة المشفرة غير صالحة.');
  }
  const parts = encryptedBlob.split(':');
  if (parts.length !== 3) {
    throw new Error('تعذر قراءة الخزنة المشفرة.');
  }
  const iv = base64ToBytes(parts[1]);
  const cipher = base64ToBytes(parts[2]);
  const key = await deriveAesKey(masterSecret);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf)) as Partial<VaultSecretsPayload>;
  return {
    aiKeys: Array.isArray(parsed.aiKeys) ? parsed.aiKeys : [],
    databases: Array.isArray(parsed.databases) ? parsed.databases : [],
    replacedEnvIds: Array.isArray(parsed.replacedEnvIds) ? parsed.replacedEnvIds : [],
    metaChannels:
      parsed.metaChannels && typeof parsed.metaChannels === 'object'
        ? parsed.metaChannels
        : undefined,
    customVariables: Array.isArray(parsed.customVariables) ? parsed.customVariables : [],
  };
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1'
  ) {
    return true;
  }
  // Block any raw IPv4 or IPv6 literal to prevent loopback/private/link-local SSRF
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    return true;
  }
  return false;
}

export function validateSupabaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('رابط مشروع Supabase غير صالح.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('يجب أن يبدأ رابط Supabase بـ https:// فقط.');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('عنوان الخادم غير مسموح به.');
  }
  if (!/^[a-z0-9-]+\.supabase\.(co|in)$/i.test(parsed.hostname)) {
    throw new Error('يجب أن يكون النطاق من Supabase الرسمي مثل https://xxxx.supabase.co');
  }
  return `${parsed.protocol}//${parsed.hostname}`;
}

export function validateCustomAiBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('رابط مزود الذكاء الاصطناعي غير صالح.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('يجب أن يستخدم رابط المزود بروتوكول https:// فقط.');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new Error('عنوان المزود غير مسموح به لأسباب أمنية.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${cleanPath}`;
}

export function sanitizeExtraFields(raw: unknown): VaultExtraField[] {
  if (!Array.isArray(raw)) return [];
  const out: VaultExtraField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { id?: unknown; key?: unknown; value?: unknown; isSecret?: unknown };
    const cleanKey = typeof obj.key === 'string' ? obj.key.trim().slice(0, 80) : '';
    const cleanVal = typeof obj.value === 'string' ? obj.value.trim().slice(0, 1024) : '';
    if (!cleanKey) continue;
    const cleanId =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : createVaultId('fld');
    out.push({
      id: cleanId,
      key: cleanKey,
      value: cleanVal,
      isSecret: obj.isSecret !== false,
    });
    if (out.length >= 12) break;
  }
  return out;
}

export function sanitizeCustomVarName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_.-]/g, '')
    .slice(0, 80);
}

export function toPublicExtraFieldView(field: VaultExtraField): PublicVaultExtraFieldView {
  return {
    id: field.id,
    key: field.key,
    maskedValue: field.isSecret ? maskSecret(field.value) : field.value,
    isSecret: field.isSecret,
  };
}

export function toPublicCustomVariableView(rec: VaultCustomVariableRecord): PublicCustomVariableView {
  return {
    id: rec.id,
    name: rec.name,
    label: rec.label,
    category: rec.category,
    maskedValue: rec.isSecret ? maskSecret(rec.value) : rec.value,
    isSecret: rec.isSecret,
    notes: rec.notes,
    extraFields: (rec.extraFields || []).map(toPublicExtraFieldView),
    updatedAt: rec.updatedAt,
  };
}

export function buildSystemEnvVariablesView(
  vault: VaultSecretsPayload,
  env: VaultEnvHints,
): SystemEnvVariableView[] {
  const replaced = vault.replacedEnvIds || [];
  const metaEff = resolveEffectiveMetaChannels(vault.metaChannels, env);

  const geminiVault = vault.aiKeys.find((k) => k.provider === 'gemini' && k.enabled);
  const geminiEnv = !replaced.includes('env_gemini') ? (env.GEMINI_API_KEY || '').trim() : '';

  const groqVault = vault.aiKeys.find((k) => k.provider === 'groq' && k.enabled);
  const groqEnv = !replaced.includes('env_groq') ? (env.GROQ_API_KEY || '').trim() : '';

  const supaVault = vault.databases[0];
  const supaEnvUrl = !replaced.includes('env_supabase') ? (env.SUPABASE_URL || '').trim() : '';
  const supaEnvKey = !replaced.includes('env_supabase')
    ? (env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
    : '';

  const rows: SystemEnvVariableView[] = [
    {
      key: 'GEMINI_API_KEY',
      label: 'مفتاح Google Gemini للذكاء والصور',
      category: 'ai',
      configured: Boolean(geminiVault || geminiEnv),
      source: geminiVault ? 'vault' : geminiEnv ? 'env' : 'none',
      maskedPreview: geminiVault
        ? maskSecret(geminiVault.apiKey)
        : geminiEnv
          ? maskSecret(geminiEnv)
          : '',
    },
    {
      key: 'GROQ_API_KEY',
      label: 'مفتاح Groq للرد السريع والصوت',
      category: 'ai',
      configured: Boolean(groqVault || groqEnv),
      source: groqVault ? 'vault' : groqEnv ? 'env' : 'none',
      maskedPreview: groqVault ? maskSecret(groqVault.apiKey) : groqEnv ? maskSecret(groqEnv) : '',
    },
    {
      key: 'SUPABASE_URL',
      label: 'رابط مشروع Supabase الأساسي',
      category: 'database',
      configured: Boolean(supaVault?.projectUrl || supaEnvUrl),
      source: supaVault ? 'vault' : supaEnvUrl ? 'env' : 'none',
      maskedPreview: supaVault?.projectUrl || supaEnvUrl || '',
    },
    {
      key: 'SUPABASE_SERVICE_ROLE_KEY',
      label: 'مفتاح صلاحية Supabase السري (sb_secret_ / service_role)',
      category: 'database',
      configured: Boolean(supaVault?.apiKey || supaEnvKey),
      source: supaVault ? 'vault' : supaEnvKey ? 'env' : 'none',
      maskedPreview: supaVault
        ? maskSecret(supaVault.apiKey)
        : supaEnvKey
          ? maskSecret(supaEnvKey)
          : '',
    },
    {
      key: 'META_VERIFY_TOKEN',
      label: 'توكن التحقق من Webhook فيسبوك وواتساب',
      category: 'channel',
      configured: Boolean(metaEff.metaVerifyToken),
      source: metaEff.source.verifyToken,
      maskedPreview: metaEff.metaVerifyToken ? maskSecret(metaEff.metaVerifyToken) : '',
    },
    {
      key: 'WHATSAPP_ACCESS_TOKEN',
      label: 'توكن WhatsApp Cloud API للإرسال الآلي',
      category: 'channel',
      configured: Boolean(metaEff.whatsappAccessToken),
      source: metaEff.source.whatsapp,
      maskedPreview: metaEff.whatsappAccessToken ? maskSecret(metaEff.whatsappAccessToken) : '',
    },
    {
      key: 'WHATSAPP_PHONE_NUMBER_ID',
      label: 'معرّف رقم واتساب للأعمال (Phone Number ID)',
      category: 'channel',
      configured: Boolean(metaEff.whatsappPhoneNumberId),
      source: metaEff.source.whatsapp,
      maskedPreview: metaEff.whatsappPhoneNumberId || '',
    },
    {
      key: 'FACEBOOK_PAGE_ACCESS_TOKEN',
      label: 'توكن صفحة فيسبوك للرد التلقائي',
      category: 'channel',
      configured: Boolean(metaEff.facebookPageAccessToken),
      source: metaEff.source.facebook,
      maskedPreview: metaEff.facebookPageAccessToken
        ? maskSecret(metaEff.facebookPageAccessToken)
        : '',
    },
    {
      key: 'FACEBOOK_PAGE_ID',
      label: 'معرّف صفحة فيسبوك الرقمي',
      category: 'channel',
      configured: Boolean(metaEff.facebookPageId),
      source: metaEff.source.facebook,
      maskedPreview: metaEff.facebookPageId || '',
    },
    {
      key: 'ADMIN_PASSWORD',
      label: 'كلمة مرور لوحة تحكم الأدمن',
      category: 'security',
      configured: Boolean((env.ADMIN_PASSWORD || '').trim()),
      source: (env.ADMIN_PASSWORD || '').trim() ? 'env' : 'none',
      maskedPreview: (env.ADMIN_PASSWORD || '').trim() ? '••••••••' : '',
    },
    {
      key: 'VAULT_MASTER_KEY',
      label: 'مفتاح التشفير الرئيسي للخزنة (AES-256-GCM)',
      category: 'security',
      configured: Boolean((env.VAULT_MASTER_KEY || '').trim()),
      source: (env.VAULT_MASTER_KEY || '').trim() ? 'env' : 'none',
      maskedPreview: (env.VAULT_MASTER_KEY || '').trim() ? '••••••••' : '',
    },
    {
      key: 'SESSION_SECRET',
      label: 'مفتاح توقيع جلسات الأدمن',
      category: 'security',
      configured: Boolean((env.SESSION_SECRET || '').trim()),
      source: (env.SESSION_SECRET || '').trim() ? 'env' : 'none',
      maskedPreview: (env.SESSION_SECRET || '').trim() ? '••••••••' : '',
    },
  ];

  return rows;
}

export function toPublicAiKeyView(
  rec: VaultAiKeyRecord,
  source: 'env' | 'vault',
): PublicAiKeyView {
  return {
    id: rec.id,
    label: rec.label,
    provider: rec.provider,
    baseUrl: rec.baseUrl,
    model: rec.model,
    maskedKey: maskSecret(rec.apiKey),
    enabled: rec.enabled,
    priority: rec.priority,
    usageCount: rec.usageCount,
    lastStatus: rec.lastStatus,
    lastError: rec.lastError,
    lastCheckedAt: rec.lastCheckedAt,
    source,
    extraFields: (rec.extraFields || []).map(toPublicExtraFieldView),
  };
}

export function toPublicDatabaseView(
  rec: VaultDatabaseRecord,
  source: 'env' | 'vault',
): PublicDatabaseView {
  let hostDisplay = rec.projectUrl;
  try {
    hostDisplay = new URL(rec.projectUrl).hostname;
  } catch {
    // keep raw
  }
  const limitBytes = Math.max(1, rec.capacityLimitMb) * 1024 * 1024;
  const usedMb = Number((rec.usedBytes / (1024 * 1024)).toFixed(3));
  const usagePercent = Math.min(100, Number(((rec.usedBytes / limitBytes) * 100).toFixed(2)));
  return {
    id: rec.id,
    label: rec.label,
    engine: 'supabase',
    hostDisplay,
    maskedKey: maskSecret(rec.apiKey),
    capacityLimitMb: rec.capacityLimitMb,
    usedBytes: rec.usedBytes,
    usedMb,
    usagePercent,
    recordCount: rec.recordCount,
    reachable: rec.reachable,
    tablesReady: rec.tablesReady,
    latencyMs: rec.latencyMs,
    status: rec.status,
    priority: rec.priority,
    autoFailover: rec.autoFailover,
    lastCheckedAt: rec.lastCheckedAt,
    lastError: rec.lastError,
    source,
  };
}

export interface FreeAiPresetSpec {
  id: string;
  envKeys: string[];
  provider: VaultAiProvider;
  label: string;
  baseUrl?: string;
  chatModel: string;
  visionModel?: string;
}

export const FREE_AI_PROVIDER_PRESETS: FreeAiPresetSpec[] = [
  {
    id: 'groq',
    envKeys: ['GROQ_API_KEY'],
    provider: 'groq',
    label: 'Groq (مجاني سريع)',
    baseUrl: 'https://api.groq.com/openai/v1',
    chatModel: 'llama-3.3-70b-versatile',
    visionModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
  },
  {
    id: 'openrouter',
    envKeys: ['OPENROUTER_API_KEY'],
    provider: 'openai_compatible',
    label: 'OpenRouter (مجاني :free)',
    baseUrl: 'https://openrouter.ai/api/v1',
    chatModel: 'meta-llama/llama-3.3-70b-instruct:free',
    visionModel: 'google/gemma-3-27b-it:free',
  },
  {
    id: 'cerebras',
    envKeys: ['CEREBRAS_API_KEY'],
    provider: 'openai_compatible',
    label: 'Cerebras (مجاني)',
    baseUrl: 'https://api.cerebras.ai/v1',
    chatModel: 'llama-3.3-70b',
  },
  {
    id: 'sambanova',
    envKeys: ['SAMBANOVA_API_KEY'],
    provider: 'openai_compatible',
    label: 'SambaNova (مجاني + صور)',
    baseUrl: 'https://api.sambanova.ai/v1',
    chatModel: 'Meta-Llama-3.3-70B-Instruct',
    visionModel: 'Llama-3.2-11B-Vision-Instruct',
  },
  {
    id: 'mistral',
    envKeys: ['MISTRAL_API_KEY'],
    provider: 'openai_compatible',
    label: 'Mistral AI (مجاني + صور)',
    baseUrl: 'https://api.mistral.ai/v1',
    chatModel: 'mistral-small-latest',
    visionModel: 'pixtral-12b-2409',
  },
  {
    id: 'huggingface',
    envKeys: ['HUGGINGFACE_API_KEY', 'HF_TOKEN'],
    provider: 'openai_compatible',
    label: 'Hugging Face (مجاني)',
    baseUrl: 'https://router.huggingface.co/v1',
    chatModel: 'Qwen/Qwen2.5-72B-Instruct',
    visionModel: 'Qwen/Qwen2.5-VL-7B-Instruct',
  },
  {
    id: 'nvidia',
    envKeys: ['NVIDIA_API_KEY'],
    provider: 'openai_compatible',
    label: 'NVIDIA NIM (مجاني)',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    chatModel: 'meta/llama-3.3-70b-instruct',
  },
  {
    id: 'together',
    envKeys: ['TOGETHER_API_KEY'],
    provider: 'openai_compatible',
    label: 'Together AI (مجاني)',
    baseUrl: 'https://api.together.xyz/v1',
    chatModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free',
  },
  {
    id: 'fireworks',
    envKeys: ['FIREWORKS_API_KEY'],
    provider: 'openai_compatible',
    label: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    chatModel: 'accounts/fireworks/models/llama-v3p3-70b-instruct',
  },
  {
    id: 'deepseek',
    envKeys: ['DEEPSEEK_API_KEY'],
    provider: 'openai_compatible',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    chatModel: 'deepseek-chat',
  },
  {
    id: 'gemini',
    envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    provider: 'gemini',
    label: 'Google Gemini',
    chatModel: 'gemini-4-hydrogen',
    visionModel: 'gemini-4-hydrogen',
  },
];

export function detectFreeAiPresetFromVar(
  rawKeyName: string,
  rawValue: string,
  explicitBaseUrl?: string,
): { provider: VaultAiProvider; baseUrl?: string; model: string; label: string } | null {
  const upper = rawKeyName.trim().toUpperCase();
  const val = rawValue.trim();
  if (!val || val.length < 8) return null;

  for (const preset of FREE_AI_PROVIDER_PRESETS) {
    if (preset.envKeys.some((prefix) => upper === prefix || upper.startsWith(`${prefix}_`))) {
      return {
        provider: preset.provider,
        baseUrl: preset.baseUrl,
        model: preset.chatModel,
        label: preset.label,
      };
    }
  }

  // Value prefix auto-detection when user enters a custom variable name
  if (val.startsWith('gsk_')) {
    return {
      provider: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      model: 'llama-3.3-70b-versatile',
      label: `${rawKeyName} (Groq)`,
    };
  }
  if (val.startsWith('sk-or-')) {
    return {
      provider: 'openai_compatible',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      label: `${rawKeyName} (OpenRouter)`,
    };
  }
  if (val.startsWith('csk-')) {
    return {
      provider: 'openai_compatible',
      baseUrl: 'https://api.cerebras.ai/v1',
      model: 'llama-3.3-70b',
      label: `${rawKeyName} (Cerebras)`,
    };
  }
  if (val.startsWith('hf_')) {
    return {
      provider: 'openai_compatible',
      baseUrl: 'https://router.huggingface.co/v1',
      model: 'Qwen/Qwen2.5-72B-Instruct',
      label: `${rawKeyName} (HuggingFace)`,
    };
  }
  if (val.startsWith('nvapi-')) {
    return {
      provider: 'openai_compatible',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      model: 'meta/llama-3.3-70b-instruct',
      label: `${rawKeyName} (NVIDIA NIM)`,
    };
  }
  if (val.startsWith('AIza')) {
    return {
      provider: 'gemini',
      model: 'gemini-4-hydrogen',
      label: `${rawKeyName} (Gemini)`,
    };
  }

  if (
    explicitBaseUrl &&
    (upper.includes('OPENAI') || upper.includes('AI_KEY') || upper.includes('LLM'))
  ) {
    try {
      const cleanBase = validateCustomAiBaseUrl(explicitBaseUrl);
      return {
        provider: 'openai_compatible',
        baseUrl: cleanBase,
        model: 'gpt-4o-mini',
        label: rawKeyName,
      };
    } catch {
      return null;
    }
  }

  if (upper.startsWith('OPENAI_COMPATIBLE_API_KEY') && explicitBaseUrl) {
    try {
      const cleanBase = validateCustomAiBaseUrl(explicitBaseUrl);
      return {
        provider: 'openai_compatible',
        baseUrl: cleanBase,
        model: 'gpt-4o-mini',
        label: rawKeyName,
      };
    } catch {
      return null;
    }
  }

  return null;
}

const IGNORED_DYNAMIC_ENV_KEYS = new Set([
  'ADMIN_PASSWORD',
  'SESSION_SECRET',
  'VAULT_MASTER_KEY',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'META_VERIFY_TOKEN',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'FACEBOOK_PAGE_ACCESS_TOKEN',
  'FACEBOOK_PAGE_ID',
  'NODE_ENV',
  'PORT',
  'PATH',
  'HOME',
  'PWD',
  'SHELL',
  'TERM',
  'USER',
  'HOSTNAME',
  'LANG',
  'SHLVL',
  'OLDPWD',
  'TMPDIR',
  'COLORTERM',
  'EDITOR',
  'PAGER',
]);

function isSystemShellEnvKey(key: string): boolean {
  return /^(npm_|NODE_|NVM_|VSCODE_|XDG_|LC_|LS_COLORS|COLORFGBG|DEBIAN_|GNOME_|QT_|GTK_|DBUS_|SSH_|GPG_|TERM_|CLOUDFLARE_INTERNAL)/i.test(
    key,
  );
}

export function mergeDynamicEnvIntoHints(
  baseHints: VaultEnvHints,
  rawEnv: Record<string, unknown>,
): VaultEnvHints & Record<string, string | undefined> {
  const out: Record<string, string | undefined> = { ...baseHints };
  for (const [k, v] of Object.entries(rawEnv || {})) {
    if (typeof v !== 'string') continue;
    const val = v.trim();
    if (!val || val.length < 4) continue;
    if (IGNORED_DYNAMIC_ENV_KEYS.has(k.toUpperCase()) || isSystemShellEnvKey(k)) continue;
    if (!(k in out) || !out[k]) {
      out[k] = val;
    }
  }
  return out as VaultEnvHints & Record<string, string | undefined>;
}

export function buildEnvAiCandidates(env: VaultEnvHints): VaultAiKeyRecord[] {
  const list: VaultAiKeyRecord[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (rec: VaultAiKeyRecord) => {
    const clean = rec.apiKey.trim();
    if (!clean || clean.length < 8 || seenKeys.has(clean)) return;
    seenKeys.add(clean);
    list.push(rec);
  };

  // Prioritize free OpenAI-compatible & Groq keys first, and also check Gemini if configured
  const orderedSpecs: Array<{ envKey: keyof VaultEnvHints; presetId: string }> = [
    { envKey: 'GROQ_API_KEY', presetId: 'groq' },
    { envKey: 'OPENROUTER_API_KEY', presetId: 'openrouter' },
    { envKey: 'CEREBRAS_API_KEY', presetId: 'cerebras' },
    { envKey: 'SAMBANOVA_API_KEY', presetId: 'sambanova' },
    { envKey: 'MISTRAL_API_KEY', presetId: 'mistral' },
    { envKey: 'HUGGINGFACE_API_KEY', presetId: 'huggingface' },
    { envKey: 'HF_TOKEN', presetId: 'huggingface' },
    { envKey: 'NVIDIA_API_KEY', presetId: 'nvidia' },
    { envKey: 'TOGETHER_API_KEY', presetId: 'together' },
    { envKey: 'FIREWORKS_API_KEY', presetId: 'fireworks' },
    { envKey: 'DEEPSEEK_API_KEY', presetId: 'deepseek' },
    { envKey: 'GEMINI_API_KEY', presetId: 'gemini' },
  ];

  for (const spec of orderedSpecs) {
    const val = (env[spec.envKey] || '').trim();
    if (!val) continue;
    const preset = FREE_AI_PROVIDER_PRESETS.find((p) => p.id === spec.presetId);
    if (!preset) continue;
    pushUnique({
      id: `env_${spec.envKey.toLowerCase()}`,
      label: `${preset.label} (Secrets)`,
      provider: preset.provider,
      apiKey: val,
      baseUrl: preset.baseUrl,
      model: preset.chatModel,
      priority: 100,
      enabled: true,
      usageCount: 0,
      lastStatus: 'healthy',
    });
  }

  const customKey = (env.OPENAI_COMPATIBLE_API_KEY || env.OPENAI_API_KEY || '').trim();
  const customBaseRaw = (env.OPENAI_COMPATIBLE_BASE_URL || env.OPENAI_BASE_URL || '').trim();
  if (customKey && customBaseRaw) {
    try {
      const cleanBase = validateCustomAiBaseUrl(customBaseRaw);
      pushUnique({
        id: 'env_openai_compatible',
        label: 'مزود AI مخصص (Secrets)',
        provider: 'openai_compatible',
        apiKey: customKey,
        baseUrl: cleanBase,
        model: 'gpt-4o-mini',
        priority: 100,
        enabled: true,
        usageCount: 0,
        lastStatus: 'healthy',
      });
    } catch {
      // ignore invalid URL
    }
  }

  // Auto-discover any other free AI API key variables placed in Cloudflare/Host Variables
  const dynamicRecord = env as Record<string, string | undefined>;
  for (const [k, rawVal] of Object.entries(dynamicRecord)) {
    if (typeof rawVal !== 'string') continue;
    const val = rawVal.trim();
    if (!val || seenKeys.has(val) || IGNORED_DYNAMIC_ENV_KEYS.has(k.toUpperCase())) continue;
    const detected = detectFreeAiPresetFromVar(k, val, customBaseRaw || undefined);
    if (!detected) continue;
    pushUnique({
      id: `env_${k.toLowerCase()}`,
      label: `${detected.label} (Variables)`,
      provider: detected.provider,
      apiKey: val,
      baseUrl: detected.baseUrl,
      model: detected.model,
      priority: 105,
      enabled: true,
      usageCount: 0,
      lastStatus: 'untested',
    });
  }

  return list;
}

export function buildCustomVarAiCandidates(
  customVariables: VaultCustomVariableRecord[] = [],
): VaultAiKeyRecord[] {
  const out: VaultAiKeyRecord[] = [];
  for (const cv of customVariables) {
    const baseField = (cv.extraFields || []).find((f) =>
      /^(BASE_URL|OPENAI_BASE_URL|API_URL|ENDPOINT)$/i.test(f.key.trim()),
    );
    const modelField = (cv.extraFields || []).find((f) =>
      /^(MODEL|AI_MODEL)$/i.test(f.key.trim()),
    );
    const detected = detectFreeAiPresetFromVar(cv.name, cv.value, baseField?.value);
    if (!detected) continue;
    out.push({
      id: `var_${cv.id}`,
      label: `${cv.label || cv.name} (المتغيرات)`,
      provider: detected.provider,
      apiKey: cv.value.trim(),
      baseUrl: detected.baseUrl,
      model: modelField?.value.trim() || detected.model,
      priority: 80,
      enabled: true,
      usageCount: 0,
      lastStatus: 'untested',
    });
  }
  return out;
}

export function buildEnvSupabaseCandidate(env: VaultEnvHints): VaultDatabaseRecord | null {
  if (!env.SUPABASE_URL?.trim() || !env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return null;
  }
  try {
    const cleanUrl = validateSupabaseUrl(env.SUPABASE_URL);
    return {
      id: 'env_supabase',
      label: 'Supabase الأساسي (Secrets)',
      engine: 'supabase',
      projectUrl: cleanUrl,
      apiKey: env.SUPABASE_SERVICE_ROLE_KEY.trim(),
      capacityLimitMb: 500,
      usedBytes: 0,
      recordCount: 0,
      reachable: null,
      tablesReady: null,
      latencyMs: null,
      status: 'untested',
      priority: 1,
      autoFailover: true,
    };
  } catch {
    return null;
  }
}

export function resolveOrderedAiKeys(
  requestedProvider: VaultAiProvider,
  vaultKeys: VaultAiKeyRecord[],
  env: VaultEnvHints,
  replacedEnvIds: string[] = [],
  customVariables: VaultCustomVariableRecord[] = [],
): Array<{ record: VaultAiKeyRecord; isVault: boolean }> {
  const seen = new Set<string>();
  const merged: Array<{ record: VaultAiKeyRecord; isVault: boolean }> = [];

  const vaultMatches = vaultKeys
    .filter((k) => k.enabled && k.provider === requestedProvider)
    .sort((a, b) => a.priority - b.priority);
  for (const record of vaultMatches) {
    const clean = record.apiKey.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    merged.push({ record, isVault: true });
  }

  const customMatches = buildCustomVarAiCandidates(customVariables).filter(
    (k) => k.provider === requestedProvider,
  );
  for (const record of customMatches) {
    const clean = record.apiKey.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    merged.push({ record, isVault: false });
  }

  const envMatches = buildEnvAiCandidates(env).filter(
    (k) =>
      k.provider === requestedProvider &&
      !replacedEnvIds.includes(k.id) &&
      !(k.provider === 'gemini' && replacedEnvIds.includes('env_gemini')) &&
      !(k.provider === 'groq' && replacedEnvIds.includes('env_groq')),
  );
  for (const record of envMatches) {
    const clean = record.apiKey.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    merged.push({ record, isVault: false });
  }

  return merged;
}

export interface AiKeyTelemetryEntry {
  usageCount?: number;
  lastStatus?: AiKeyStatus;
  lastError?: string;
  lastCheckedAt?: number;
}

export function formatCleanAiErrorReason(rawError: string, status?: number): string {
  const clean = (rawError || '').trim();
  const lower = clean.toLowerCase();

  if (
    lower.includes('free tier is not available for this project') ||
    lower.includes('set up billing') ||
    lower.includes('billing')
  ) {
    return 'مفتاح Gemini يتطلب تفعيل الفوترة على هذا المشروع (غير متاح مجاناً هنا)';
  }
  if (
    status === 401 ||
    lower.includes('invalid_api_key') ||
    lower.includes('invalid api key') ||
    lower.includes('incorrect api key') ||
    lower.includes('unauthorized') ||
    lower.includes('api key not valid')
  ) {
    return 'مفتاح API غير صالح أو منتهي الصلاحية';
  }
  if (
    status === 403 ||
    lower.includes('1010') ||
    lower.includes('permission_denied') ||
    lower.includes('forbidden') ||
    lower.includes('access denied')
  ) {
    return 'رفض المزود الوصول (403) — تحقق من صلاحية المفتاح أو تفعيل الحساب';
  }
  if (
    status === 429 ||
    lower.includes('429') ||
    lower.includes('rate_limit') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted')
  ) {
    return 'تم استنفاد الحد المجاني مؤقتاً (429)';
  }
  if (
    status === 404 ||
    lower.includes('decommissioned') ||
    lower.includes('model_not_found') ||
    lower.includes('does not exist')
  ) {
    return 'النموذج المحدد غير متاح حالياً على هذا المزود';
  }

  // Extract concise message from JSON error payloads if present
  try {
    if (clean.startsWith('{')) {
      const parsed = JSON.parse(clean) as { error?: { message?: string } };
      if (parsed?.error?.message) {
        return parsed.error.message.slice(0, 140);
      }
    }
  } catch {
    // fallback to truncated text
  }

  return (clean || (status ? `HTTP ${status}` : 'فشل الاتصال بالمزود')).slice(0, 140);
}

export function resolveAllAiCandidatesOrdered(
  preferredProvider: VaultAiProvider | 'auto',
  vault: VaultSecretsPayload,
  env: VaultEnvHints,
  ephemeralTelemetry?: Map<string, AiKeyTelemetryEntry>,
): Array<{ record: VaultAiKeyRecord; isVault: boolean }> {
  const replaced = vault.replacedEnvIds || [];
  const customVars = vault.customVariables || [];
  const groqList = resolveOrderedAiKeys('groq', vault.aiKeys, env, replaced, customVars);
  const compatList = resolveOrderedAiKeys(
    'openai_compatible',
    vault.aiKeys,
    env,
    replaced,
    customVars,
  );
  const geminiList = resolveOrderedAiKeys('gemini', vault.aiKeys, env, replaced, customVars);

  let combined: Array<{ record: VaultAiKeyRecord; isVault: boolean }>;
  if (preferredProvider === 'groq') {
    combined = [...groqList, ...compatList, ...geminiList];
  } else if (preferredProvider === 'openai_compatible') {
    combined = [...compatList, ...groqList, ...geminiList];
  } else if (preferredProvider === 'gemini') {
    combined = [...geminiList, ...groqList, ...compatList];
  } else {
    // 'auto': prioritize healthy explicit Vault AI keys, then free Groq/OpenAI-Compat, then Gemini
    combined = [...groqList, ...compatList, ...geminiList].sort((a, b) => {
      const aStatus = (!a.isVault && ephemeralTelemetry?.get(a.record.id)?.lastStatus) || a.record.lastStatus;
      const bStatus = (!b.isVault && ephemeralTelemetry?.get(b.record.id)?.lastStatus) || b.record.lastStatus;
      const aErr = aStatus === 'error' ? 1 : 0;
      const bErr = bStatus === 'error' ? 1 : 0;
      if (aErr !== bErr) return aErr - bErr;
      if (a.isVault !== b.isVault) return a.isVault ? -1 : 1;
      if (a.record.provider !== b.record.provider) {
        if (a.record.provider === 'gemini') return 1;
        if (b.record.provider === 'gemini') return -1;
      }
      return a.record.priority - b.record.priority;
    });
  }

  const seen = new Set<string>();
  return combined
    .filter(({ record }) => {
      const clean = record.apiKey.trim();
      if (!clean || seen.has(clean)) return false;
      seen.add(clean);
      return true;
    })
    .map((entry) => {
      if (!entry.isVault && ephemeralTelemetry) {
        const tel = ephemeralTelemetry.get(entry.record.id);
        if (tel?.lastStatus) {
          return {
            ...entry,
            record: {
              ...entry.record,
              lastStatus: tel.lastStatus,
              lastError: tel.lastError ?? entry.record.lastError,
            },
          };
        }
      }
      return entry;
    });
}

export function inferVisionModelsForRecord(record: VaultAiKeyRecord): string[] {
  if (record.provider === 'gemini') {
    return ['gemini-4-hydrogen'];
  }
  if (record.provider === 'groq') {
    return [
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
    ];
  }
  const base = (record.baseUrl || '').toLowerCase();
  const explicit = (record.model || '').trim();
  const models: string[] = [];
  if (explicit && /vl|vision|pixtral|gemini|gemma-3|llama-4|gpt-4o|claude|omni/i.test(explicit)) {
    models.push(explicit);
  }
  if (base.includes('openrouter.ai')) {
    models.push('google/gemma-3-27b-it:free', 'qwen/qwen2.5-vl-72b-instruct:free');
  } else if (base.includes('mistral.ai')) {
    models.push('pixtral-12b-2409');
  } else if (base.includes('sambanova.ai')) {
    models.push('Llama-3.2-11B-Vision-Instruct');
  } else if (base.includes('huggingface.co')) {
    models.push('Qwen/Qwen2.5-VL-7B-Instruct');
  } else if (base.includes('together.xyz')) {
    models.push('meta-llama/Llama-Vision-Free');
  } else if (explicit) {
    models.push(explicit);
  }
  return Array.from(new Set(models));
}

export function extractCleanJsonFromAiText(rawText: string): string {
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

export async function testAiKeyReachability(
  record: VaultAiKeyRecord,
): Promise<{
  ok: boolean;
  status: AiKeyStatus;
  latencyMs: number;
  message: string;
  suggestedModel?: string;
}> {
  const started = Date.now();
  try {
    if (record.provider === 'gemini') {
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
        {
          headers: { 'x-goog-api-key': record.apiKey },
        },
      );
      const latencyMs = Date.now() - started;
      if (res.status === 429) {
        return { ok: false, status: 'rate_limited', latencyMs, message: 'تم الوصول للحد المجاني (429).' };
      }
      if (!res.ok) {
        return { ok: false, status: 'error', latencyMs, message: `رفض الخادم المفتاح (${res.status}).` };
      }
      return { ok: true, status: 'healthy', latencyMs, message: 'المفتاح متصل ويعمل بنجاح.' };
    }

    const base =
      record.provider === 'groq'
        ? 'https://api.groq.com/openai/v1'
        : validateCustomAiBaseUrl(record.baseUrl || '');

    const candidateModels = getFallbackChatModelsForRecord(record);
    const primaryModel = candidateModels[0] || (record.provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini');

    const ping = await callOpenAiCompatibleChat(
      record.apiKey,
      record.provider === 'groq' ? 'groq' : base,
      primaryModel,
      [{ role: 'user', content: 'ping' }],
      { maxTokens: 4, temperature: 0 },
    );
    const latencyMs = Date.now() - started;
    if (ping.ok) {
      return { ok: true, status: 'healthy', latencyMs, message: `المفتاح متصل ويعمل بنجاح (${primaryModel}).` };
    }

    if (ping.status === 401 || ping.status === 403) {
      return { ok: false, status: 'error', latencyMs, message: ping.error || `رفض الخادم المفتاح (${ping.status}).` };
    }

    // If the configured model was decommissioned/404/400, try fallback free models on the same key
    if (ping.status === 400 || ping.status === 404 || ping.status === 422) {
      for (const altModel of candidateModels.slice(1, 5)) {
        const altPing = await callOpenAiCompatibleChat(
          record.apiKey,
          record.provider === 'groq' ? 'groq' : base,
          altModel,
          [{ role: 'user', content: 'ping' }],
          { maxTokens: 4, temperature: 0 },
        );
        if (altPing.ok) {
          return {
            ok: true,
            status: 'healthy',
            latencyMs: Date.now() - started,
            message: `المفتاح متصل ويعمل بنجاح عبر النموذج البديل (${altModel}).`,
            suggestedModel: altModel,
          };
        }
      }
    }

    if (ping.status === 429) {
      return { ok: false, status: 'rate_limited', latencyMs, message: 'تم استنفاد الحصة مؤقتاً (429).' };
    }

    const modelsRes = await fetch(`${base}/models`, {
      headers: { Authorization: `Bearer ${record.apiKey}` },
    }).catch(() => null);
    if (modelsRes && (modelsRes.status === 401 || modelsRes.status === 403)) {
      return { ok: false, status: 'error', latencyMs, message: `رفض الخادم المفتاح (${modelsRes.status}).` };
    }

    return { ok: false, status: 'error', latencyMs, message: ping.error || 'فشل التحقق من النموذج.' };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      latencyMs: Date.now() - started,
      message: err instanceof Error ? err.message : 'تعذر الوصول للمزود.',
    };
  }
}

export type OpenAiChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export async function callOpenAiCompatibleChat(
  apiKey: string,
  baseUrl: string,
  model: string,
  messages: Array<{
    role: 'system' | 'user' | 'assistant';
    content: string | OpenAiChatContentPart[];
  }>,
  options: { temperature?: number; maxTokens?: number; jsonMode?: boolean } = {},
): Promise<{ ok: boolean; status: number; reply?: string; error?: string }> {
  const cleanBase =
    baseUrl === 'groq' ? 'https://api.groq.com/openai/v1' : validateCustomAiBaseUrl(baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    'User-Agent': 'EissaAlyStore/1.0',
  };
  if (cleanBase.includes('openrouter.ai')) {
    headers['X-Title'] = 'Eissa Aly Store';
  }

  const sendReq = async (useJsonMode: boolean) => {
    const bodyObj: Record<string, unknown> = {
      model,
      messages,
      temperature: options.temperature ?? 0.6,
      max_tokens: options.maxTokens ?? 2048,
    };
    if (useJsonMode) {
      bodyObj.response_format = { type: 'json_object' };
    }
    return fetch(`${cleanBase}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyObj),
    });
  };

  let res = await sendReq(Boolean(options.jsonMode));
  if (!res.ok && options.jsonMode && (res.status === 400 || res.status === 422)) {
    res = await sendReq(false);
  }

  const data = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: data.error?.message || `خطأ من المزود (${res.status})`,
    };
  }
  const reply = data.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    return { ok: false, status: 502, error: 'لم يتم استلام رد نصي من المزود.' };
  }
  return { ok: true, status: 200, reply };
}

function isLegacyJwtKey(apiKey: string): boolean {
  const s = apiKey.trim();
  return s.startsWith('eyJ') && s.split('.').length === 3;
}

function supabaseHeaders(apiKey: string, extra: Record<string, string> = {}): Record<string, string> {
  const cleanKey = apiKey.trim();
  const headers: Record<string, string> = {
    apikey: cleanKey,
    'Content-Type': 'application/json',
    'User-Agent': 'eissa-aly-store-runtime/1.0',
    ...extra,
  };
  if (isLegacyJwtKey(cleanKey)) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }
  return headers;
}

function parseContentRangeTotal(headerVal: string | null): number {
  if (!headerVal) return 0;
  const slashIdx = headerVal.lastIndexOf('/');
  if (slashIdx === -1) return 0;
  const n = Number(headerVal.slice(slashIdx + 1));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export async function checkSupabaseDatabase(rec: VaultDatabaseRecord): Promise<VaultDatabaseRecord> {
  const started = Date.now();
  const baseUrl = validateSupabaseUrl(rec.projectUrl);
  try {
    const rootRes = await fetch(`${baseUrl}/rest/v1/`, {
      method: 'GET',
      headers: supabaseHeaders(rec.apiKey),
    });
    const latencyMs = Date.now() - started;

    if (!rootRes.ok && rootRes.status !== 200) {
      const errBody = await rootRes.text().catch(() => '');
      return {
        ...rec,
        reachable: false,
        tablesReady: false,
        latencyMs,
        status: 'unreachable',
        lastCheckedAt: Date.now(),
        lastError:
          rootRes.status === 401 || rootRes.status === 403
            ? `مفتاح Supabase مرفوض (${rootRes.status}): تأكد من صحة مفتاح sb_secret_ أو service_role. ${errBody.slice(0, 120)}`
            : `تعذر الاتصال بقاعدة Supabase (${rootRes.status}): ${errBody.slice(0, 120)}`,
      };
    }

    // Check store tables and count rows
    const tableNames = ['store_products', 'store_orders', 'store_inquiries'] as const;
    let tablesReady = true;
    let missingOrDeniedReason = '';
    let totalRows = 0;
    let estimatedBytes = 0;

    for (const tbl of tableNames) {
      const res = await fetch(`${baseUrl}/rest/v1/${tbl}?select=*&limit=200`, {
        headers: supabaseHeaders(rec.apiKey, { Prefer: 'count=exact' }),
      });
      if (!res.ok) {
        tablesReady = false;
        const tErr = await res.text().catch(() => '');
        missingOrDeniedReason = `جدول ${tbl} (${res.status}): ${tErr.slice(0, 120)}`;
        continue;
      }
      const rowsText = await res.text();
      const countHeader = parseContentRangeTotal(res.headers.get('content-range'));
      let parsedRows: unknown[] = [];
      try {
        parsedRows = JSON.parse(rowsText) as unknown[];
      } catch {
        parsedRows = [];
      }
      const actualRowCount = Math.max(countHeader, Array.isArray(parsedRows) ? parsedRows.length : 0);
      totalRows += actualRowCount;
      const sampleBytes = new TextEncoder().encode(rowsText).byteLength;
      if (Array.isArray(parsedRows) && parsedRows.length > 0 && actualRowCount > parsedRows.length) {
        estimatedBytes += Math.round((sampleBytes / parsedRows.length) * actualRowCount);
      } else {
        estimatedBytes += sampleBytes;
      }
    }

    // Also try optional Postgres RPC `get_store_db_size` if Admin created it
    try {
      const rpcRes = await fetch(`${baseUrl}/rest/v1/rpc/get_store_db_size`, {
        method: 'POST',
        headers: supabaseHeaders(rec.apiKey),
        body: '{}',
      });
      if (rpcRes.ok) {
        const sizeVal = (await rpcRes.json()) as number | { size_bytes?: number };
        const rpcBytes =
          typeof sizeVal === 'number'
            ? sizeVal
            : typeof sizeVal?.size_bytes === 'number'
              ? sizeVal.size_bytes
              : 0;
        if (rpcBytes > estimatedBytes) {
          estimatedBytes = rpcBytes;
        }
      }
    } catch {
      // Optional RPC not present
    }

    const limitBytes = Math.max(1, rec.capacityLimitMb) * 1024 * 1024;
    const pct = (estimatedBytes / limitBytes) * 100;
    const status: DbHealthStatus =
      pct >= 95 ? 'full' : pct >= 80 ? 'nearly_full' : 'active';

    return {
      ...rec,
      reachable: true,
      tablesReady,
      latencyMs,
      usedBytes: estimatedBytes,
      recordCount: totalRows,
      status,
      lastCheckedAt: Date.now(),
      lastError: tablesReady
        ? undefined
        : `القاعدة متصلة، لكن الجداول تحتاج تهيئة (${missingOrDeniedReason || 'شغّل كود SQL في Supabase SQL Editor'}).`,
    };
  } catch (err) {
    return {
      ...rec,
      reachable: false,
      tablesReady: false,
      latencyMs: Date.now() - started,
      status: 'unreachable',
      lastCheckedAt: Date.now(),
      lastError: err instanceof Error ? err.message : 'تعذر الاتصال بخادم Supabase.',
    };
  }
}

export function getAllDatabasesOrdered(
  vaultDbs: VaultDatabaseRecord[],
  env: VaultEnvHints,
): VaultDatabaseRecord[] {
  const envDb = buildEnvSupabaseCandidate(env);
  const all = envDb ? [envDb, ...vaultDbs] : [...vaultDbs];
  return all.sort((a, b) => a.priority - b.priority);
}

export function pickWritableSupabaseDatabases(
  allDbs: VaultDatabaseRecord[],
): VaultDatabaseRecord[] {
  return allDbs.filter((db) => {
    if (db.reachable === false || db.status === 'unreachable') return false;
    const limitBytes = Math.max(1, db.capacityLimitMb) * 1024 * 1024;
    const pct = (db.usedBytes / limitBytes) * 100;
    return db.status !== 'full' && pct < 95;
  });
}

function isQuotaOrFullError(status: number, bodyText: string): boolean {
  if (status === 507 || status === 413) return true;
  return /quota|full|storage|disk|space|exceeded|53100/i.test(bodyText);
}

export async function syncProductWithFailover(
  allDbs: VaultDatabaseRecord[],
  product: StoreProductRecord,
  onDbUpdated: (updated: VaultDatabaseRecord) => void,
): Promise<{
  savedToDbId: string | null;
  savedToDbLabel: string | null;
  failoverUsed: boolean;
  error?: string;
}> {
  const candidates = pickWritableSupabaseDatabases(allDbs);
  if (candidates.length === 0) {
    return {
      savedToDbId: null,
      savedToDbLabel: null,
      failoverUsed: false,
      error: allDbs.length > 0 ? 'جميع قواعد Supabase ممتلئة أو غير متصلة.' : undefined,
    };
  }

  let failoverUsed = false;
  for (let i = 0; i < candidates.length; i++) {
    const db = candidates[i];
    if (i > 0) failoverUsed = true;
    const baseUrl = validateSupabaseUrl(db.projectUrl);
    const payload = {
      id: product.id,
      owner_id: product.ownerId,
      name: product.name,
      category: product.category,
      price: product.price,
      currency: product.currency,
      stock: product.stock,
      sku: product.sku,
      description: product.description,
      has_local_image: product.hasLocalImage,
      static_image_url: product.staticImageUrl,
      updated_at: new Date().toISOString(),
    };

    try {
      const res = await fetch(`${baseUrl}/rest/v1/store_products?on_conflict=id`, {
        method: 'POST',
        headers: supabaseHeaders(db.apiKey, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const addedBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
        const nextBytes = db.usedBytes + addedBytes;
        const limitBytes = Math.max(1, db.capacityLimitMb) * 1024 * 1024;
        const pct = (nextBytes / limitBytes) * 100;
        onDbUpdated({
          ...db,
          reachable: true,
          tablesReady: true,
          usedBytes: nextBytes,
          recordCount: db.recordCount + 1,
          status: pct >= 95 ? 'full' : pct >= 80 ? 'nearly_full' : 'active',
          lastCheckedAt: Date.now(),
        });
        return {
          savedToDbId: db.id,
          savedToDbLabel: db.label,
          failoverUsed,
        };
      }

      const errText = await res.text().catch(() => '');
      if (isQuotaOrFullError(res.status, errText)) {
        onDbUpdated({
          ...db,
          status: 'full',
          lastError: 'وصلت قاعدة البيانات للحد الأقصى — تم التحويل تلقائياً للقاعدة التالية.',
          lastCheckedAt: Date.now(),
        });
        continue;
      }
      onDbUpdated({
        ...db,
        lastError: `تعذر الكتابة (${res.status})`,
        lastCheckedAt: Date.now(),
      });
    } catch {
      onDbUpdated({
        ...db,
        reachable: false,
        status: 'unreachable',
        lastCheckedAt: Date.now(),
      });
    }
  }

  return {
    savedToDbId: null,
    savedToDbLabel: null,
    failoverUsed: candidates.length > 1,
    error: 'تعذر الحفظ في قواعد Supabase المتاحة.',
  };
}

export async function deleteProductFromSupabase(
  allDbs: VaultDatabaseRecord[],
  productId: string,
): Promise<void> {
  for (const db of allDbs) {
    if (db.reachable === false) continue;
    try {
      const baseUrl = validateSupabaseUrl(db.projectUrl);
      await fetch(`${baseUrl}/rest/v1/store_products?id=eq.${encodeURIComponent(productId)}`, {
        method: 'DELETE',
        headers: supabaseHeaders(db.apiKey),
      });
    } catch {
      // Non-fatal across shards
    }
  }
}

export async function syncOrderWithFailover(
  allDbs: VaultDatabaseRecord[],
  order: StoreOrderRecord,
  onDbUpdated: (updated: VaultDatabaseRecord) => void,
): Promise<{ savedToDbLabel: string | null; failoverUsed: boolean; error?: string }> {
  const candidates = pickWritableSupabaseDatabases(allDbs);
  if (candidates.length === 0) {
    return {
      savedToDbLabel: null,
      failoverUsed: false,
      error: allDbs.length > 0 ? 'لا توجد قاعدة بيانات Supabase متاحة للكتابة حالياً.' : undefined,
    };
  }
  let failoverUsed = false;
  let lastErr: string | undefined;
  for (let i = 0; i < candidates.length; i++) {
    const db = candidates[i];
    if (i > 0) failoverUsed = true;
    try {
      const baseUrl = validateSupabaseUrl(db.projectUrl);
      const payload = {
        id: order.id,
        owner_id: order.ownerId,
        customer_name: order.customerName,
        customer_phone: order.customerPhone,
        customer_address: order.customerAddress,
        channel: order.channel,
        status: order.status,
        total_amount: order.totalAmount,
        currency: order.currency,
        item_count: order.itemCount,
        items_summary: order.itemsSummary,
        created_at: new Date().toISOString(),
      };
      const res = await fetch(`${baseUrl}/rest/v1/store_orders?on_conflict=id`, {
        method: 'POST',
        headers: supabaseHeaders(db.apiKey, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const addedBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
        onDbUpdated({
          ...db,
          reachable: true,
          tablesReady: true,
          usedBytes: db.usedBytes + addedBytes,
          recordCount: db.recordCount + 1,
          lastCheckedAt: Date.now(),
        });
        return { savedToDbLabel: db.label, failoverUsed };
      }
      const errText = await res.text().catch(() => '');
      lastErr = `Supabase (${res.status}): ${errText.slice(0, 180)}`;
      if (isQuotaOrFullError(res.status, errText)) {
        onDbUpdated({ ...db, status: 'full', lastError: lastErr, lastCheckedAt: Date.now() });
      } else {
        onDbUpdated({ ...db, lastError: lastErr, lastCheckedAt: Date.now() });
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'تعذر الاتصال بـ Supabase.';
    }
  }
  return { savedToDbLabel: null, failoverUsed, error: lastErr };
}

export async function syncInquiryWithFailover(
  allDbs: VaultDatabaseRecord[],
  inquiry: StoreInquiryRecord,
  onDbUpdated: (updated: VaultDatabaseRecord) => void,
): Promise<void> {
  const candidates = pickWritableSupabaseDatabases(allDbs);
  for (const db of candidates) {
    try {
      const baseUrl = validateSupabaseUrl(db.projectUrl);
      const payload = {
        id: inquiry.id,
        owner_id: inquiry.ownerId,
        channel: inquiry.channel,
        customer_name: inquiry.customerName,
        customer_message: inquiry.customerMessage,
        ai_reply: inquiry.aiReply,
        status: inquiry.status,
        created_at: new Date().toISOString(),
      };
      const res = await fetch(`${baseUrl}/rest/v1/store_inquiries?on_conflict=id`, {
        method: 'POST',
        headers: supabaseHeaders(db.apiKey, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const addedBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
        onDbUpdated({
          ...db,
          usedBytes: db.usedBytes + addedBytes,
          recordCount: db.recordCount + 1,
          lastCheckedAt: Date.now(),
        });
        return;
      }
    } catch {
      // Try next
    }
  }
}

export async function fetchProductsFromSupabase(
  allDbs: VaultDatabaseRecord[],
): Promise<StoreProductRecord[]> {
  const merged = new Map<string, StoreProductRecord>();
  for (const db of allDbs) {
    if (db.reachable === false) continue;
    try {
      const baseUrl = validateSupabaseUrl(db.projectUrl);
      const res = await fetch(
        `${baseUrl}/rest/v1/store_products?select=*&order=updated_at.desc&limit=100`,
        { headers: supabaseHeaders(db.apiKey) },
      );
      if (!res.ok) continue;
      const rows = (await res.json()) as Array<Record<string, unknown>>;
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        const id = String(row.id || '');
        if (!id || merged.has(id)) continue;
        merged.set(id, {
          id,
          ownerId: String(row.owner_id || 'guest'),
          name: String(row.name || ''),
          category: String(row.category || 'عام'),
          price: Number(row.price) || 0,
          currency: String(row.currency || 'EGP'),
          stock: Number(row.stock) || 0,
          sku: String(row.sku || ''),
          description: String(row.description || ''),
          hasLocalImage: Boolean(row.has_local_image),
          staticImageUrl: String(row.static_image_url || ''),
        });
      }
    } catch {
      // Ignore unreachable shards during catalog merge
    }
  }
  return Array.from(merged.values());
}

export type CustomerReplyTone = 'egyptian_warm' | 'egyptian_fast' | 'formal_warm';

export function isValidMetaNumericId(raw?: string): boolean {
  if (!raw) return false;
  return /^\d{5,30}$/.test(raw.trim());
}

export function validateFacebookOrMessengerUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('رابط صفحة فيسبوك غير صالح.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('يجب أن يبدأ رابط فيسبوك بـ https:// فقط.');
  }
  const host = parsed.hostname.toLowerCase();
  const allowedHosts = new Set([
    'facebook.com',
    'www.facebook.com',
    'm.facebook.com',
    'fb.com',
    'www.fb.com',
    'm.me',
  ]);
  if (!allowedHosts.has(host)) {
    throw new Error('يجب أن يكون الرابط من نطاق facebook.com أو fb.com أو m.me الرسمي فقط.');
  }
  return parsed.toString();
}

export function resolveEffectiveMetaChannels(
  vaultMeta: MetaChannelsConfig | undefined,
  env: VaultEnvHints,
) {
  const vVerify = (vaultMeta?.metaVerifyToken || '').trim();
  const eVerify = (env.META_VERIFY_TOKEN || '').trim();
  const metaVerifyToken = vVerify || eVerify;

  const vWaToken = (vaultMeta?.whatsappAccessToken || '').trim();
  const eWaToken = (env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const whatsappAccessToken = vWaToken || eWaToken;

  const vWaPhone = (vaultMeta?.whatsappPhoneNumberId || '').trim();
  const eWaPhone = (env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const whatsappPhoneNumberId = vWaPhone || eWaPhone;

  const vFbToken = (vaultMeta?.facebookPageAccessToken || '').trim();
  const eFbToken = (env.FACEBOOK_PAGE_ACCESS_TOKEN || '').trim();
  const facebookPageAccessToken = vFbToken || eFbToken;

  const vFbId = (vaultMeta?.facebookPageId || '').trim();
  const eFbId = (env.FACEBOOK_PAGE_ID || '').trim();
  const facebookPageId = vFbId || eFbId;

  return {
    metaVerifyToken,
    whatsappAccessToken,
    whatsappPhoneNumberId,
    facebookPageAccessToken,
    facebookPageId,
    source: {
      verifyToken: (vVerify ? 'vault' : eVerify ? 'env' : 'none') as 'vault' | 'env' | 'none',
      whatsapp: (vWaToken || vWaPhone ? 'vault' : eWaToken || eWaPhone ? 'env' : 'none') as
        | 'vault'
        | 'env'
        | 'none',
      facebook: (vFbToken || vFbId ? 'vault' : eFbToken || eFbId ? 'env' : 'none') as
        | 'vault'
        | 'env'
        | 'none',
    },
  };
}

export function toPublicMetaChannelsView(
  vaultMeta: MetaChannelsConfig | undefined,
  env: VaultEnvHints,
): PublicMetaChannelsView {
  const eff = resolveEffectiveMetaChannels(vaultMeta, env);
  return {
    verifyTokenConfigured: Boolean(eff.metaVerifyToken),
    maskedVerifyToken: eff.metaVerifyToken ? maskSecret(eff.metaVerifyToken) : '',
    whatsappTokenConfigured: Boolean(eff.whatsappAccessToken && eff.whatsappPhoneNumberId),
    maskedWhatsappToken: eff.whatsappAccessToken ? maskSecret(eff.whatsappAccessToken) : '',
    whatsappPhoneNumberId: eff.whatsappPhoneNumberId,
    facebookTokenConfigured: Boolean(eff.facebookPageAccessToken),
    maskedFacebookToken: eff.facebookPageAccessToken ? maskSecret(eff.facebookPageAccessToken) : '',
    facebookPageId: eff.facebookPageId,
    source: eff.source,
  };
}

export interface ChannelConnectionCheckResult {
  testedAt: number;
  whatsappDirect: {
    ok: boolean;
    formattedNumber: string;
    link: string;
    message: string;
  };
  facebookDirect: {
    ok: boolean;
    link: string;
    messengerLink: string;
    message: string;
  };
  webhook: {
    ok: boolean;
    endpointPath: string;
    verifyTokenSet: boolean;
    message: string;
  };
  whatsappCloudApi: {
    configured: boolean;
    ok: boolean;
    latencyMs: number | null;
    verifiedName?: string;
    displayPhoneNumber?: string;
    qualityRating?: string;
    message: string;
  };
  facebookGraphApi: {
    configured: boolean;
    ok: boolean;
    latencyMs: number | null;
    pageName?: string;
    pageId?: string;
    pageLink?: string;
    message: string;
  };
}

export async function runChannelConnectionTests(params: {
  vaultMeta?: MetaChannelsConfig;
  env: VaultEnvHints;
  whatsappNumber?: string;
  facebookPageUrl?: string;
  messengerHandle?: string;
}): Promise<ChannelConnectionCheckResult> {
  const eff = resolveEffectiveMetaChannels(params.vaultMeta, params.env);

  // 1. WhatsApp Direct Link validation
  const rawDigits = (params.whatsappNumber || '').replace(/[^\d]/g, '');
  const waOk = rawDigits.length >= 9 && rawDigits.length <= 15;
  const waLink = waOk ? `https://wa.me/${rawDigits}` : '';
  const whatsappDirect = {
    ok: waOk,
    formattedNumber: rawDigits ? `+${rawDigits}` : '',
    link: waLink,
    message: waOk
      ? rawDigits.startsWith('201')
        ? `رقم واتساب مصري صحيح وجاهز للاستقبال (+${rawDigits})`
        : `رقم واتساب دولي صحيح وجاهز (+${rawDigits})`
      : 'أدخل رقم واتساب بصيغة دولية صحيحة في بيانات المتجر (مثال: 201012345678).',
  };

  // 2. Facebook & Messenger Direct Link validation
  const cleanHandle = (params.messengerHandle || '').trim().replace(/^@/, '').replace(/[^a-zA-Z0-9._-]/g, '');
  const messengerLink = cleanHandle ? `https://m.me/${cleanHandle}` : '';
  let fbLink = '';
  let fbOk = false;
  let fbMsg = 'أدخل رابط صفحة فيسبوك أو معرّف ماسنجر في بيانات المتجر للتجربة.';

  if (params.facebookPageUrl && params.facebookPageUrl.trim()) {
    try {
      fbLink = validateFacebookOrMessengerUrl(params.facebookPageUrl);
      fbOk = true;
      fbMsg = 'رابط صفحة فيسبوك موثوق وصالح بصيغة HTTPS.';
    } catch (err) {
      fbMsg = err instanceof Error ? err.message : 'رابط فيسبوك غير صالح.';
    }
  } else if (messengerLink) {
    fbOk = true;
    fbLink = messengerLink;
    fbMsg = `رابط ماسنجر المباشر جاهز (m.me/${cleanHandle}).`;
  }

  // 3. Webhook readiness check
  const webhook = {
    ok: Boolean(eff.metaVerifyToken),
    endpointPath: '/api/webhooks/meta',
    verifyTokenSet: Boolean(eff.metaVerifyToken),
    message: eff.metaVerifyToken
      ? 'نقطة Webhook جاهزة للتحقق (hub.verify_token مضبوط ومطابق).'
      : 'أضف META_VERIFY_TOKEN لتفعيل التحقق التلقائي من لوحة مطوري Meta.',
  };

  // 4. WhatsApp Cloud API live probe
  let whatsappCloudApi: ChannelConnectionCheckResult['whatsappCloudApi'] = {
    configured: false,
    ok: false,
    latencyMs: null,
    message: 'الربط الآلي لواتساب Cloud API غير مضبوط بعد (الربط المباشر عبر wa.me يعمل فوراً).',
  };

  if (eff.whatsappAccessToken && eff.whatsappPhoneNumberId) {
    if (!isValidMetaNumericId(eff.whatsappPhoneNumberId)) {
      whatsappCloudApi = {
        configured: true,
        ok: false,
        latencyMs: null,
        message: 'معرّف رقم الهاتف (Phone Number ID) يجب أن يتكون من أرقام فقط.',
      };
    } else {
      const started = Date.now();
      try {
        const res = await fetch(
          `https://graph.facebook.com/v20.0/${eff.whatsappPhoneNumberId.trim()}?fields=verified_name,display_phone_number,quality_rating`,
          {
            headers: {
              Authorization: `Bearer ${eff.whatsappAccessToken}`,
              'User-Agent': 'eissa-aly-store-runtime/1.0',
            },
          },
        );
        const latencyMs = Date.now() - started;
        const body = (await res.json().catch(() => ({}))) as {
          verified_name?: string;
          display_phone_number?: string;
          quality_rating?: string;
          error?: { message?: string; code?: number };
        };
        if (res.ok) {
          whatsappCloudApi = {
            configured: true,
            ok: true,
            latencyMs,
            verifiedName: body.verified_name || 'WhatsApp Business',
            displayPhoneNumber: body.display_phone_number || '',
            qualityRating: body.quality_rating || 'GREEN',
            message: `متصل بنجاح بـ WhatsApp Cloud API (${body.display_phone_number || eff.whatsappPhoneNumberId}).`,
          };
        } else {
          whatsappCloudApi = {
            configured: true,
            ok: false,
            latencyMs,
            message: `رفض Graph API الاتصال (${res.status}): ${body.error?.message || 'تأكد من التوكن وصلاحيات whatsapp_business_messaging.'}`,
          };
        }
      } catch (err) {
        whatsappCloudApi = {
          configured: true,
          ok: false,
          latencyMs: Date.now() - started,
          message: err instanceof Error ? err.message : 'تعذر الوصول إلى خوادم WhatsApp Cloud API.',
        };
      }
    }
  }

  // 5. Facebook Page / Messenger Graph API live probe
  let facebookGraphApi: ChannelConnectionCheckResult['facebookGraphApi'] = {
    configured: false,
    ok: false,
    latencyMs: null,
    message: 'توكن صفحة فيسبوك غير مضبوط بعد (الروابط المباشرة لفيسبوك وماسنجر تعمل فوراً).',
  };

  if (eff.facebookPageAccessToken) {
    const targetNode =
      eff.facebookPageId && isValidMetaNumericId(eff.facebookPageId)
        ? eff.facebookPageId.trim()
        : 'me';
    const started = Date.now();
    try {
      const res = await fetch(
        `https://graph.facebook.com/v20.0/${targetNode}?fields=id,name,link`,
        {
          headers: {
            Authorization: `Bearer ${eff.facebookPageAccessToken}`,
            'User-Agent': 'eissa-aly-store-runtime/1.0',
          },
        },
      );
      const latencyMs = Date.now() - started;
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        name?: string;
        link?: string;
        error?: { message?: string };
      };
      if (res.ok && body.id) {
        facebookGraphApi = {
          configured: true,
          ok: true,
          latencyMs,
          pageId: body.id,
          pageName: body.name || 'Facebook Page',
          pageLink: body.link || '',
          message: `متصل بنجاح بصفحة فيسبوك "${body.name || body.id}".`,
        };
      } else {
        facebookGraphApi = {
          configured: true,
          ok: false,
          latencyMs,
          message: `تعذر التحقق من صفحة فيسبوك (${res.status}): ${body.error?.message || 'تأكد من Page Access Token.'}`,
        };
      }
    } catch (err) {
      facebookGraphApi = {
        configured: true,
        ok: false,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : 'تعذر الاتصال بخوادم فيسبوك.',
      };
    }
  }

  return {
    testedAt: Date.now(),
    whatsappDirect,
    facebookDirect: {
      ok: fbOk,
      link: fbLink,
      messengerLink: messengerLink || fbLink,
      message: fbMsg,
    },
    webhook,
    whatsappCloudApi,
    facebookGraphApi,
  };
}

export function buildEgyptianCustomerReplyInstruction(params: {
  storeName: string;
  channel: 'whatsapp' | 'facebook' | 'storefront';
  customerName: string;
  catalogText: string;
  tone?: CustomerReplyTone;
}): string {
  const channelArabic =
    params.channel === 'whatsapp'
      ? 'واتساب'
      : params.channel === 'facebook'
        ? 'فيسبوك ماسنجر'
        : 'المتجر';
  const tone = params.tone || 'egyptian_warm';

  const toneDirective =
    tone === 'formal_warm'
      ? 'استخدم لغة عربية راقية ومحبّة ومريحة للنفس مع رموز تعبر عن الراحة والتعاون (🤍 ✨ 🤝 🌿 😊).'
      : tone === 'egyptian_fast'
        ? 'استخدم لهجة مصرية خفيفة وذكية ومباشرة ومليئة بالود والتعاون (مثل: منورنا يا فندم، تحت أمرك، نجهزهولك حالاً) مع رموز راحة وتعاون (🤝 ✨ 😊 🤍).'
        : `استخدم لهجة مصرية أصيلة ذكية ومليئة بالمحبة والذوق والترحيب الدافئ (مثل: "أهلاً بيك يا فندم نورتنا في ${params.storeName}"، "تحت أمرك في أي وقت"، "اطمئن خالص"، "يسعدنا جداً خدمتك بكل حب")، وضع رموزاً وإيموجي تعبر عن الراحة النفسية والمحبة والتعاون بلمسة لطيفة ومتوازنة (مثل: 🤍 🤝 🌿 ✨ ☕ 😊 🙌 💐).`;

  return `أنت مستشار مبيعات وخدمة عملاء ذكي وحنون في "${params.storeName}" على قناة ${channelArabic}.
اعتمد فقط على بيانات المنتجات الحقيقية التالية في الإجابة عن الأسعار والتوفر:
${params.catalogText}

قواعد الرد الذكي:
1. ${toneDirective}
2. خاطب ${params.customerName} بحب واهتمام صادق يجعل العميل يشعر بالراحة والأمان والتعاون الكامل.
3. كن ذكياً في قراءة نية العميل: اذكر السعر والتوفر والميزة الأساسية للمنتج بدقة، وإذا كان المنتج المطلوب غير متوفر اقترح بذكاء ولطف أقرب بديل حقيقي من القائمة، أو اشرح تفاصيل الشحن/الطلب بوضوح يريح بال العميل.
4. ممنوع تماماً ذكر أي أرقام أو أعداد دقيقة للكمية الموجودة في المخزون؛ إذا كان المنتج متاحاً قل للعميل دائماً أن «الكمية محدودة» (وإذا نفد قل «غير متوفر حالياً»).
5. ادعُ العميل بلطف وبأسلوب يبعث على الراحة لتأكيد طلبه أو إرسال الاسم والعنوان ورقم الموبايل لتجهيز الأوردر له فوراً.`;
}

function escapeEnvValue(val: string): string {
  const cleaned = val.replace(/\r?\n/g, ' ').trim();
  if (/[\s#"']/.test(cleaned)) {
    return `"${cleaned.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }
  return cleaned;
}

export interface VaultExportBundleResult {
  exportedAt: string;
  stats: {
    aiKeys: number;
    databases: number;
    customVariables: number;
    metaFields: number;
  };
  envText: string;
  jsonBundle: {
    format: 'eissa-aly-vault-bundle';
    version: 1;
    exportedAt: string;
    aiKeys: VaultAiKeyRecord[];
    databases: VaultDatabaseRecord[];
    metaChannels: MetaChannelsConfig;
    customVariables: VaultCustomVariableRecord[];
  };
}

export function buildVaultFullExportBundle(
  vault: VaultSecretsPayload,
  env: VaultEnvHints,
): VaultExportBundleResult {
  const exportedAt = new Date().toISOString();
  const emittedKeys = new Set<string>();
  const lines: string[] = [
    '# ===================================================================',
    '# متجر عيسى علي (Eissa Aly) - ملف المتغيرات والتوكينات ومفاتيح API (.env)',
    `# Exported At: ${exportedAt}`,
    '# ملاحظة أمنية: احتفظ بهذا الملف في مكان آمن ولا تشاركه علناً.',
    '# ===================================================================',
    '',
  ];

  // 1. AI Keys from Vault (per-provider numbering so first Gemini = GEMINI_API_KEY, first Groq = GROQ_API_KEY)
  if (vault.aiKeys.length > 0) {
    lines.push('# --- مفاتيح الذكاء الاصطناعي المحفوظة في الخزنة ---');
    const providerCounts: Record<VaultAiProvider, number> = {
      gemini: 0,
      groq: 0,
      openai_compatible: 0,
    };
    vault.aiKeys.forEach((k) => {
      providerCounts[k.provider] = (providerCounts[k.provider] || 0) + 1;
      const n = providerCounts[k.provider];
      const prefix =
        k.provider === 'gemini'
          ? `GEMINI_API_KEY${n > 1 ? `_${n}` : ''}`
          : k.provider === 'groq'
            ? `GROQ_API_KEY${n > 1 ? `_${n}` : ''}`
            : `OPENAI_COMPATIBLE_API_KEY_${n}`;
      lines.push(`# [${k.provider}] ${k.label}${k.model ? ` (model: ${k.model})` : ''}`);
      lines.push(`${prefix}=${escapeEnvValue(k.apiKey)}`);
      emittedKeys.add(prefix);
      if (k.baseUrl) {
        const baseKey = `OPENAI_COMPATIBLE_BASE_URL_${n}`;
        lines.push(`${baseKey}=${escapeEnvValue(k.baseUrl)}`);
        emittedKeys.add(baseKey);
      }
      for (const fld of k.extraFields || []) {
        const safeSub = sanitizeCustomVarName(fld.key) || 'EXTRA';
        const subKey = `${prefix}__${safeSub}`;
        lines.push(`${subKey}=${escapeEnvValue(fld.value)}`);
        emittedKeys.add(subKey);
      }
    });
    lines.push('');
  }

  // 2. Supabase Databases from Vault (and non-secret SUPABASE_URL if configured in host env)
  if (vault.databases.length > 0) {
    lines.push('# --- قواعد بيانات Supabase المحفوظة في الخزنة ---');
    vault.databases.forEach((db, idx) => {
      const suffix = idx === 0 ? '' : `_${idx + 1}`;
      const urlKey = `SUPABASE_URL${suffix}`;
      const apiKeyName = `SUPABASE_SERVICE_ROLE_KEY${suffix}`;
      lines.push(`# ${db.label} (Limit: ${db.capacityLimitMb}MB, Priority: ${db.priority})`);
      lines.push(`${urlKey}=${escapeEnvValue(db.projectUrl)}`);
      lines.push(`${apiKeyName}=${escapeEnvValue(db.apiKey)}`);
      emittedKeys.add(urlKey);
      emittedKeys.add(apiKeyName);
    });
    lines.push('');
  } else if ((env.SUPABASE_URL || '').trim()) {
    lines.push('# --- رابط مشروع Supabase العام ---');
    lines.push(`SUPABASE_URL=${escapeEnvValue((env.SUPABASE_URL || '').trim())}`);
    emittedKeys.add('SUPABASE_URL');
    lines.push('');
  }

  // 3. Meta Channels from Vault (plus non-secret numeric IDs if set in host env)
  const mc = vault.metaChannels || {};
  const effMeta = resolveEffectiveMetaChannels(mc, env);
  const metaPairs: Array<[string, string | undefined]> = [
    ['META_VERIFY_TOKEN', mc.metaVerifyToken],
    ['WHATSAPP_ACCESS_TOKEN', mc.whatsappAccessToken],
    ['WHATSAPP_PHONE_NUMBER_ID', mc.whatsappPhoneNumberId || effMeta.whatsappPhoneNumberId],
    ['FACEBOOK_PAGE_ACCESS_TOKEN', mc.facebookPageAccessToken],
    ['FACEBOOK_PAGE_ID', mc.facebookPageId || effMeta.facebookPageId],
  ];
  const configuredMeta = metaPairs.filter(([, val]) => Boolean(val && val.trim()));
  if (configuredMeta.length > 0) {
    lines.push('# --- توكينات واتساب وفيسبوك (Meta Cloud API) ---');
    for (const [k, v] of configuredMeta) {
      lines.push(`${k}=${escapeEnvValue((v || '').trim())}`);
      emittedKeys.add(k);
    }
    lines.push('');
  }

  // 4. Custom Variables & Extra Fields
  const customVars = vault.customVariables || [];
  if (customVars.length > 0) {
    lines.push('# --- المتغيرات والتوكينات المخصصة وحقولها الإضافية ---');
    for (const v of customVars) {
      lines.push(`# ${v.label} [${v.category}]${v.notes ? ` - ${v.notes}` : ''}`);
      lines.push(`${v.name}=${escapeEnvValue(v.value)}`);
      emittedKeys.add(v.name);
      for (const fld of v.extraFields || []) {
        const sub = sanitizeCustomVarName(fld.key) || 'EXTRA';
        const subKey = `${v.name}__${sub}`;
        lines.push(`${subKey}=${escapeEnvValue(fld.value)}`);
        emittedKeys.add(subKey);
      }
    }
    lines.push('');
  }

  // 5. Remaining Standard System Variables (never expose server-only process.env secrets)
  const hostKeys: Array<keyof VaultEnvHints> = [
    'GEMINI_API_KEY',
    'GROQ_API_KEY',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'META_VERIFY_TOKEN',
    'WHATSAPP_ACCESS_TOKEN',
    'WHATSAPP_PHONE_NUMBER_ID',
    'FACEBOOK_PAGE_ACCESS_TOKEN',
    'FACEBOOK_PAGE_ID',
    'ADMIN_PASSWORD',
    'VAULT_MASTER_KEY',
    'SESSION_SECRET',
  ];
  const remainingHostKeys = hostKeys.filter((hk) => !emittedKeys.has(hk));
  if (remainingHostKeys.length > 0) {
    lines.push('# --- بقية متغيرات النظام (الأسرار المضبوطة في الاستضافة محمية على الخادم) ---');
    for (const hk of remainingHostKeys) {
      const hasHost = Boolean((env[hk] || '').trim());
      if (hasHost) {
        lines.push(`# ${hk}=<CONFIGURED_IN_HOST_SECRETS>`);
      } else {
        lines.push(`# ${hk}=<غير مضبوط في الخزنة بعد>`);
        lines.push(`${hk}=`);
      }
    }
    lines.push('');
  }

  return {
    exportedAt,
    stats: {
      aiKeys: vault.aiKeys.length,
      databases: vault.databases.length,
      customVariables: customVars.length,
      metaFields: configuredMeta.length,
    },
    envText: lines.join('\n'),
    jsonBundle: {
      format: 'eissa-aly-vault-bundle',
      version: 1,
      exportedAt,
      aiKeys: vault.aiKeys,
      databases: vault.databases,
      metaChannels: mc,
      customVariables: customVars,
    },
  };
}

export interface BulkImportEntryInput {
  key: string;
  value: string;
  label?: string;
  category?: VaultVariableCategory;
  notes?: string;
}

export function applyBulkVaultImport(
  currentVault: VaultSecretsPayload,
  params: {
    entries?: BulkImportEntryInput[];
    jsonBundle?: Partial<VaultSecretsPayload> | null;
  },
): {
  nextVault: VaultSecretsPayload;
  importedCount: number;
  summary: string[];
} {
  const nextVault: VaultSecretsPayload = {
    aiKeys: [...currentVault.aiKeys],
    databases: [...currentVault.databases],
    replacedEnvIds: [...(currentVault.replacedEnvIds || [])],
    metaChannels: { ...(currentVault.metaChannels || {}) },
    customVariables: [...(currentVault.customVariables || [])],
  };

  let importedCount = 0;
  const summary: string[] = [];

  if (params.jsonBundle && typeof params.jsonBundle === 'object') {
    const jb = params.jsonBundle;
    if (Array.isArray(jb.aiKeys)) {
      for (const k of jb.aiKeys) {
        if (!k || typeof k.apiKey !== 'string' || k.apiKey.trim().length < 8) continue;
        if (!['gemini', 'groq', 'openai_compatible'].includes(k.provider)) continue;
        if (nextVault.aiKeys.some((ex) => ex.apiKey === k.apiKey.trim())) continue;
        nextVault.aiKeys.push({
          ...k,
          id: createVaultId('aikey'),
          apiKey: k.apiKey.trim(),
          extraFields: sanitizeExtraFields(k.extraFields || []),
        });
        importedCount++;
      }
    }
    if (Array.isArray(jb.databases)) {
      for (const d of jb.databases) {
        if (!d || typeof d.projectUrl !== 'string' || typeof d.apiKey !== 'string') continue;
        try {
          const cleanUrl = validateSupabaseUrl(d.projectUrl);
          if (nextVault.databases.some((ex) => ex.projectUrl === cleanUrl)) continue;
          nextVault.databases.push({
            ...d,
            id: createVaultId('supa'),
            engine: 'supabase',
            projectUrl: cleanUrl,
            apiKey: d.apiKey.trim(),
          });
          importedCount++;
        } catch {
          // skip invalid URL
        }
      }
    }
    if (jb.metaChannels && typeof jb.metaChannels === 'object') {
      const mc = jb.metaChannels;
      if (mc.metaVerifyToken) {
        nextVault.metaChannels!.metaVerifyToken = String(mc.metaVerifyToken).trim().slice(0, 256);
        importedCount++;
      }
      if (mc.whatsappAccessToken) {
        nextVault.metaChannels!.whatsappAccessToken = String(mc.whatsappAccessToken).trim().slice(0, 512);
        importedCount++;
      }
      if (mc.whatsappPhoneNumberId && isValidMetaNumericId(String(mc.whatsappPhoneNumberId))) {
        nextVault.metaChannels!.whatsappPhoneNumberId = String(mc.whatsappPhoneNumberId).trim();
        importedCount++;
      }
      if (mc.facebookPageAccessToken) {
        nextVault.metaChannels!.facebookPageAccessToken = String(mc.facebookPageAccessToken).trim().slice(0, 512);
        importedCount++;
      }
      if (mc.facebookPageId && isValidMetaNumericId(String(mc.facebookPageId))) {
        nextVault.metaChannels!.facebookPageId = String(mc.facebookPageId).trim();
        importedCount++;
      }
    }
    if (Array.isArray(jb.customVariables)) {
      for (const v of jb.customVariables) {
        if (!v || typeof v.name !== 'string' || typeof v.value !== 'string') continue;
        const cleanName = sanitizeCustomVarName(v.name);
        if (!cleanName || !v.value.trim()) continue;
        const existingIdx = nextVault.customVariables!.findIndex((ex) => ex.name === cleanName);
        const rec: VaultCustomVariableRecord = {
          id: existingIdx >= 0 ? nextVault.customVariables![existingIdx].id : createVaultId('var'),
          name: cleanName,
          label: (v.label || cleanName).trim().slice(0, 80),
          category: ['api', 'token', 'payment', 'cloud', 'channel', 'other'].includes(v.category)
            ? v.category
            : 'token',
          value: v.value.trim().slice(0, 2048),
          isSecret: v.isSecret !== false,
          notes: typeof v.notes === 'string' ? v.notes.trim().slice(0, 240) : '',
          extraFields: sanitizeExtraFields(v.extraFields || []),
          updatedAt: Date.now(),
        };
        if (existingIdx >= 0) {
          nextVault.customVariables![existingIdx] = rec;
        } else {
          nextVault.customVariables!.unshift(rec);
        }
        importedCount++;
      }
    }
    if (importedCount > 0) {
      summary.push(`تم استيراد ${importedCount} عنصر من ملف النسخة الاحتياطية.`);
    }
    return { nextVault, importedCount, summary };
  }

  const entries = Array.isArray(params.entries) ? params.entries : [];
  let pendingSupaUrl = '';
  let pendingSupaKey = '';
  let pendingCustomBaseUrl = '';

  for (const item of entries) {
    if (!item || typeof item.key !== 'string' || typeof item.value !== 'string') continue;
    const rawKey = sanitizeCustomVarName(item.key);
    const upperKey = rawKey.toUpperCase();
    const val = item.value.trim().slice(0, 2048);
    if (!rawKey || !val) continue;

    if (upperKey === 'OPENAI_BASE_URL' || upperKey.startsWith('OPENAI_COMPATIBLE_BASE_URL')) {
      try {
        pendingCustomBaseUrl = validateCustomAiBaseUrl(val);
      } catch {
        // ignore invalid url
      }
      continue;
    }

    const detectedAi = detectFreeAiPresetFromVar(rawKey, val, pendingCustomBaseUrl);
    if (detectedAi && !upperKey.startsWith('OPENAI_COMPATIBLE_API_KEY')) {
      if (!nextVault.aiKeys.some((k) => k.apiKey === val)) {
        nextVault.aiKeys.push({
          id: createVaultId('aikey'),
          label: item.label || detectedAi.label || rawKey,
          provider: detectedAi.provider,
          apiKey: val,
          baseUrl: detectedAi.baseUrl,
          model: detectedAi.model,
          priority: nextVault.aiKeys.length + 1,
          enabled: true,
          usageCount: 0,
          lastStatus: 'untested',
        });
        importedCount++;
        summary.push(`AI: ${rawKey}`);
      }
      continue;
    }

    if (upperKey.startsWith('OPENAI_COMPATIBLE_API_KEY') && val.length >= 8) {
      const base = pendingCustomBaseUrl;
      if (base && !nextVault.aiKeys.some((k) => k.apiKey === val)) {
        nextVault.aiKeys.push({
          id: createVaultId('aikey'),
          label: item.label || rawKey,
          provider: 'openai_compatible',
          apiKey: val,
          baseUrl: base,
          priority: nextVault.aiKeys.length + 1,
          enabled: true,
          usageCount: 0,
          lastStatus: 'untested',
        });
        importedCount++;
        summary.push(`AI: ${rawKey}`);
        continue;
      }
    }

    if (upperKey.startsWith('SUPABASE_URL')) {
      try {
        pendingSupaUrl = validateSupabaseUrl(val);
      } catch {
        // fall through
      }
      if (pendingSupaUrl && pendingSupaKey) {
        if (!nextVault.databases.some((d) => d.projectUrl === pendingSupaUrl)) {
          nextVault.databases.push({
            id: createVaultId('supa'),
            label: `Supabase (${new URL(pendingSupaUrl).hostname.split('.')[0]})`,
            engine: 'supabase',
            projectUrl: pendingSupaUrl,
            apiKey: pendingSupaKey,
            capacityLimitMb: 500,
            usedBytes: 0,
            recordCount: 0,
            reachable: null,
            tablesReady: null,
            latencyMs: null,
            status: 'untested',
            priority: nextVault.databases.length + 1,
            autoFailover: true,
          });
          importedCount++;
          summary.push('Supabase Database');
        }
        pendingSupaUrl = '';
        pendingSupaKey = '';
      }
      continue;
    }

    if (
      upperKey.startsWith('SUPABASE_SERVICE_ROLE_KEY') ||
      upperKey.startsWith('SUPABASE_SECRET_KEY')
    ) {
      pendingSupaKey = val;
      if (pendingSupaUrl && pendingSupaKey) {
        if (!nextVault.databases.some((d) => d.projectUrl === pendingSupaUrl)) {
          nextVault.databases.push({
            id: createVaultId('supa'),
            label: `Supabase (${new URL(pendingSupaUrl).hostname.split('.')[0]})`,
            engine: 'supabase',
            projectUrl: pendingSupaUrl,
            apiKey: pendingSupaKey,
            capacityLimitMb: 500,
            usedBytes: 0,
            recordCount: 0,
            reachable: null,
            tablesReady: null,
            latencyMs: null,
            status: 'untested',
            priority: nextVault.databases.length + 1,
            autoFailover: true,
          });
          importedCount++;
          summary.push('Supabase Database');
        }
        pendingSupaUrl = '';
        pendingSupaKey = '';
      }
      continue;
    }

    if (upperKey === 'META_VERIFY_TOKEN') {
      nextVault.metaChannels!.metaVerifyToken = val.slice(0, 256);
      importedCount++;
      summary.push('META_VERIFY_TOKEN');
      continue;
    }
    if (upperKey === 'WHATSAPP_ACCESS_TOKEN') {
      nextVault.metaChannels!.whatsappAccessToken = val.slice(0, 512);
      importedCount++;
      summary.push('WHATSAPP_ACCESS_TOKEN');
      continue;
    }
    if (upperKey === 'WHATSAPP_PHONE_NUMBER_ID' && isValidMetaNumericId(val)) {
      nextVault.metaChannels!.whatsappPhoneNumberId = val;
      importedCount++;
      summary.push('WHATSAPP_PHONE_NUMBER_ID');
      continue;
    }
    if (upperKey === 'FACEBOOK_PAGE_ACCESS_TOKEN') {
      nextVault.metaChannels!.facebookPageAccessToken = val.slice(0, 512);
      importedCount++;
      summary.push('FACEBOOK_PAGE_ACCESS_TOKEN');
      continue;
    }
    if (upperKey === 'FACEBOOK_PAGE_ID' && isValidMetaNumericId(val)) {
      nextVault.metaChannels!.facebookPageId = val;
      importedCount++;
      summary.push('FACEBOOK_PAGE_ID');
      continue;
    }

    // Handle extra fields in VAR__SUBFIELD syntax
    if (rawKey.includes('__')) {
      const [parentName, subKey] = rawKey.split('__', 2);
      const parentIdx = nextVault.customVariables!.findIndex((v) => v.name === parentName);
      if (parentIdx >= 0 && subKey) {
        const parent = nextVault.customVariables![parentIdx];
        const existingExtras = [...(parent.extraFields || [])];
        const subIdx = existingExtras.findIndex((f) => f.key === subKey);
        if (subIdx >= 0) {
          existingExtras[subIdx] = { ...existingExtras[subIdx], value: val };
        } else {
          existingExtras.push({
            id: createVaultId('fld'),
            key: subKey,
            value: val,
            isSecret: true,
          });
        }
        nextVault.customVariables![parentIdx] = {
          ...parent,
          extraFields: existingExtras,
          updatedAt: Date.now(),
        };
        importedCount++;
        continue;
      }
    }

    // Standard Custom Variable
    const existingIdx = nextVault.customVariables!.findIndex((v) => v.name === rawKey);
    const rec: VaultCustomVariableRecord = {
      id: existingIdx >= 0 ? nextVault.customVariables![existingIdx].id : createVaultId('var'),
      name: rawKey,
      label: (item.label || rawKey).trim().slice(0, 80),
      category: item.category || 'token',
      value: val,
      isSecret: true,
      notes: (item.notes || 'مستورد عبر اللصق السريع').slice(0, 240),
      extraFields: existingIdx >= 0 ? nextVault.customVariables![existingIdx].extraFields : [],
      updatedAt: Date.now(),
    };
    if (existingIdx >= 0) {
      nextVault.customVariables![existingIdx] = rec;
    } else {
      nextVault.customVariables!.unshift(rec);
    }
    importedCount++;
    summary.push(rawKey);
  }

  return { nextVault, importedCount, summary };
}

export interface VaultDbSyncStatus {
  synced: boolean;
  dbLabel?: string;
  tableMissing?: boolean;
  lastSyncedAt?: number;
  lastError?: string;
}

export async function saveEncryptedVaultToSupabase(
  allDbs: VaultDatabaseRecord[],
  encryptedBlob: string,
  claimedAdminJson = '',
): Promise<VaultDbSyncStatus> {
  if (!allDbs || allDbs.length === 0) {
    return {
      synced: false,
      lastError: 'لم يتم ربط قاعدة بيانات Supabase بعد.',
    };
  }

  let tableMissing = false;
  let lastError: string | undefined;

  for (const db of allDbs) {
    try {
      const baseUrl = validateSupabaseUrl(db.projectUrl);
      const res = await fetch(`${baseUrl}/rest/v1/store_vault_state?on_conflict=id`, {
        method: 'POST',
        headers: supabaseHeaders(db.apiKey, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify({
          id: 'primary',
          encrypted_blob: encryptedBlob,
          claimed_admin_json: claimedAdminJson,
          updated_at: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        return {
          synced: true,
          dbLabel: db.label,
          tableMissing: false,
          lastSyncedAt: Date.now(),
        };
      }
      const errText = await res.text().catch(() => '');
      if (
        res.status === 404 ||
        /store_vault_state|PGRST205|42P01|does not exist/i.test(errText)
      ) {
        tableMissing = true;
        lastError =
          'جدول store_vault_state غير موجود بعد في Supabase — نفّذ كود SQL المحدّث داخل SQL Editor لحفظ الأسرار تلقائياً في القاعدة.';
      } else {
        lastError = `تعذر حفظ الأسرار في ${db.label} (${res.status}): ${errText.slice(0, 140)}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'تعذر الاتصال بـ Supabase.';
    }
  }

  return {
    synced: false,
    tableMissing,
    lastError,
  };
}

export async function loadEncryptedVaultFromSupabase(allDbs: VaultDatabaseRecord[]): Promise<{
  encryptedBlob?: string;
  claimedAdminJson?: string;
  dbLabel?: string;
  tableMissing?: boolean;
  lastError?: string;
} | null> {
  if (!allDbs || allDbs.length === 0) return null;

  for (const db of allDbs) {
    try {
      const baseUrl = validateSupabaseUrl(db.projectUrl);
      const res = await fetch(
        `${baseUrl}/rest/v1/store_vault_state?id=eq.primary&select=encrypted_blob,claimed_admin_json,updated_at&limit=1`,
        { headers: supabaseHeaders(db.apiKey) },
      );
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        if (
          res.status === 404 ||
          /store_vault_state|PGRST205|42P01|does not exist/i.test(errText)
        ) {
          return { tableMissing: true };
        }
        continue;
      }
      const rows = (await res.json()) as Array<{
        encrypted_blob?: string;
        claimed_admin_json?: string;
      }>;
      if (Array.isArray(rows) && rows.length > 0) {
        return {
          encryptedBlob: rows[0].encrypted_blob || undefined,
          claimedAdminJson: rows[0].claimed_admin_json || undefined,
          dbLabel: db.label,
        };
      }
    } catch {
      // Try next database
    }
  }

  return null;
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

const KNOWN_HOST_ENV_META: Array<{
  key: string;
  label: string;
  category: 'ai' | 'database' | 'channel' | 'security' | 'other';
}> = [
  { key: 'ADMIN_PASSWORD', label: 'كلمة مرور لوحة تحكم الأدمن', category: 'security' },
  { key: 'SESSION_SECRET', label: 'مفتاح توقيع جلسات الأدمن', category: 'security' },
  { key: 'VAULT_MASTER_KEY', label: 'مفتاح التشفير الرئيسي للخزنة (AES-256-GCM)', category: 'security' },
  { key: 'SUPABASE_URL', label: 'رابط مشروع Supabase الأساسي', category: 'database' },
  { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'مفتاح صلاحية Supabase السري', category: 'database' },
  { key: 'GEMINI_API_KEY', label: 'مفتاح Google Gemini', category: 'ai' },
  { key: 'GROQ_API_KEY', label: 'مفتاح Groq السريع', category: 'ai' },
  { key: 'OPENROUTER_API_KEY', label: 'مفتاح OpenRouter المجاني', category: 'ai' },
  { key: 'CEREBRAS_API_KEY', label: 'مفتاح Cerebras المجاني', category: 'ai' },
  { key: 'SAMBANOVA_API_KEY', label: 'مفتاح SambaNova المجاني', category: 'ai' },
  { key: 'MISTRAL_API_KEY', label: 'مفتاح Mistral AI', category: 'ai' },
  { key: 'HUGGINGFACE_API_KEY', label: 'مفتاح Hugging Face', category: 'ai' },
  { key: 'HF_TOKEN', label: 'توكن Hugging Face (HF_TOKEN)', category: 'ai' },
  { key: 'NVIDIA_API_KEY', label: 'مفتاح NVIDIA NIM', category: 'ai' },
  { key: 'TOGETHER_API_KEY', label: 'مفتاح Together AI', category: 'ai' },
  { key: 'FIREWORKS_API_KEY', label: 'مفتاح Fireworks AI', category: 'ai' },
  { key: 'DEEPSEEK_API_KEY', label: 'مفتاح DeepSeek', category: 'ai' },
  { key: 'OPENAI_COMPATIBLE_API_KEY', label: 'مفتاح مزود AI مخصص', category: 'ai' },
  { key: 'OPENAI_COMPATIBLE_BASE_URL', label: 'رابط Base URL لمزود AI مخصص', category: 'ai' },
  { key: 'OPENAI_API_KEY', label: 'مفتاح OpenAI / متوافق', category: 'ai' },
  { key: 'OPENAI_BASE_URL', label: 'رابط OpenAI Base URL', category: 'ai' },
  { key: 'META_VERIFY_TOKEN', label: 'توكن تحقق Webhook واتساب وفيسبوك', category: 'channel' },
  { key: 'WHATSAPP_ACCESS_TOKEN', label: 'توكن WhatsApp Cloud API', category: 'channel' },
  { key: 'WHATSAPP_PHONE_NUMBER_ID', label: 'معرّف رقم واتساب للأعمال', category: 'channel' },
  { key: 'FACEBOOK_PAGE_ACCESS_TOKEN', label: 'توكن صفحة فيسبوك', category: 'channel' },
  { key: 'FACEBOOK_PAGE_ID', label: 'معرّف صفحة فيسبوك الرقمي', category: 'channel' },
];

export function buildAdminVaultRevealPayload(
  vault: VaultSecretsPayload,
  env: VaultEnvHints,
  allTrackedDbs: VaultDatabaseRecord[],
  dbSyncStatus?: VaultDbSyncStatus,
): AdminRevealPayload {
  const replaced = vault.replacedEnvIds || [];

  const seenAiKeys = new Set<string>();
  const aiKeys: AdminRevealPayload['aiKeys'] = [];
  for (const k of [...vault.aiKeys].sort((a, b) => a.priority - b.priority)) {
    seenAiKeys.add(k.apiKey.trim());
    aiKeys.push({
      id: k.id,
      label: k.label,
      provider: k.provider,
      model: k.model,
      baseUrl: k.baseUrl,
      apiKey: k.apiKey,
      source: 'vault',
      lastStatus: k.lastStatus,
      extraFields: (k.extraFields || []).map((f) => ({
        id: f.id,
        key: f.key,
        value: f.value,
        isSecret: f.isSecret,
      })),
    });
  }
  for (const k of buildEnvAiCandidates(env).filter((x) => !replaced.includes(x.id))) {
    if (seenAiKeys.has(k.apiKey.trim())) continue;
    seenAiKeys.add(k.apiKey.trim());
    aiKeys.push({
      id: k.id,
      label: k.label,
      provider: k.provider,
      model: k.model,
      baseUrl: k.baseUrl,
      apiKey: k.apiKey,
      source: 'env',
      lastStatus: k.lastStatus,
      extraFields: [],
    });
  }

  const databases: AdminRevealPayload['databases'] = allTrackedDbs.map((db) => ({
    id: db.id,
    label: db.label,
    projectUrl: db.projectUrl,
    apiKey: db.apiKey,
    source: db.id === 'env_supabase' ? 'env' : 'vault',
    status: db.status,
  }));

  const customVariables: AdminRevealPayload['customVariables'] = (vault.customVariables || []).map(
    (v) => ({
      id: v.id,
      name: v.name,
      label: v.label,
      category: v.category,
      value: v.value,
      notes: v.notes,
      isSecret: v.isSecret,
      extraFields: (v.extraFields || []).map((f) => ({
        id: f.id,
        key: f.key,
        value: f.value,
        isSecret: f.isSecret,
      })),
    }),
  );

  const effMeta = resolveEffectiveMetaChannels(vault.metaChannels, env);
  const metaChannels: AdminRevealPayload['metaChannels'] = [];
  const pushMeta = (
    key: string,
    label: string,
    value: string | undefined,
    src: 'vault' | 'env' | 'none',
  ) => {
    if (value && value.trim()) {
      metaChannels.push({
        key,
        label,
        value: value.trim(),
        source: src === 'vault' ? 'vault' : 'env',
      });
    }
  };
  pushMeta('META_VERIFY_TOKEN', 'توكن التحقق من Webhook', effMeta.metaVerifyToken, effMeta.source.verifyToken);
  pushMeta('WHATSAPP_ACCESS_TOKEN', 'توكن واتساب Cloud API', effMeta.whatsappAccessToken, effMeta.source.whatsapp);
  pushMeta('WHATSAPP_PHONE_NUMBER_ID', 'معرّف رقم واتساب للأعمال', effMeta.whatsappPhoneNumberId, effMeta.source.whatsapp);
  pushMeta('FACEBOOK_PAGE_ACCESS_TOKEN', 'توكن صفحة فيسبوك', effMeta.facebookPageAccessToken, effMeta.source.facebook);
  pushMeta('FACEBOOK_PAGE_ID', 'معرّف صفحة فيسبوك', effMeta.facebookPageId, effMeta.source.facebook);

  const envRecord = env as Record<string, string | undefined>;
  const hostEnvSecrets: AdminRevealPayload['hostEnvSecrets'] = [];
  const emittedEnvKeys = new Set<string>();

  for (const spec of KNOWN_HOST_ENV_META) {
    const val = (envRecord[spec.key] || '').trim();
    if (!val) continue;
    emittedEnvKeys.add(spec.key);
    hostEnvSecrets.push({
      key: spec.key,
      label: spec.label,
      category: spec.category,
      value: val,
    });
  }

  for (const [k, rawVal] of Object.entries(envRecord)) {
    if (emittedEnvKeys.has(k) || typeof rawVal !== 'string') continue;
    const val = rawVal.trim();
    if (!val || isSystemShellEnvKey(k)) continue;
    if (/^(NODE_ENV|PORT|PATH|HOME|PWD|SHELL|TERM|USER|HOSTNAME|LANG|SHLVL|OLDPWD|TMPDIR)$/i.test(k)) {
      continue;
    }
    emittedEnvKeys.add(k);
    hostEnvSecrets.push({
      key: k,
      label: `متغير الاستضافة (${k})`,
      category: /KEY|TOKEN|SECRET|PASS/i.test(k) ? 'security' : 'other',
      value: val,
    });
  }

  return {
    revealedAt: new Date().toISOString(),
    dbSyncStatus,
    aiKeys,
    databases,
    customVariables,
    metaChannels,
    hostEnvSecrets,
  };
}

export interface FreeAiModelCatalogEntry {
  id: string;
  providerId: string;
  providerType: VaultAiProvider;
  providerLabel: string;
  displayName: string;
  kind: 'chat' | 'vision' | 'audio';
  supportsVision?: boolean;
  freeTierNote: string;
  recommended?: boolean;
}

export type FreeModelProbeStatus = 'working' | 'rate_limited' | 'failed' | 'no_key' | 'untested';

export interface FreeModelProbeResult extends FreeAiModelCatalogEntry {
  status: FreeModelProbeStatus;
  latencyMs?: number;
  error?: string;
  isLiveListed?: boolean;
  isActiveOnKey?: boolean;
}

export interface FreeProviderModelsSummary {
  providerId: string;
  providerType: VaultAiProvider;
  providerLabel: string;
  baseUrl?: string;
  hasKey: boolean;
  activeKeyId?: string;
  activeKeyLabel?: string;
  currentModel?: string;
  liveListedCount: number;
  workingCount: number;
  failedCount: number;
  models: FreeModelProbeResult[];
}

export const FREE_AI_MODELS_CATALOG: FreeAiModelCatalogEntry[] = [
  // Groq Free Tier Models
  {
    id: 'llama-3.3-70b-versatile',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'Llama 3.3 · 70B Versatile',
    kind: 'chat',
    freeTierNote: 'الأفضل للعربية والردود الدقيقة مجاناً',
    recommended: true,
  },
  {
    id: 'llama-3.1-8b-instant',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'Llama 3.1 · 8B Instant',
    kind: 'chat',
    freeTierNote: 'استجابة فورية وحصة يومية كبيرة',
  },
  {
    id: 'meta-llama/llama-4-scout-17b-16e-instruct',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'Llama 4 Scout · 17B (صور + دردشة)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'يدعم تحليل الصور والدردشة مجاناً على Groq',
    recommended: true,
  },
  {
    id: 'meta-llama/llama-4-maverick-17b-128e-instruct',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'Llama 4 Maverick · 17B (متقدم + صور)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'نموذج Llama 4 متقدم لفهم الصور والنصوص',
  },
  {
    id: 'openai/gpt-oss-120b',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'OpenAI GPT-OSS · 120B',
    kind: 'chat',
    freeTierNote: 'نموذج مفتوح كبير من OpenAI عبر Groq مجاناً',
  },
  {
    id: 'openai/gpt-oss-20b',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'OpenAI GPT-OSS · 20B',
    kind: 'chat',
    freeTierNote: 'سريع وخفيف ومجاني على Groq',
  },
  {
    id: 'qwen/qwen3-32b',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'Qwen 3 · 32B',
    kind: 'chat',
    freeTierNote: 'ممتاز في التحليل والمنطق مجاناً على Groq',
  },
  {
    id: 'whisper-large-v3-turbo',
    providerId: 'groq',
    providerType: 'groq',
    providerLabel: 'Groq (مجاني سريع)',
    displayName: 'Whisper Large V3 Turbo (صوت)',
    kind: 'audio',
    freeTierNote: 'للبحث الصوتي وتفريغ الميكروفون بالعربية مجاناً',
  },
  // OpenRouter Free (:free)
  {
    id: 'meta-llama/llama-3.3-70b-instruct:free',
    providerId: 'openrouter',
    providerType: 'openai_compatible',
    providerLabel: 'OpenRouter (:free)',
    displayName: 'Llama 3.3 70B (:free)',
    kind: 'chat',
    freeTierNote: 'مجاني بالكامل عبر OpenRouter',
    recommended: true,
  },
  {
    id: 'google/gemma-3-27b-it:free',
    providerId: 'openrouter',
    providerType: 'openai_compatible',
    providerLabel: 'OpenRouter (:free)',
    displayName: 'Gemma 3 27B (:free + صور)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'يدعم الصور والعربية مجاناً',
  },
  {
    id: 'deepseek/deepseek-chat-v3-0324:free',
    providerId: 'openrouter',
    providerType: 'openai_compatible',
    providerLabel: 'OpenRouter (:free)',
    displayName: 'DeepSeek V3 (:free)',
    kind: 'chat',
    freeTierNote: 'ذكي جداً في التحليل والتجارة مجاناً',
  },
  {
    id: 'qwen/qwen2.5-vl-72b-instruct:free',
    providerId: 'openrouter',
    providerType: 'openai_compatible',
    providerLabel: 'OpenRouter (:free)',
    displayName: 'Qwen 2.5 VL 72B (:free + صور)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'قراءة النصوص والأكواد من الصور مجاناً',
  },
  // Cerebras
  {
    id: 'llama-3.3-70b',
    providerId: 'cerebras',
    providerType: 'openai_compatible',
    providerLabel: 'Cerebras (مجاني)',
    displayName: 'Llama 3.3 70B (Cerebras)',
    kind: 'chat',
    freeTierNote: 'سرعة فائقة وحصة مجانية يومية',
    recommended: true,
  },
  {
    id: 'llama3.1-8b',
    providerId: 'cerebras',
    providerType: 'openai_compatible',
    providerLabel: 'Cerebras (مجاني)',
    displayName: 'Llama 3.1 8B (Cerebras)',
    kind: 'chat',
    freeTierNote: 'نموذج خفيف احتياطي مجاني',
  },
  {
    id: 'qwen-3-32b',
    providerId: 'cerebras',
    providerType: 'openai_compatible',
    providerLabel: 'Cerebras (مجاني)',
    displayName: 'Qwen 3 32B (Cerebras)',
    kind: 'chat',
    freeTierNote: 'نموذج Qwen مجاني على Cerebras',
  },
  // SambaNova
  {
    id: 'Meta-Llama-3.3-70B-Instruct',
    providerId: 'sambanova',
    providerType: 'openai_compatible',
    providerLabel: 'SambaNova (مجاني + صور)',
    displayName: 'Llama 3.3 70B (SambaNova)',
    kind: 'chat',
    freeTierNote: 'مجاني مع رصيد تجريبي مستمر',
    recommended: true,
  },
  {
    id: 'Llama-3.2-11B-Vision-Instruct',
    providerId: 'sambanova',
    providerType: 'openai_compatible',
    providerLabel: 'SambaNova (مجاني + صور)',
    displayName: 'Llama 3.2 11B Vision',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'يدعم البحث بالصور مجاناً',
  },
  // Mistral
  {
    id: 'mistral-small-latest',
    providerId: 'mistral',
    providerType: 'openai_compatible',
    providerLabel: 'Mistral AI (مجاني + صور)',
    displayName: 'Mistral Small Latest',
    kind: 'chat',
    freeTierNote: 'باقة تجريبية مجانية سريعة',
    recommended: true,
  },
  {
    id: 'pixtral-12b-2409',
    providerId: 'mistral',
    providerType: 'openai_compatible',
    providerLabel: 'Mistral AI (مجاني + صور)',
    displayName: 'Pixtral 12B (صور)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'نموذج صور مجاني من Mistral',
  },
  // Hugging Face
  {
    id: 'Qwen/Qwen2.5-72B-Instruct',
    providerId: 'huggingface',
    providerType: 'openai_compatible',
    providerLabel: 'Hugging Face (مجاني)',
    displayName: 'Qwen 2.5 72B Instruct',
    kind: 'chat',
    freeTierNote: 'يعمل بحساب Hugging Face المجاني',
    recommended: true,
  },
  {
    id: 'Qwen/Qwen2.5-VL-7B-Instruct',
    providerId: 'huggingface',
    providerType: 'openai_compatible',
    providerLabel: 'Hugging Face (مجاني)',
    displayName: 'Qwen 2.5 VL 7B (صور)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'يدعم قراءة الصور مجاناً',
  },
  // NVIDIA NIM
  {
    id: 'meta/llama-3.3-70b-instruct',
    providerId: 'nvidia',
    providerType: 'openai_compatible',
    providerLabel: 'NVIDIA NIM (مجاني)',
    displayName: 'Llama 3.3 70B (NVIDIA NIM)',
    kind: 'chat',
    freeTierNote: 'رصيد مجاني للمطورين من NVIDIA',
    recommended: true,
  },
  // Together AI
  {
    id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo-Free',
    providerId: 'together',
    providerType: 'openai_compatible',
    providerLabel: 'Together AI (مجاني)',
    displayName: 'Llama 3.3 70B Turbo Free',
    kind: 'chat',
    freeTierNote: 'مجاني عبر Together AI',
    recommended: true,
  },
  // Google Gemini
  {
    id: 'gemini-4-hydrogen',
    providerId: 'gemini',
    providerType: 'gemini',
    providerLabel: 'Google Gemini (اختياري)',
    displayName: 'Gemini Flash (متعدد الوسائط)',
    kind: 'vision',
    supportsVision: true,
    freeTierNote: 'يدعم الصور والصوت والفيديو',
  },
];

export function identifyPresetIdForRecord(record: VaultAiKeyRecord): string {
  if (record.provider === 'groq') return 'groq';
  if (record.provider === 'gemini') return 'gemini';
  const base = (record.baseUrl || '').toLowerCase();
  if (base.includes('groq.com')) return 'groq';
  if (base.includes('openrouter.ai')) return 'openrouter';
  if (base.includes('cerebras.ai')) return 'cerebras';
  if (base.includes('sambanova.ai')) return 'sambanova';
  if (base.includes('mistral.ai')) return 'mistral';
  if (base.includes('huggingface.co')) return 'huggingface';
  if (base.includes('nvidia.com')) return 'nvidia';
  if (base.includes('together.xyz')) return 'together';
  if (base.includes('fireworks.ai')) return 'fireworks';
  if (base.includes('deepseek.com')) return 'deepseek';
  return 'openai_compatible';
}

export function getFallbackChatModelsForRecord(
  record: VaultAiKeyRecord,
  requestedModel?: string,
): string[] {
  const presetId = identifyPresetIdForRecord(record);
  const catalogChatModels = FREE_AI_MODELS_CATALOG.filter(
    (m) => m.providerId === presetId && m.kind !== 'audio',
  ).map((m) => m.id);

  const list: string[] = [];
  if (requestedModel && requestedModel.trim()) {
    list.push(requestedModel.trim());
  }
  if (record.model && record.model.trim()) {
    list.push(record.model.trim());
  }
  list.push(...catalogChatModels);

  if (list.length === 0) {
    list.push(record.provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini');
  }
  return Array.from(new Set(list));
}

export async function fetchProviderLiveModelIds(
  record: VaultAiKeyRecord,
): Promise<{ ok: boolean; modelIds: string[]; status: number; error?: string }> {
  try {
    if (record.provider === 'gemini') {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=20', {
        headers: { 'x-goog-api-key': record.apiKey },
      });
      if (!res.ok) {
        return { ok: false, modelIds: [], status: res.status, error: `HTTP ${res.status}` };
      }
      const data = (await res.json().catch(() => ({}))) as {
        models?: Array<{ name?: string }>;
      };
      const ids = (data.models || [])
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter(Boolean);
      return { ok: true, modelIds: ids, status: 200 };
    }

    const base =
      record.provider === 'groq'
        ? 'https://api.groq.com/openai/v1'
        : validateCustomAiBaseUrl(record.baseUrl || '');
    const res = await fetch(`${base}/models`, {
      headers: {
        Authorization: `Bearer ${record.apiKey}`,
        'User-Agent': 'EissaAlyStore/1.0',
      },
    });
    if (!res.ok) {
      return { ok: false, modelIds: [], status: res.status, error: `HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; pricing?: { prompt?: string; completion?: string } }>;
    };
    let rows = Array.isArray(data.data) ? data.data : [];
    if (base.includes('openrouter.ai')) {
      rows = rows.filter(
        (m) =>
          (m.id || '').endsWith(':free') ||
          (m.pricing?.prompt === '0' && m.pricing?.completion === '0'),
      );
    }
    const ids = rows.map((m) => (m.id || '').trim()).filter(Boolean);
    return { ok: true, modelIds: ids, status: 200 };
  } catch (err) {
    return {
      ok: false,
      modelIds: [],
      status: 500,
      error: err instanceof Error ? err.message : 'تعذر جلب قائمة النماذج.',
    };
  }
}

export async function probeSingleFreeModel(
  record: VaultAiKeyRecord,
  modelId: string,
  kind: 'chat' | 'vision' | 'audio',
  liveIds?: string[],
): Promise<{ status: FreeModelProbeStatus; latencyMs: number; error?: string }> {
  const started = Date.now();
  if (kind === 'audio') {
    if (liveIds && liveIds.length > 0) {
      const present = liveIds.includes(modelId);
      return {
        status: present ? 'working' : 'failed',
        latencyMs: Date.now() - started,
        error: present ? undefined : 'نموذج الصوت غير مدرج في قائمة الحساب حالياً.',
      };
    }
    return { status: 'untested', latencyMs: 0 };
  }

  if (record.provider === 'gemini') {
    const check = await testAiKeyReachability(record);
    return {
      status: check.ok ? 'working' : check.status === 'rate_limited' ? 'rate_limited' : 'failed',
      latencyMs: check.latencyMs,
      error: check.ok ? undefined : check.message,
    };
  }

  const base =
    record.provider === 'groq'
      ? 'https://api.groq.com/openai/v1'
      : record.baseUrl || '';
  if (!base) {
    return { status: 'failed', latencyMs: 0, error: 'رابط المزود غير مضبوط.' };
  }

  const out = await callOpenAiCompatibleChat(
    record.apiKey,
    base,
    modelId,
    [{ role: 'user', content: 'Say OK' }],
    { maxTokens: 4, temperature: 0 },
  );
  const latencyMs = Date.now() - started;
  if (out.ok) {
    return { status: 'working', latencyMs };
  }
  if (out.status === 429) {
    return { status: 'rate_limited', latencyMs, error: out.error || 'تجاوز حد الطلبات المجاني (429)' };
  }
  return { status: 'failed', latencyMs, error: out.error || `HTTP ${out.status}` };
}

export async function probeFreeModelsCatalog(
  vault: VaultSecretsPayload,
  env: VaultEnvHints,
  options: {
    providerId?: string;
    probeLive?: boolean;
    ephemeralTelemetry?: Map<string, AiKeyTelemetryEntry>;
  } = {},
): Promise<{
  probedAt: string;
  providers: FreeProviderModelsSummary[];
  totals: { totalModels: number; working: number; failed: number; configuredProviders: number };
}> {
  const allCandidates = resolveAllAiCandidatesOrdered(
    'auto',
    vault,
    env,
    options.ephemeralTelemetry,
  );
  const keyByPreset = new Map<string, VaultAiKeyRecord>();
  for (const { record } of allCandidates) {
    const pid = identifyPresetIdForRecord(record);
    if (!keyByPreset.has(pid)) {
      keyByPreset.set(pid, record);
    }
  }

  // Group known free providers first + any custom openai_compatible keys
  const basePresets = FREE_AI_PROVIDER_PRESETS.filter(
    (p) => p.id !== 'fireworks' && p.id !== 'deepseek',
  );
  const targetPresets = options.providerId
    ? basePresets.filter((p) => p.id === options.providerId)
    : basePresets;

  const summaries: FreeProviderModelsSummary[] = [];

  for (const preset of targetPresets) {
    const activeKey = keyByPreset.get(preset.id);
    const catalogModels = FREE_AI_MODELS_CATALOG.filter((m) => m.providerId === preset.id);

    let liveIds: string[] = [];
    let liveFetchError: string | undefined;
    if (activeKey && options.probeLive) {
      const listed = await fetchProviderLiveModelIds(activeKey);
      if (listed.ok) {
        liveIds = listed.modelIds;
      } else {
        liveFetchError = listed.error;
      }
    }

    // Merge catalog models + top live models returned by provider API (for Groq / OpenRouter)
    const knownIds = new Set(catalogModels.map((m) => m.id));
    const extraLiveEntries: FreeAiModelCatalogEntry[] = [];
    for (const lid of liveIds.slice(0, 14)) {
      if (knownIds.has(lid)) continue;
      if (/guard|tts|playai|whisper|distil-whisper|embedding/i.test(lid) && !/whisper-large-v3/i.test(lid)) {
        continue;
      }
      knownIds.add(lid);
      extraLiveEntries.push({
        id: lid,
        providerId: preset.id,
        providerType: preset.provider,
        providerLabel: preset.label,
        displayName: lid,
        kind: /vision|vl|pixtral|llama-4|gemma-3/i.test(lid) ? 'vision' : 'chat',
        supportsVision: /vision|vl|pixtral|llama-4|gemma-3/i.test(lid),
        freeTierNote: 'نموذج مكتشف مباشرة من حساب المزود',
      });
    }

    const mergedEntries = [...catalogModels, ...extraLiveEntries];
    const probeResults: FreeModelProbeResult[] = [];

    if (!activeKey) {
      for (const entry of mergedEntries) {
        probeResults.push({
          ...entry,
          status: 'no_key',
          isLiveListed: false,
          isActiveOnKey: false,
        });
      }
    } else if (!options.probeLive) {
      for (const entry of mergedEntries) {
        probeResults.push({
          ...entry,
          status:
            activeKey.lastStatus === 'error'
              ? 'untested'
              : activeKey.model === entry.id && activeKey.lastStatus === 'healthy'
                ? 'working'
                : 'untested',
          isLiveListed: false,
          isActiveOnKey: activeKey.model === entry.id || (!activeKey.model && entry.id === preset.chatModel),
        });
      }
    } else {
      // Probe with small concurrency batch to stay fast and avoid 429 burst
      const batchSize = 3;
      for (let i = 0; i < mergedEntries.length; i += batchSize) {
        const chunk = mergedEntries.slice(i, i + batchSize);
        const resChunk = await Promise.all(
          chunk.map(async (entry) => {
            const isListed = liveIds.length === 0 ? undefined : liveIds.includes(entry.id);
            if (liveFetchError && (liveFetchError.includes('401') || liveFetchError.includes('403'))) {
              return {
                ...entry,
                status: 'failed' as FreeModelProbeStatus,
                error: 'مفتاح API غير صالح أو منتهي الصلاحية.',
                isLiveListed: false,
                isActiveOnKey: activeKey.model === entry.id,
              };
            }
            const r = await probeSingleFreeModel(activeKey, entry.id, entry.kind, liveIds);
            return {
              ...entry,
              status: r.status,
              latencyMs: r.latencyMs,
              error: r.error,
              isLiveListed: isListed,
              isActiveOnKey: activeKey.model === entry.id || (!activeKey.model && entry.id === preset.chatModel),
            };
          }),
        );
        probeResults.push(...resChunk);
      }
    }

    summaries.push({
      providerId: preset.id,
      providerType: preset.provider,
      providerLabel: preset.label,
      baseUrl: preset.baseUrl,
      hasKey: Boolean(activeKey),
      activeKeyId: activeKey?.id,
      activeKeyLabel: activeKey?.label,
      currentModel: activeKey?.model || preset.chatModel,
      liveListedCount: liveIds.length,
      workingCount: probeResults.filter((m) => m.status === 'working').length,
      failedCount: probeResults.filter((m) => m.status === 'failed' || m.status === 'rate_limited').length,
      models: probeResults,
    });
  }

  // Also include custom OpenAI-compatible keys that don't match standard presets
  if (!options.providerId || options.providerId === 'openai_compatible') {
    for (const [pid, rec] of keyByPreset.entries()) {
      if (pid !== 'openai_compatible') continue;
      const modelId = rec.model || 'gpt-4o-mini';
      let probe: FreeModelProbeResult = {
        id: modelId,
        providerId: 'openai_compatible',
        providerType: 'openai_compatible',
        providerLabel: rec.label,
        displayName: modelId,
        kind: 'chat',
        freeTierNote: rec.baseUrl || 'OpenAI-Compatible',
        status: rec.lastStatus === 'healthy' ? 'working' : 'untested',
        isActiveOnKey: true,
      };
      if (options.probeLive) {
        const res = await probeSingleFreeModel(rec, modelId, 'chat');
        probe = {
          ...probe,
          status: res.status,
          latencyMs: res.latencyMs,
          error: res.error,
        };
      }
      summaries.push({
        providerId: rec.id,
        providerType: 'openai_compatible',
        providerLabel: rec.label,
        baseUrl: rec.baseUrl,
        hasKey: true,
        activeKeyId: rec.id,
        activeKeyLabel: rec.label,
        currentModel: modelId,
        liveListedCount: 1,
        workingCount: probe.status === 'working' ? 1 : 0,
        failedCount: probe.status === 'failed' ? 1 : 0,
        models: [probe],
      });
    }
  }

  const allModels = summaries.flatMap((s) => s.models);
  return {
    probedAt: new Date().toISOString(),
    providers: summaries,
    totals: {
      totalModels: allModels.length,
      working: allModels.filter((m) => m.status === 'working').length,
      failed: allModels.filter((m) => m.status === 'failed' || m.status === 'rate_limited').length,
      configuredProviders: summaries.filter((s) => s.hasKey).length,
    },
  };
}

export async function findBestWorkingModelForRecord(
  record: VaultAiKeyRecord,
): Promise<{
  ok: boolean;
  workingModel?: string;
  latencyMs: number;
  message: string;
}> {
  const started = Date.now();
  if (record.provider === 'gemini') {
    const check = await testAiKeyReachability(record);
    return {
      ok: check.ok,
      workingModel: check.ok ? record.model || 'gemini-4-hydrogen' : undefined,
      latencyMs: check.latencyMs,
      message: check.message,
    };
  }

  const models = getFallbackChatModelsForRecord(record);
  const base =
    record.provider === 'groq'
      ? 'https://api.groq.com/openai/v1'
      : record.baseUrl || '';
  if (!base) {
    return { ok: false, latencyMs: 0, message: 'رابط المزود غير مضبوط.' };
  }

  let lastErr = 'لم ينجح أي نموذج مجاني على هذا المفتاح.';
  for (const modelId of models) {
    const res = await callOpenAiCompatibleChat(
      record.apiKey,
      base,
      modelId,
      [{ role: 'user', content: 'Say OK' }],
      { maxTokens: 4, temperature: 0 },
    );
    if (res.ok) {
      return {
        ok: true,
        workingModel: modelId,
        latencyMs: Date.now() - started,
        message: `تم التحقق وإصلاح المفتاح على النموذج الشغال: ${modelId}`,
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: `المفتاح نفسه مرفوض من المزود (${res.status}) — الصق مفتاحاً جديداً للإصلاح.`,
      };
    }
    lastErr = res.error || `HTTP ${res.status}`;
  }

  return {
    ok: false,
    latencyMs: Date.now() - started,
    message: lastErr,
  };
}



