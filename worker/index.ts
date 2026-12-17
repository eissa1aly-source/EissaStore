import {
  type AiKeyStatus,
  type CustomerReplyTone,
  type MetaChannelsConfig,
  type OpenAiChatContentPart,
  type PublicAiKeyView,
  type PublicDatabaseView,
  type StoreInquiryRecord,
  type StoreOrderRecord,
  type StoreProductRecord,
  type VaultAiKeyRecord,
  type VaultAiProvider,
  type VaultCustomVariableRecord,
  type VaultDatabaseRecord,
  type VaultDbSyncStatus,
  type VaultEnvHints,
  type VaultSecretsPayload,
  type VaultVariableCategory,
  FREE_AI_MODELS_CATALOG,
  applyBulkVaultImport,
  buildAdminVaultRevealPayload,
  buildCustomVarAiCandidates,
  buildEgyptianCustomerReplyInstruction,
  buildEnvAiCandidates,
  buildEnvSupabaseCandidate,
  buildSystemEnvVariablesView,
  buildVaultFullExportBundle,
  callOpenAiCompatibleChat,
  checkSupabaseDatabase,
  createVaultId,
  decryptVaultPayload,
  deleteProductFromSupabase,
  encryptVaultPayload,
  extractCleanJsonFromAiText,
  fetchProductsFromSupabase,
  findBestWorkingModelForRecord,
  formatCleanAiErrorReason,
  getAllDatabasesOrdered,
  getFallbackChatModelsForRecord,
  getMasterKeyMaterial,
  inferVisionModelsForRecord,
  isValidMetaNumericId,
  loadEncryptedVaultFromSupabase,
  mergeDynamicEnvIntoHints,
  pickWritableSupabaseDatabases,
  probeFreeModelsCatalog,
  resolveAllAiCandidatesOrdered,
  resolveEffectiveMetaChannels,
  resolveOrderedAiKeys,
  runChannelConnectionTests,
  sanitizeCustomVarName,
  sanitizeExtraFields,
  saveEncryptedVaultToSupabase,
  syncInquiryWithFailover,
  syncOrderWithFailover,
  syncProductWithFailover,
  testAiKeyReachability,
  toPublicAiKeyView,
  toPublicCustomVariableView,
  toPublicDatabaseView,
  toPublicMetaChannelsView,
  validateCustomAiBaseUrl,
  validateSupabaseUrl,
} from '../lib/vaultRuntime';
import {
  type AnalyzedImageCodeResult,
  type AnalyzedVideoFrameResult,
  type ImageCodeInput,
  type ImageMatchCandidate,
  type VideoCodeFrameInput,
  type VideoImageMatchItem,
  type VideoMatchCandidate,
  buildCodePreMatches,
  buildImageCodesPrompt,
  buildMatchPrompt,
  buildVideoCodesPrompt,
  stripDataUrlPrefix,
} from '../lib/mediaCodeMatching';

interface Env {
  ASSETS: {
    fetch(input: Request | string): Promise<Response>;
  };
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
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  VAULT_MASTER_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  META_VERIFY_TOKEN?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  FACEBOOK_PAGE_ACCESS_TOKEN?: string;
  FACEBOOK_PAGE_ID?: string;
  [key: string]: unknown;
}

interface ChatMessageInput {
  role: 'user' | 'assistant';
  text: string;
}

interface CatalogSummaryItem {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  description: string;
}

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Zephyr', 'Fenrir', 'Charon']);
const ADMIN_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const ADMIN_SESSION_COOKIE = 'eissa_admin_session';
const WORKER_ADMIN_CACHE_KEY = 'https://internal-state.eissa-aly-store.local/admin-session-v1';

let claimedAdminCredential: { format?: 'pbkdf2'; saltHex: string; hashHex: string } | null = null;
let runtimeWorkerSessionSecret: string | null = null;
let vaultSecrets: VaultSecretsPayload = {
  aiKeys: [],
  databases: [],
  replacedEnvIds: [],
  customVariables: [],
};
let envSupabaseStatus: VaultDatabaseRecord | null = null;
let dbSyncStatus: VaultDbSyncStatus = { synced: false };
let vaultHydratedOnce = false;
const ephemeralKeyTelemetry = new Map<
  string,
  { usageCount: number; lastStatus: AiKeyStatus; lastError?: string; lastCheckedAt: number }
>();

function serializeClaimedAdmin(): string | undefined {
  if (!claimedAdminCredential && !runtimeWorkerSessionSecret) return undefined;
  return JSON.stringify({
    ...(claimedAdminCredential
      ? {
          format: 'pbkdf2',
          saltHex: claimedAdminCredential.saltHex,
          hashHex: claimedAdminCredential.hashHex,
        }
      : {}),
    ...(runtimeWorkerSessionSecret ? { sessionSecretHex: runtimeWorkerSessionSecret } : {}),
  });
}

function restoreClaimedAdminFromJson(raw?: string) {
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as {
      format?: 'pbkdf2' | 'scrypt';
      salt?: string;
      saltHex?: string;
      hashHex?: string;
      sessionSecretHex?: string;
    };
    if (
      typeof parsed.sessionSecretHex === 'string' &&
      parsed.sessionSecretHex.trim().length >= 32 &&
      !runtimeWorkerSessionSecret
    ) {
      runtimeWorkerSessionSecret = parsed.sessionSecretHex.trim();
    }
    if (!claimedAdminCredential) {
      const saltHex = (parsed.saltHex || parsed.salt || '').trim();
      const hashHex = (parsed.hashHex || '').trim();
      if (saltHex && hashHex && parsed.format !== 'scrypt' && hashHex.length === 64) {
        claimedAdminCredential = { format: 'pbkdf2', saltHex, hashHex };
      }
    }
  } catch {
    // ignore malformed credential json
  }
}

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches;
    return c && c.default ? c.default : null;
  } catch {
    return null;
  }
}

async function saveAdminStateToEdgeCache(): Promise<void> {
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const body = JSON.stringify({
      claimedAdminJson: serializeClaimedAdmin() || null,
      sessionSecretHex: runtimeWorkerSessionSecret || null,
    });
    await cache.put(
      WORKER_ADMIN_CACHE_KEY,
      new Response(body, {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=86400',
        },
      }),
    );
  } catch {
    // Ignore edge cache failures
  }
}

async function hydrateAdminStateFromEdgeCache(): Promise<void> {
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const hit = await cache.match(WORKER_ADMIN_CACHE_KEY);
    if (!hit) return;
    const data = (await hit.json()) as {
      claimedAdminJson?: string | null;
      sessionSecretHex?: string | null;
    };
    if (data.sessionSecretHex && data.sessionSecretHex.length >= 32 && !runtimeWorkerSessionSecret) {
      runtimeWorkerSessionSecret = data.sessionSecretHex;
    }
    if (data.claimedAdminJson) {
      restoreClaimedAdminFromJson(data.claimedAdminJson);
    }
  } catch {
    // Ignore edge cache read failures
  }
}

function getWorkerSessionMaterial(env: Env): string {
  const explicit = (env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const adminPass = (env.ADMIN_PASSWORD || '').trim();
  if (adminPass) return `admin:${adminPass}`;
  const vaultMaster = (env.VAULT_MASTER_KEY || '').trim();
  if (vaultMaster) return `vault:${vaultMaster}`;
  const supaKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (supaKey) return `supa:${supaKey}`;
  if (runtimeWorkerSessionSecret) return runtimeWorkerSessionSecret;
  return '';
}

function ensureRuntimeWorkerSessionSecret(): string {
  if (runtimeWorkerSessionSecret) return runtimeWorkerSessionSecret;
  runtimeWorkerSessionSecret = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  return runtimeWorkerSessionSecret;
}

async function decryptWithCandidateSecrets(
  encryptedBlob: string,
  env: Env,
): Promise<VaultSecretsPayload | null> {
  const hints = getEnvHints(env);
  const currentMaterial = getWorkerSessionMaterial(env);
  const candidates = Array.from(
    new Set(
      [
        currentMaterial ? getMasterKeyMaterial(hints, currentMaterial) : '',
        getMasterKeyMaterial(hints, 'eissa-aly-worker-session'),
        (hints.VAULT_MASTER_KEY || '').trim(),
        (hints.SESSION_SECRET || '').trim(),
        (hints.ADMIN_PASSWORD || '').trim(),
        (hints.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
        claimedAdminCredential?.hashHex || '',
        runtimeWorkerSessionSecret || '',
        currentMaterial,
      ].filter(Boolean),
    ),
  );
  for (const secret of candidates) {
    try {
      return await decryptVaultPayload(encryptedBlob, secret);
    } catch {
      // try next key material
    }
  }
  return null;
}

async function persistVaultState(env: Env): Promise<VaultDbSyncStatus> {
  const hints = getEnvHints(env);
  const material = getWorkerSessionMaterial(env) || ensureRuntimeWorkerSessionSecret();
  const master = getMasterKeyMaterial(hints, material);
  const encryptedBlob = await encryptVaultPayload(vaultSecrets, master);
  const claimedAdminJson = serializeClaimedAdmin();
  await saveAdminStateToEdgeCache();
  const dbs = getAllTrackedDatabases(env);
  if (dbs.length > 0) {
    dbSyncStatus = await saveEncryptedVaultToSupabase(dbs, encryptedBlob, claimedAdminJson);
  } else {
    dbSyncStatus = { synced: false, lastError: 'لم يتم ربط قاعدة بيانات Supabase بعد.' };
  }
  return dbSyncStatus;
}

async function ensureVaultHydrated(env: Env, force = false): Promise<void> {
  if (isAdminSetupRequired(env) || !runtimeWorkerSessionSecret || force) {
    await hydrateAdminStateFromEdgeCache();
  }
  if (vaultHydratedOnce && !force) return;
  const dbs = getAllTrackedDatabases(env);
  if (dbs.length === 0) return;
  const remote = await loadEncryptedVaultFromSupabase(dbs);
  if (!remote) return;
  if (remote.tableMissing) {
    dbSyncStatus = {
      synced: false,
      tableMissing: true,
      lastError:
        'جدول store_vault_state غير موجود بعد في Supabase — نفّذ كود SQL المحدّث داخل SQL Editor لحفظ الأسرار تلقائياً.',
    };
    return;
  }
  restoreClaimedAdminFromJson(remote.claimedAdminJson);
  if (claimedAdminCredential || (env.ADMIN_PASSWORD || '').trim()) {
    vaultHydratedOnce = true;
  }
  if (remote.encryptedBlob) {
    const dec = await decryptWithCandidateSecrets(remote.encryptedBlob, env);
    if (dec) {
      vaultSecrets = dec;
    }
  }
  await saveAdminStateToEdgeCache();
  dbSyncStatus = {
    synced: true,
    dbLabel: remote.dbLabel,
    tableMissing: false,
    lastSyncedAt: Date.now(),
  };
}

function getEnvHints(env: Env): VaultEnvHints {
  return mergeDynamicEnvIntoHints(
    {
      GEMINI_API_KEY: env.GEMINI_API_KEY,
      GROQ_API_KEY: env.GROQ_API_KEY,
      OPENROUTER_API_KEY: env.OPENROUTER_API_KEY,
      CEREBRAS_API_KEY: env.CEREBRAS_API_KEY,
      SAMBANOVA_API_KEY: env.SAMBANOVA_API_KEY,
      MISTRAL_API_KEY: env.MISTRAL_API_KEY,
      HUGGINGFACE_API_KEY: env.HUGGINGFACE_API_KEY,
      HF_TOKEN: env.HF_TOKEN,
      NVIDIA_API_KEY: env.NVIDIA_API_KEY,
      TOGETHER_API_KEY: env.TOGETHER_API_KEY,
      FIREWORKS_API_KEY: env.FIREWORKS_API_KEY,
      DEEPSEEK_API_KEY: env.DEEPSEEK_API_KEY,
      OPENAI_COMPATIBLE_API_KEY: env.OPENAI_COMPATIBLE_API_KEY,
      OPENAI_COMPATIBLE_BASE_URL: env.OPENAI_COMPATIBLE_BASE_URL,
      OPENAI_BASE_URL: env.OPENAI_BASE_URL,
      OPENAI_API_KEY: env.OPENAI_API_KEY,
      SUPABASE_URL: env.SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
      VAULT_MASTER_KEY: env.VAULT_MASTER_KEY,
      SESSION_SECRET: env.SESSION_SECRET,
      ADMIN_PASSWORD: env.ADMIN_PASSWORD,
      META_VERIFY_TOKEN: env.META_VERIFY_TOKEN,
      WHATSAPP_ACCESS_TOKEN: env.WHATSAPP_ACCESS_TOKEN,
      WHATSAPP_PHONE_NUMBER_ID: env.WHATSAPP_PHONE_NUMBER_ID,
      FACEBOOK_PAGE_ACCESS_TOKEN: env.FACEBOOK_PAGE_ACCESS_TOKEN,
      FACEBOOK_PAGE_ID: env.FACEBOOK_PAGE_ID,
    },
    env as Record<string, unknown>,
  );
}

function getAllTrackedDatabases(env: Env): VaultDatabaseRecord[] {
  const replaced = vaultSecrets.replacedEnvIds || [];
  const rawEnvDb = replaced.includes('env_supabase')
    ? null
    : envSupabaseStatus || buildEnvSupabaseCandidate(getEnvHints(env));
  const all = rawEnvDb ? [rawEnvDb, ...vaultSecrets.databases] : [...vaultSecrets.databases];
  return all.sort((a, b) => a.priority - b.priority);
}

function persistUpdatedDbRecord(updated: VaultDatabaseRecord) {
  if (updated.id === 'env_supabase') {
    envSupabaseStatus = updated;
    return;
  }
  vaultSecrets.databases = vaultSecrets.databases.map((d) =>
    d.id === updated.id ? updated : d,
  );
}

function updateAiKeyTelemetry(
  id: string,
  isVault: boolean,
  status: 'healthy' | 'rate_limited' | 'error',
  errorMsg?: string,
) {
  if (!isVault) {
    const prev = ephemeralKeyTelemetry.get(id);
    ephemeralKeyTelemetry.set(id, {
      usageCount: status === 'healthy' ? (prev?.usageCount || 0) + 1 : prev?.usageCount || 0,
      lastStatus: status,
      lastError: status === 'healthy' ? undefined : errorMsg,
      lastCheckedAt: Date.now(),
    });
    return;
  }
  vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k) =>
    k.id === id
      ? {
          ...k,
          usageCount: status === 'healthy' ? k.usageCount + 1 : k.usageCount,
          lastStatus: status,
          lastError: status === 'healthy' ? undefined : errorMsg,
          lastCheckedAt: Date.now(),
        }
      : k,
  );
}

function createAiKeyRequiredError(message: string): Error & { code: string; status: number } {
  const err = new Error(message) as Error & { code: string; status: number };
  err.code = 'AI_KEY_REQUIRED';
  err.status = 503;
  return err;
}

function isAiKeyRequiredError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: string }).code === 'AI_KEY_REQUIRED');
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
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

function utf8ToBase64(str: string): string {
  return bytesToBase64(new TextEncoder().encode(str));
}

function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  return base64ToBytes(padded);
}

async function sha256Bytes(input: string): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return new Uint8Array(digest);
}

async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const hashA = await sha256Bytes(a);
  const hashB = await sha256Bytes(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const len = Math.floor(hex.length / 2);
  const buf = new ArrayBuffer(len);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function pbkdf2HashHex(password: string, saltHex: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function isAdminSetupRequired(env: Env): boolean {
  const envPass = (env.ADMIN_PASSWORD || '').trim();
  return !envPass && !claimedAdminCredential;
}

async function verifyAdminPassword(candidate: string, env: Env): Promise<boolean> {
  const envPass = (env.ADMIN_PASSWORD || '').trim();
  if (envPass) {
    return timingSafeEqualStr(candidate, envPass);
  }
  if (!claimedAdminCredential) return false;
  const candidateHex = await pbkdf2HashHex(candidate, claimedAdminCredential.saltHex);
  return timingSafeEqualStr(candidateHex, claimedAdminCredential.hashHex);
}

async function getHmacKey(env: Env): Promise<CryptoKey | null> {
  const rawSecret = (env.SESSION_SECRET || '').trim();
  const material = getWorkerSessionMaterial(env);
  if (!rawSecret && !material) return null;
  const keyMaterial = await sha256Bytes(rawSecret || `eissa-aly-store-session:${material}`);
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function issueAdminToken(env: Env): Promise<string> {
  const key = await getHmacKey(env);
  if (!key) {
    throw new Error('لم يتم ضبط كلمة مرور الأدمن بعد.');
  }
  const payloadBytes = new TextEncoder().encode(
    JSON.stringify({ role: 'admin', exp: Date.now() + ADMIN_TOKEN_TTL_MS }),
  );
  const payload = toBase64Url(payloadBytes);
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const sig = toBase64Url(new Uint8Array(sigBuf));
  return `${payload}.${sig}`;
}

function parseWorkerCookieValue(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return '';
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return '';
}

function isHttpsWorkerRequest(request: Request): boolean {
  const fwdProto = (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (fwdProto === 'https') return true;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

function buildWorkerAdminCookieHeader(token: string, request: Request, clear = false): string {
  const https = isHttpsWorkerRequest(request);
  const parts = clear
    ? [
        `${ADMIN_SESSION_COOKIE}=`,
        'HttpOnly',
        'Path=/',
        'Max-Age=0',
        'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
      ]
    : [
        `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}`,
        'HttpOnly',
        'Path=/',
        `Max-Age=${Math.floor(ADMIN_TOKEN_TTL_MS / 1000)}`,
      ];
  if (https) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function isWorkerOriginHeaderValid(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  let expectedHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!expectedHost) {
    try {
      expectedHost = new URL(request.url).host.toLowerCase();
    } catch {
      return true;
    }
  }
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

async function verifyAdminToken(token: string, env: Env): Promise<boolean> {
  if (!token) return false;
  const hasEnvSecret = Boolean(
    (env.SESSION_SECRET || '').trim() ||
      (env.ADMIN_PASSWORD || '').trim() ||
      (env.VAULT_MASTER_KEY || '').trim() ||
      (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  );
  if (isAdminSetupRequired(env) && !hasEnvSecret && !runtimeWorkerSessionSecret) {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const key = await getHmacKey(env);
  if (!key) return false;
  try {
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sig),
      new TextEncoder().encode(payload),
    );
    if (!valid) return false;
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

async function extractAdminAuthFromWorkerRequest(
  request: Request,
  env: Env,
): Promise<{ token: string; bearerValid: boolean; cookieValid: boolean }> {
  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = parseWorkerCookieValue(request.headers.get('cookie'), ADMIN_SESSION_COOKIE);
  const bearerValid = Boolean(bearerToken && (await verifyAdminToken(bearerToken, env)));
  const cookieValid = Boolean(cookieToken && (await verifyAdminToken(cookieToken, env)));
  return {
    token: bearerValid ? bearerToken : cookieValid ? cookieToken : '',
    bearerValid,
    cookieValid,
  };
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  let authState = await extractAdminAuthFromWorkerRequest(request, env);
  if (!authState.bearerValid && !authState.cookieValid) {
    if (isAdminSetupRequired(env) || !runtimeWorkerSessionSecret) {
      await ensureVaultHydrated(env, true).catch(() => {});
      authState = await extractAdminAuthFromWorkerRequest(request, env);
    }
  }
  if (!authState.bearerValid && !authState.cookieValid) {
    return json({ error: 'يرجى تسجيل دخول الأدمن أولاً.' }, 401, { 'Cache-Control': 'no-store' });
  }
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    if (!isWorkerOriginHeaderValid(request)) {
      return json({ error: 'طلب غير مصرح به (تحقق المصدر غير مطابق).' }, 403, {
        'Cache-Control': 'no-store',
      });
    }
    if (!authState.bearerValid && authState.cookieValid) {
      const xrw = (request.headers.get('x-requested-with') || '').trim().toLowerCase();
      if (xrw !== 'xmlhttprequest') {
        return json({ error: 'مطلوب ترويسة التحقق الأمنية للطلب.' }, 403, {
          'Cache-Control': 'no-store',
        });
      }
    }
  }
  return null;
}

function getDimensions(aspectRatio: string): { width: number; height: number } {
  switch (aspectRatio) {
    case '16:9':
      return { width: 1280, height: 720 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '4:3':
      return { width: 1024, height: 768 };
    case '1:1':
    default:
      return { width: 1024, height: 1024 };
  }
}

function sanitizeSvg(raw: string): string {
  const cleaned = raw
    .replace(/```svg\s*/gi, '')
    .replace(/```xml\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const startIdx = cleaned.indexOf('<svg');
  const endIdx = cleaned.lastIndexOf('</svg>');
  if (startIdx === -1 || endIdx === -1) {
    throw new Error('لم يتمكن النموذج من إنتاج رسم SVG صالح.');
  }

  let svg = cleaned.slice(startIdx, endIdx + '</svg>'.length);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  return svg;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: { data?: string; mimeType?: string };
      }>;
    };
  }>;
  error?: { message?: string };
}

async function callGemini(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
): Promise<GeminiResponse> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as GeminiResponse;
  if (!res.ok) {
    const err = new Error(data.error?.message || 'تعذر الاتصال بخدمة Gemini.');
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return data;
}

async function runGeminiWithFailover(
  env: Env,
  model: string,
  body: Record<string, unknown>,
): Promise<GeminiResponse> {
  const candidates = resolveOrderedAiKeys(
    'gemini',
    vaultSecrets.aiKeys,
    getEnvHints(env),
    vaultSecrets.replacedEnvIds || [],
    vaultSecrets.customVariables || [],
  );
  if (candidates.length === 0) {
    throw createAiKeyRequiredError(
      'لم يتم العثور على مفتاح AI صالح. أضف أي مفتاح AI مجاني (مثل Groq أو OpenRouter) أو افحص المفاتيح المتاحة.',
    );
  }
  let lastError: unknown;
  for (const { record, isVault } of candidates) {
    try {
      const result = await callGemini(record.apiKey, model, body);
      updateAiKeyTelemetry(record.id, isVault, 'healthy');
      return result;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status = (err as { status?: number })?.status;
      const isQuota = status === 429 || /429|quota|rate.?limit|resource.?exhausted/i.test(msg);
      updateAiKeyTelemetry(record.id, isVault, isQuota ? 'rate_limited' : 'error', msg);
    }
  }
  throw createAiKeyRequiredError(
    lastError instanceof Error ? lastError.message : 'تعذر الاتصال بمفاتيح Gemini المتاحة.',
  );
}

async function runChatAutoFailover(params: {
  env: Env;
  preferredProvider: VaultAiProvider | 'auto';
  model?: string;
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
  systemInstruction: string;
}): Promise<{ reply: string; providerUsed: string; modelUsed: string }> {
  const candidates = resolveAllAiCandidatesOrdered(
    params.preferredProvider,
    vaultSecrets,
    getEnvHints(params.env),
    ephemeralKeyTelemetry,
  );
  if (candidates.length === 0) {
    throw createAiKeyRequiredError(
      'لم يتم العثور على أي مفتاح AI متاح في المتغيرات أو الخزنة. أضف أي مفتاح AI مجاني الآن وسيعمل المتجر فوراً.',
    );
  }

  let lastErr = 'تعذر الاتصال بمفاتيح الذكاء الاصطناعي المتاحة.';
  const failureSummaries: string[] = [];

  for (const { record, isVault } of candidates) {
    if (record.provider === 'gemini') {
      try {
        const data = await callGemini(record.apiKey, 'gemini-4-hydrogen', {
          contents: params.messages.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.text }],
          })),
          systemInstruction: { parts: [{ text: params.systemInstruction }] },
        });
        const reply = extractGeminiText(data);
        if (reply) {
          updateAiKeyTelemetry(record.id, isVault, 'healthy');
          return { reply, providerUsed: record.label, modelUsed: 'gemini-4-hydrogen' };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const status = (err as { status?: number })?.status;
        const isQuota = status === 429 || /429|quota|rate.?limit|resource.?exhausted/i.test(msg);
        lastErr = formatCleanAiErrorReason(msg, status);
        updateAiKeyTelemetry(record.id, isVault, isQuota ? 'rate_limited' : 'error', lastErr);
        failureSummaries.push(`${record.label}: ${lastErr}`);
      }
      continue;
    }

    const modelsToTry = getFallbackChatModelsForRecord(record, params.model).slice(0, 6);
    const base = record.provider === 'groq' ? 'groq' : record.baseUrl || '';
    if (!base) continue;

    let keyErr = '';
    let keyStatus: number | undefined;
    let keyAuthFailed = false;
    let keyRateLimited = false;

    for (const targetModel of modelsToTry) {
      const out = await callOpenAiCompatibleChat(
        record.apiKey,
        base,
        targetModel,
        [
          { role: 'system', content: params.systemInstruction },
          ...params.messages.map((m) => ({ role: m.role, content: m.text })),
        ],
      );

      if (out.ok && out.reply) {
        updateAiKeyTelemetry(record.id, isVault, 'healthy');
        return { reply: out.reply, providerUsed: record.label, modelUsed: targetModel };
      }

      keyStatus = out.status;
      keyErr = out.error || lastErr;
      lastErr = formatCleanAiErrorReason(keyErr, out.status);
      if (out.status === 401 || out.status === 403) {
        keyAuthFailed = true;
        break;
      }
      if (out.status === 429) {
        keyRateLimited = true;
      }
    }

    const cleanReason = formatCleanAiErrorReason(keyErr || lastErr, keyStatus);
    updateAiKeyTelemetry(
      record.id,
      isVault,
      keyRateLimited && !keyAuthFailed ? 'rate_limited' : 'error',
      cleanReason,
    );
    failureSummaries.push(`${record.label}: ${cleanReason}`);
  }

  const detailText = failureSummaries.length > 0 ? failureSummaries.join(' | ') : lastErr;
  throw createAiKeyRequiredError(
    `لم ينجح أي من المفاتيح المفحوصة (${candidates.length}): ${detailText}`,
  );
}

interface VisionImageAttachment {
  mimeType: string;
  base64: string;
  caption?: string;
}

async function runVisionJsonAutoFailover<T = Record<string, unknown>>(params: {
  env: Env;
  images: VisionImageAttachment[];
  prompt: string;
  systemInstruction?: string;
  geminiSchema?: Record<string, unknown>;
  maxTokens?: number;
}): Promise<{ parsed: T; providerUsed: string; modelUsed: string }> {
  const candidates = resolveAllAiCandidatesOrdered(
    'auto',
    vaultSecrets,
    getEnvHints(params.env),
    ephemeralKeyTelemetry,
  );
  if (candidates.length === 0) {
    throw createAiKeyRequiredError(
      'لم يتم العثور على مفتاح AI لتحليل الصور أو الملفات. أضف أي مفتاح AI مجاني (مثل Groq أو OpenRouter أو Mistral أو SambaNova) وسيستكمل التحليل تلقائياً.',
    );
  }

  let lastErr = 'لم تنجح أي من المفاتيح الحالية في معالجة الطلب.';
  const failureSummaries: string[] = [];
  let triedVisionCapable = false;

  for (const { record, isVault } of candidates) {
    if (record.provider === 'gemini') {
      triedVisionCapable = true;
      try {
        const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
        for (const img of params.images) {
          if (img.caption) parts.push({ text: img.caption });
          parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: img.base64 } });
        }
        parts.push({ text: params.prompt });

        const body: Record<string, unknown> = {
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            ...(params.geminiSchema ? { responseSchema: params.geminiSchema } : {}),
          },
        };
        if (params.systemInstruction) {
          body.systemInstruction = { parts: [{ text: params.systemInstruction }] };
        }
        const data = await callGemini(record.apiKey, 'gemini-4-hydrogen', body);
        const parsed = JSON.parse(extractCleanJsonFromAiText(extractGeminiText(data) || '{}')) as T;
        updateAiKeyTelemetry(record.id, isVault, 'healthy');
        return { parsed, providerUsed: record.label, modelUsed: 'gemini-4-hydrogen' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const status = (err as { status?: number })?.status;
        const isQuota = status === 429 || /429|quota|rate.?limit|resource.?exhausted/i.test(msg);
        lastErr = formatCleanAiErrorReason(msg, status);
        updateAiKeyTelemetry(record.id, isVault, isQuota ? 'rate_limited' : 'error', lastErr);
        failureSummaries.push(`${record.label}: ${lastErr}`);
      }
      continue;
    }

    const base = record.provider === 'groq' ? 'groq' : record.baseUrl || '';
    if (!base) continue;

    const modelsToTry =
      params.images.length > 0
        ? inferVisionModelsForRecord(record)
        : [record.model || (record.provider === 'groq' ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini')];

    if (modelsToTry.length === 0) continue;
    triedVisionCapable = true;

    const contentParts: OpenAiChatContentPart[] = [];
    for (const img of params.images) {
      if (img.caption) {
        contentParts.push({ type: 'text', text: img.caption });
      }
      contentParts.push({
        type: 'image_url',
        image_url: { url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}` },
      });
    }
    contentParts.push({ type: 'text', text: params.prompt });

    const sysText =
      (params.systemInstruction ? `${params.systemInstruction}\n` : '') +
      'أعد الرد بصيغة كائن JSON صالح فقط بدون أي علامات markdown أو شروحات خارجية.';

    let providerErr = '';
    let providerStatus: number | undefined;

    for (const modelName of modelsToTry.slice(0, 2)) {
      const out = await callOpenAiCompatibleChat(
        record.apiKey,
        base,
        modelName,
        [
          { role: 'system', content: sysText },
          { role: 'user', content: params.images.length > 0 ? contentParts : params.prompt },
        ],
        { temperature: 0.2, maxTokens: params.maxTokens || 2500, jsonMode: true },
      );

      if (out.ok && out.reply) {
        try {
          const parsed = JSON.parse(extractCleanJsonFromAiText(out.reply)) as T;
          updateAiKeyTelemetry(record.id, isVault, 'healthy');
          return { parsed, providerUsed: record.label, modelUsed: modelName };
        } catch {
          providerErr = 'أرجع المزود رداً غير مطابق لصيغة JSON.';
        }
      } else {
        providerStatus = out.status;
        providerErr = out.error || lastErr;
        if (out.status === 401 || out.status === 403 || out.status === 429) {
          break;
        }
      }
    }

    if (providerErr) {
      const cleanReason = formatCleanAiErrorReason(providerErr, providerStatus);
      lastErr = cleanReason;
      updateAiKeyTelemetry(
        record.id,
        isVault,
        providerStatus === 429 ? 'rate_limited' : 'error',
        cleanReason,
      );
      failureSummaries.push(`${record.label}: ${cleanReason}`);
    }
  }

  const summary = failureSummaries.length > 0 ? failureSummaries.join(' | ') : lastErr;
  throw createAiKeyRequiredError(
    !triedVisionCapable && params.images.length > 0
      ? 'المفاتيح الحالية لا تدعم تحليل الصور. أضف مفتاحاً مجانياً يدعم الرؤية مثل Groq أو OpenRouter (:free) أو SambaNova أو Mistral.'
      : `تعذر إكمال التحليل عبر المفاتيح المتاحة (${candidates.length}): ${summary}`,
  );
}

function extractGeminiText(data: GeminiResponse): string {
  const parts = data.candidates?.[0]?.content?.parts || [];
  return parts
    .map((p) => p.text || '')
    .join('')
    .trim();
}

async function refinePromptToEnglish(
  env: Env,
  prompt: string,
  style: string,
): Promise<string> {
  try {
    const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Convert this image generation request into a single concise, vivid English visual prompt suitable for an image generator. Include the requested style (${style}). Output ONLY the English prompt with no quotes or explanation.\n\nRequest: ${prompt}`,
            },
          ],
        },
      ],
      generationConfig: {
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
      },
    });
    const text = extractGeminiText(data);
    if (text && text.length > 3) return text;
  } catch {
    // Fallback
  }
  return `${prompt}, ${style} style, detailed composition`;
}

async function generateSvgWithGemini(
  env: Env,
  prompt: string,
  aspectRatio: string,
  style: string,
): Promise<{ svgMarkup: string; imageDataUrl: string }> {
  const { width, height } = getDimensions(aspectRatio);
  const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Create a rich, expressive, museum-quality vector illustration in pure SVG for: "${prompt}".
Style direction: ${style}.
Requirements:
- Exact root tag: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
- Use <defs> with multi-stop linearGradient and radialGradient backgrounds, layered foreground/midground/background silhouettes, subtle atmospheric lighting, and crisp geometric/organic paths.
- Include rich visual detail (at least 18-30 meaningful SVG elements). Do not include any <script> tags or external URLs.
- Return ONLY the raw SVG markup starting with <svg and ending with </svg>.`,
          },
        ],
      },
    ],
    generationConfig: {
      thinkingConfig: { thinkingLevel: 'LOW' },
    },
  });

  const svgMarkup = sanitizeSvg(extractGeminiText(data));
  return {
    svgMarkup,
    imageDataUrl: `data:image/svg+xml;base64,${utf8ToBase64(svgMarkup)}`,
  };
}

function buildVaultPublicState(env: Env) {
  const hints = getEnvHints(env);
  const replaced = vaultSecrets.replacedEnvIds || [];
  const applyEphemeral = (rec: VaultAiKeyRecord): VaultAiKeyRecord => {
    const tel = ephemeralKeyTelemetry.get(rec.id);
    return tel ? { ...rec, ...tel } : rec;
  };

  const seenRawKeys = new Set<string>();
  const vaultAi: PublicAiKeyView[] = [];
  for (const k of vaultSecrets.aiKeys.slice().sort((a, b) => a.priority - b.priority)) {
    seenRawKeys.add(k.apiKey.trim());
    vaultAi.push(toPublicAiKeyView(k, 'vault'));
  }

  const customVarAi: PublicAiKeyView[] = [];
  for (const k of buildCustomVarAiCandidates(vaultSecrets.customVariables || [])) {
    if (seenRawKeys.has(k.apiKey.trim())) continue;
    seenRawKeys.add(k.apiKey.trim());
    customVarAi.push(toPublicAiKeyView(applyEphemeral(k), 'vault'));
  }

  const envAi: PublicAiKeyView[] = [];
  for (const k of buildEnvAiCandidates(hints).filter((x) => !replaced.includes(x.id))) {
    if (seenRawKeys.has(k.apiKey.trim())) continue;
    seenRawKeys.add(k.apiKey.trim());
    envAi.push(toPublicAiKeyView(applyEphemeral(k), 'env'));
  }

  const trackedDbs = getAllTrackedDatabases(env);
  const databases: PublicDatabaseView[] = trackedDbs.map((db) =>
    toPublicDatabaseView(db, db.id === 'env_supabase' ? 'env' : 'vault'),
  );
  const activeTarget = pickWritableSupabaseDatabases(trackedDbs)[0] || null;

  return {
    aiKeys: [...vaultAi, ...customVarAi, ...envAi] as PublicAiKeyView[],
    databases,
    activeWriteTargetId: activeTarget?.id || null,
    orderedDatabaseIds: trackedDbs.map((d) => d.id),
    metaChannels: toPublicMetaChannelsView(vaultSecrets.metaChannels, hints),
    customVariables: (vaultSecrets.customVariables || []).map(toPublicCustomVariableView),
    systemVariables: buildSystemEnvVariablesView(vaultSecrets, hints),
    dbSyncStatus,
  };
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  try {
    await ensureVaultHydrated(env, false);
  } catch {
    // non-fatal hydration error
  }
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const hints = getEnvHints(env);

  if (pathname === '/api/providers' && method === 'GET') {
    const replaced = vaultSecrets.replacedEnvIds || [];
    const customVars = vaultSecrets.customVariables || [];
    const hasGemini =
      resolveOrderedAiKeys('gemini', vaultSecrets.aiKeys, hints, replaced, customVars).length > 0;
    const hasGroq =
      resolveOrderedAiKeys('groq', vaultSecrets.aiKeys, hints, replaced, customVars).length > 0;
    const hasCustomAi =
      resolveOrderedAiKeys('openai_compatible', vaultSecrets.aiKeys, hints, replaced, customVars)
        .length > 0;
    const allAi = resolveAllAiCandidatesOrdered('auto', vaultSecrets, hints, ephemeralKeyTelemetry);
    const hasSupabase = getAllTrackedDatabases(env).length > 0;

    const metaEff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, hints);

    return json({
      geminiConfigured: hasGemini,
      groqConfigured: hasGroq,
      openaiCompatibleConfigured: hasCustomAi,
      anyAiConfigured: allAi.length > 0,
      availableKeyCount: allAi.length,
      workingProviders: Array.from(
        new Set(allAi.filter((c) => c.record.lastStatus !== 'error').map((c) => c.record.label)),
      ).slice(0, 8),
      supabaseConfigured: hasSupabase,
      whatsappWebhookConfigured: Boolean(
        metaEff.whatsappAccessToken && metaEff.whatsappPhoneNumberId,
      ),
      facebookWebhookConfigured: Boolean(metaEff.facebookPageAccessToken),
      models: {
        gemini: {
          chat: 'gemini-4-hydrogen',
          transcribe: 'gemini-3.5-transcribe',
          tts: 'gemini-3.8-flash-lite-tts',
        },
        groq: {
          chat: FREE_AI_MODELS_CATALOG.filter((m) => m.providerId === 'groq' && m.kind !== 'audio').map(
            (m) => m.id,
          ),
          transcribe: 'whisper-large-v3-turbo',
        },
      },
    });
  }

  if (pathname === '/api/free-models' && method === 'GET') {
    const report = await probeFreeModelsCatalog(vaultSecrets, hints, {
      probeLive: false,
      ephemeralTelemetry: ephemeralKeyTelemetry,
    });
    return json(report);
  }

  if (pathname === '/api/admin/status' && method === 'GET') {
    if (isAdminSetupRequired(env)) {
      await ensureVaultHydrated(env, true).catch(() => {});
    }
    const authState = await extractAdminAuthFromWorkerRequest(request, env);
    const authenticated = authState.bearerValid || authState.cookieValid;
    const envPass = (env.ADMIN_PASSWORD || '').trim();
    return json(
      {
        setupRequired: isAdminSetupRequired(env),
        envConfigured: Boolean(envPass),
        authenticated,
        ...(authenticated ? { token: authState.token } : {}),
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (pathname === '/api/admin/claim' && method === 'POST') {
    if (!isWorkerOriginHeaderValid(request)) {
      return json({ error: 'طلب غير مصرح به (تحقق المصدر غير مطابق).' }, 403, {
        'Cache-Control': 'no-store',
      });
    }
    if (isAdminSetupRequired(env)) {
      await ensureVaultHydrated(env, true).catch(() => {});
    }
    if (!isAdminSetupRequired(env)) {
      return json(
        { error: 'تم تعيين كلمة مرور الأدمن مسبقاً. يرجى تسجيل الدخول.' },
        409,
        { 'Cache-Control': 'no-store' },
      );
    }
    const body = (await request.json().catch(() => ({}))) as { password?: string };
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.trim().length < 6 || password.length > 128) {
      return json(
        { error: 'يجب أن تكون كلمة مرور الأدمن 6 أحرف على الأقل.' },
        400,
        { 'Cache-Control': 'no-store' },
      );
    }
    ensureRuntimeWorkerSessionSecret();
    const saltBytes = crypto.getRandomValues(new Uint8Array(16));
    const saltHex = bytesToHex(saltBytes);
    const hashHex = await pbkdf2HashHex(password, saltHex);
    claimedAdminCredential = { format: 'pbkdf2', saltHex, hashHex };
    await persistVaultState(env).catch(() => {});
    const token = await issueAdminToken(env);
    return json({ token, authenticated: true }, 200, {
      'Cache-Control': 'no-store',
      'Set-Cookie': buildWorkerAdminCookieHeader(token, request, false),
    });
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!isWorkerOriginHeaderValid(request)) {
      return json({ error: 'طلب غير مصرح به (تحقق المصدر غير مطابق).' }, 403, {
        'Cache-Control': 'no-store',
      });
    }
    if (isAdminSetupRequired(env)) {
      await ensureVaultHydrated(env, true).catch(() => {});
    }
    if (isAdminSetupRequired(env)) {
      return json(
        {
          error: 'يرجى تعيين كلمة مرور الأدمن أولاً.',
          setupRequired: true,
        },
        400,
        { 'Cache-Control': 'no-store' },
      );
    }
    const body = (await request.json().catch(() => ({}))) as { password?: string };
    if (typeof body.password !== 'string' || !body.password) {
      return json({ error: 'يرجى إدخال كلمة مرور الأدمن.' }, 400, { 'Cache-Control': 'no-store' });
    }
    const ok = await verifyAdminPassword(body.password, env);
    if (!ok) {
      return json({ error: 'كلمة مرور الأدمن غير صحيحة.' }, 401, { 'Cache-Control': 'no-store' });
    }
    if (!getWorkerSessionMaterial(env)) {
      ensureRuntimeWorkerSessionSecret();
      await persistVaultState(env).catch(() => {});
    }
    const token = await issueAdminToken(env);
    return json({ token, authenticated: true }, 200, {
      'Cache-Control': 'no-store',
      'Set-Cookie': buildWorkerAdminCookieHeader(token, request, false),
    });
  }

  if (pathname === '/api/admin/logout' && method === 'POST') {
    if (!isWorkerOriginHeaderValid(request)) {
      return json({ error: 'طلب غير مصرح به.' }, 403, { 'Cache-Control': 'no-store' });
    }
    const cookieToken = parseWorkerCookieValue(request.headers.get('cookie'), ADMIN_SESSION_COOKIE);
    const authHeader = request.headers.get('authorization') || '';
    const hasBearer = authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length > 0;
    if (cookieToken && !hasBearer) {
      const xrw = (request.headers.get('x-requested-with') || '').trim().toLowerCase();
      if (xrw !== 'xmlhttprequest') {
        return json({ error: 'مطلوب ترويسة التحقق الأمنية للطلب.' }, 403, {
          'Cache-Control': 'no-store',
        });
      }
    }
    return json({ ok: true }, 200, {
      'Cache-Control': 'no-store',
      'Set-Cookie': buildWorkerAdminCookieHeader('', request, true),
    });
  }

  // ===== Admin Encrypted Vault & Multi-AI / Multi-Supabase Routes =====
  if (pathname === '/api/admin/vault' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    return json(buildVaultPublicState(env), 200, { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/api/admin/vault/reveal' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    await ensureVaultHydrated(env, false);
    return json(
      buildAdminVaultRevealPayload(
        vaultSecrets,
        hints,
        getAllTrackedDatabases(env),
        dbSyncStatus,
      ),
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (pathname === '/api/admin/vault/sync-db' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const status = await persistVaultState(env);
    return json(
      {
        ...buildVaultPublicState(env),
        dbSyncStatus: status,
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (pathname === '/api/admin/vault/export-encrypted' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const master = getMasterKeyMaterial(
        hints,
        getWorkerSessionMaterial(env) || ensureRuntimeWorkerSessionSecret(),
      );
      const encryptedBlob = await encryptVaultPayload(vaultSecrets, master);
      return json({ encryptedBlob });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تشفير بيانات الخزنة.' },
        500,
      );
    }
  }

  if (pathname === '/api/admin/vault/import-encrypted' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { encryptedBlob } = (await request.json().catch(() => ({}))) as {
        encryptedBlob?: string;
      };
      if (!encryptedBlob || typeof encryptedBlob !== 'string') {
        return json({ error: 'الخزنة المشفرة غير صالحة.' }, 400);
      }
      const decrypted = await decryptWithCandidateSecrets(encryptedBlob, env);
      if (!decrypted) {
        return json(
          {
            error:
              'تعذر فك تشفير الخزنة المحفوظة. تأكد من ثبات VAULT_MASTER_KEY أو أضف المفاتيح من جديد.',
          },
          400,
        );
      }
      vaultSecrets = decrypted;
      await persistVaultState(env).catch(() => {});
      return json(buildVaultPublicState(env));
    } catch {
      return json(
        {
          error:
            'تعذر فك تشفير الخزنة المحفوظة. تأكد من ثبات VAULT_MASTER_KEY أو أضف المفاتيح من جديد.',
        },
        400,
      );
    }
  }

  if (pathname === '/api/admin/vault/export-env' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const bundle = buildVaultFullExportBundle(vaultSecrets, hints);
      return new Response(
        JSON.stringify({
          exportedAt: bundle.exportedAt,
          stats: bundle.stats,
          envText: bundle.envText,
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        },
      );
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تجهيز ملف المتغيرات.' },
        500,
      );
    }
  }

  if (pathname === '/api/admin/vault/export-bundle' && (method === 'GET' || method === 'POST')) {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const bundle = buildVaultFullExportBundle(vaultSecrets, hints);
      const master = getMasterKeyMaterial(
        hints,
        getWorkerSessionMaterial(env) || ensureRuntimeWorkerSessionSecret(),
      );
      const encryptedBlob = await encryptVaultPayload(vaultSecrets, master);
      return new Response(JSON.stringify({ ...bundle, encryptedBlob }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تجهيز ملف التوكينات الكامل.' },
        500,
        { 'Cache-Control': 'no-store' },
      );
    }
  }

  if (pathname === '/api/admin/vault/bulk-import' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { entries, jsonBundle } = (await request.json().catch(() => ({}))) as {
        entries?: Array<{ key: string; value: string; label?: string; category?: VaultVariableCategory; notes?: string }>;
        jsonBundle?: Partial<VaultSecretsPayload> | null;
      };
      const result = applyBulkVaultImport(vaultSecrets, { entries, jsonBundle });
      if (result.importedCount === 0) {
        return json({ error: 'لم يتم العثور على مفاتيح أو متغيرات صالحة للاستيراد.' }, 400);
      }
      vaultSecrets = result.nextVault;
      await persistVaultState(env).catch(() => {});
      return json({
        ...buildVaultPublicState(env),
        importedCount: result.importedCount,
        summary: result.summary,
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر استيراد التوكينات والمتغيرات.' },
        400,
      );
    }
  }

  if (pathname === '/api/admin/vault/ai-keys' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { label, provider, apiKey, baseUrl, model, priority = 10, extraFields } =
        (await request.json().catch(() => ({}))) as {
          label?: string;
          provider?: VaultAiProvider;
          apiKey?: string;
          baseUrl?: string;
          model?: string;
          priority?: number;
          extraFields?: unknown;
        };

      if (!provider || !['gemini', 'groq', 'openai_compatible'].includes(provider)) {
        return json({ error: 'يرجى اختيار نوع مزود AI صحيح.' }, 400);
      }
      const cleanKey = (apiKey || '').trim();
      if (cleanKey.length < 8 || cleanKey.length > 512) {
        return json({ error: 'صيغة مفتاح API غير صالحة.' }, 400);
      }

      let cleanBaseUrl: string | undefined;
      if (provider === 'openai_compatible') {
        if (!baseUrl || !baseUrl.trim()) {
          return json(
            { error: 'يرجى إدخال رابط HTTPS الأساسي للمزود المتوافق مع OpenAI.' },
            400,
          );
        }
        cleanBaseUrl = validateCustomAiBaseUrl(baseUrl);
      }

      const record: VaultAiKeyRecord = {
        id: createVaultId('aikey'),
        label: (label || '').trim().slice(0, 80) || `${provider.toUpperCase()} Key`,
        provider,
        apiKey: cleanKey,
        baseUrl: cleanBaseUrl,
        model: (model || '').trim().slice(0, 100) || undefined,
        priority: Math.max(1, Math.min(999, Math.floor(Number(priority) || 10))),
        enabled: true,
        usageCount: 0,
        lastStatus: 'untested',
        extraFields: sanitizeExtraFields(extraFields),
      };

      const check = await testAiKeyReachability(record);
      record.lastStatus = check.status;
      record.lastError = check.ok ? undefined : check.message;
      record.lastCheckedAt = Date.now();

      vaultSecrets.aiKeys = [...vaultSecrets.aiKeys, record];
      await persistVaultState(env).catch(() => {});
      return json({
        ...buildVaultPublicState(env),
        addedId: record.id,
        testResult: {
          ok: check.ok,
          status: check.status,
          latencyMs: check.latencyMs,
          error: check.ok ? undefined : check.message,
        },
      });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'تعذر إضافة المفتاح.' }, 400);
    }
  }

  if (pathname === '/api/admin/vault/free-models' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const report = await probeFreeModelsCatalog(vaultSecrets, hints, { probeLive: false });
    return json(report, 200, { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/api/admin/vault/free-models/probe' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const { providerId } = (await request.json().catch(() => ({}))) as { providerId?: string };
    const report = await probeFreeModelsCatalog(vaultSecrets, hints, {
      providerId: typeof providerId === 'string' && providerId.trim() ? providerId.trim() : undefined,
      probeLive: true,
    });

    for (const pSummary of report.providers) {
      if (!pSummary.hasKey || !pSummary.activeKeyId) continue;
      const isVault = vaultSecrets.aiKeys.some((k) => k.id === pSummary.activeKeyId);
      const anyWorking = pSummary.models.some((m) => m.status === 'working');
      const currentProbe = pSummary.models.find((m) => m.isActiveOnKey);
      if (anyWorking) {
        updateAiKeyTelemetry(pSummary.activeKeyId, isVault, 'healthy');
      } else if (
        currentProbe &&
        currentProbe.status !== 'untested' &&
        currentProbe.status !== 'no_key'
      ) {
        updateAiKeyTelemetry(
          pSummary.activeKeyId,
          isVault,
          currentProbe.status === 'rate_limited' ? 'rate_limited' : 'error',
          currentProbe.error,
        );
      }
    }

    return json(
      {
        ...report,
        vaultState: buildVaultPublicState(env),
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (pathname === '/api/admin/vault/system-override' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { key, value, model, baseUrl } = (await request.json().catch(() => ({}))) as {
        key?: string;
        value?: string;
        model?: string;
        baseUrl?: string;
      };
      const upperKey = sanitizeCustomVarName(key || '').toUpperCase();
      const cleanValue = typeof value === 'string' ? value.trim() : '';
      if (!upperKey) {
        return json({ error: 'اسم المتغير غير صالح.' }, 400, { 'Cache-Control': 'no-store' });
      }
      if (!cleanValue || cleanValue.length < 2) {
        return json({ error: 'يرجى إدخال القيمة الجديدة للمتغير أو التوكين.' }, 400, {
          'Cache-Control': 'no-store',
        });
      }
      if (upperKey === 'ADMIN_PASSWORD' || upperKey === 'VAULT_MASTER_KEY' || upperKey === 'SESSION_SECRET') {
        return json(
          { error: 'أسرار الجلسة والتشفير الأساسية تُدار من إعدادات الخادم ولا تُستبدل عبر الخزنة.' },
          400,
          { 'Cache-Control': 'no-store' },
        );
      }

      const entries: Array<{ key: string; value: string; label?: string }> = [
        { key: upperKey, value: cleanValue },
      ];
      if (upperKey === 'OPENAI_COMPATIBLE_API_KEY' && baseUrl && baseUrl.trim()) {
        entries.push({ key: 'OPENAI_COMPATIBLE_BASE_URL', value: baseUrl.trim() });
      }

      const aiEnvToVaultId = `env_${upperKey.toLowerCase()}`;
      const existingEnvAi = buildEnvAiCandidates(hints).find((k) => k.id === aiEnvToVaultId);
      if (existingEnvAi) {
        const cleanBase =
          existingEnvAi.provider === 'openai_compatible'
            ? validateCustomAiBaseUrl(baseUrl || existingEnvAi.baseUrl || '')
            : undefined;
        const rec: VaultAiKeyRecord = {
          ...existingEnvAi,
          id: createVaultId('aikey'),
          label: existingEnvAi.label.replace(' (Secrets)', '').replace(' (Variables)', ''),
          apiKey: cleanValue,
          baseUrl: cleanBase,
          model: (model || existingEnvAi.model || '').trim() || existingEnvAi.model,
          priority: 1,
          enabled: true,
        };
        const check = await testAiKeyReachability(rec);
        rec.lastStatus = check.status;
        rec.lastCheckedAt = Date.now();
        rec.lastError = check.ok ? undefined : check.message;
        if (check.suggestedModel && !model) rec.model = check.suggestedModel;

        vaultSecrets.aiKeys = [
          rec,
          ...vaultSecrets.aiKeys.filter((k) => k.apiKey.trim() !== cleanValue),
        ];
        const replaced = new Set(vaultSecrets.replacedEnvIds || []);
        replaced.add(aiEnvToVaultId);
        vaultSecrets.replacedEnvIds = Array.from(replaced);
        await persistVaultState(env).catch(() => {});
        return json(
          {
            ...buildVaultPublicState(env),
            repairedKey: upperKey,
            testResult: check,
          },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }

      const applied = applyBulkVaultImport(vaultSecrets, { entries });
      vaultSecrets = applied.nextVault;
      await persistVaultState(env).catch(() => {});
      return json(
        {
          ...buildVaultPublicState(env),
          repairedKey: upperKey,
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تعديل المتغير في الخزنة.' },
        400,
        { 'Cache-Control': 'no-store' },
      );
    }
  }

  if (pathname === '/api/admin/vault/ai-keys/auto-repair-all' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const candidates = resolveAllAiCandidatesOrdered('auto', vaultSecrets, hints);
    const repaired: Array<{ id: string; label: string; ok: boolean; model?: string; message: string }> =
      [];

    for (const { record, isVault } of candidates) {
      const resRepair = await findBestWorkingModelForRecord(record);
      if (resRepair.ok && resRepair.workingModel) {
        if (isVault) {
          vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k) =>
            k.id === record.id
              ? {
                  ...k,
                  model: resRepair.workingModel,
                  lastStatus: 'healthy',
                  lastError: undefined,
                  lastCheckedAt: Date.now(),
                }
              : k,
          );
        } else {
          const promoted: VaultAiKeyRecord = {
            ...record,
            id: createVaultId('aikey'),
            label: record.label.replace(' (Secrets)', '').replace(' (Variables)', ''),
            model: resRepair.workingModel,
            priority: 1,
            lastStatus: 'healthy',
            lastError: undefined,
            lastCheckedAt: Date.now(),
          };
          vaultSecrets.aiKeys = [
            promoted,
            ...vaultSecrets.aiKeys.filter((k) => k.id !== promoted.id && k.apiKey !== promoted.apiKey),
          ];
          const replaced = new Set(vaultSecrets.replacedEnvIds || []);
          replaced.add(record.id);
          vaultSecrets.replacedEnvIds = Array.from(replaced);
        }
      } else {
        updateAiKeyTelemetry(record.id, isVault, 'error', resRepair.message);
      }
      repaired.push({
        id: record.id,
        label: record.label,
        ok: resRepair.ok,
        model: resRepair.workingModel,
        message: resRepair.message,
      });
    }

    await persistVaultState(env).catch(() => {});
    return json(
      {
        ...buildVaultPublicState(env),
        repairSummary: {
          total: repaired.length,
          fixedCount: repaired.filter((r) => r.ok).length,
          failedCount: repaired.filter((r) => !r.ok).length,
          results: repaired,
        },
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (pathname === '/api/admin/vault/ai-keys/scan-all' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const candidates = resolveAllAiCandidatesOrdered('auto', vaultSecrets, hints);
    const results = await Promise.all(
      candidates.map(async ({ record, isVault }) => {
        const check = await testAiKeyReachability(record);
        updateAiKeyTelemetry(
          record.id,
          isVault,
          check.ok ? 'healthy' : check.status === 'rate_limited' ? 'rate_limited' : 'error',
          check.ok ? undefined : check.message,
        );
        return {
          id: record.id,
          label: record.label,
          provider: record.provider,
          ok: check.ok,
          status: check.status,
          latencyMs: check.latencyMs,
          message: check.message,
          suggestedModel: check.suggestedModel,
        };
      }),
    );

    const workingItems = results.filter((r) => r.ok);
    return json(
      {
        ...buildVaultPublicState(env),
        scanSummary: {
          total: results.length,
          working: workingItems.length,
          failed: results.length - workingItems.length,
          workingProviders: workingItems.map((r) => r.label),
          results,
        },
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  const aiKeyActionMatch = pathname.match(
    /^\/api\/admin\/vault\/ai-keys\/([^/]+)(\/test|\/auto-repair)?$/,
  );
  if (aiKeyActionMatch) {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const keyId = decodeURIComponent(aiKeyActionMatch[1]);
    const suffix = aiKeyActionMatch[2] || '';
    const isTest = suffix === '/test';
    const isAutoRepair = suffix === '/auto-repair';

    if (isAutoRepair && method === 'POST') {
      const all = [
        ...vaultSecrets.aiKeys.map((record) => ({ record, isVault: true })),
        ...buildCustomVarAiCandidates(vaultSecrets.customVariables || []).map((record) => ({
          record,
          isVault: false,
        })),
        ...buildEnvAiCandidates(hints).map((record) => ({ record, isVault: false })),
      ];
      const target = all.find((x) => x.record.id === keyId);
      if (!target) {
        return json({ error: 'المفتاح غير موجود.' }, 404, { 'Cache-Control': 'no-store' });
      }
      const resRepair = await findBestWorkingModelForRecord(target.record);
      if (resRepair.ok && resRepair.workingModel) {
        if (target.isVault) {
          vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k) =>
            k.id === target.record.id
              ? {
                  ...k,
                  model: resRepair.workingModel,
                  lastStatus: 'healthy',
                  lastError: undefined,
                  lastCheckedAt: Date.now(),
                }
              : k,
          );
        } else {
          const promoted: VaultAiKeyRecord = {
            ...target.record,
            id: createVaultId('aikey'),
            label: target.record.label.replace(' (Secrets)', '').replace(' (Variables)', ''),
            model: resRepair.workingModel,
            priority: 1,
            lastStatus: 'healthy',
            lastError: undefined,
            lastCheckedAt: Date.now(),
          };
          vaultSecrets.aiKeys = [promoted, ...vaultSecrets.aiKeys];
          const replaced = new Set(vaultSecrets.replacedEnvIds || []);
          replaced.add(target.record.id);
          vaultSecrets.replacedEnvIds = Array.from(replaced);
        }
        await persistVaultState(env).catch(() => {});
      } else {
        updateAiKeyTelemetry(target.record.id, target.isVault, 'error', resRepair.message);
      }
      return json(
        {
          ...buildVaultPublicState(env),
          repairResult: resRepair,
        },
        200,
        { 'Cache-Control': 'no-store' },
      );
    }

    if (isTest && method === 'POST') {
      const replaced = vaultSecrets.replacedEnvIds || [];
      const allKeys = [
        ...vaultSecrets.aiKeys.map((k) => ({ k, isVault: true })),
        ...buildCustomVarAiCandidates(vaultSecrets.customVariables || []).map((k) => ({
          k,
          isVault: false,
        })),
        ...buildEnvAiCandidates(hints)
          .filter((k) => !replaced.includes(k.id))
          .map((k) => ({ k, isVault: false })),
      ];
      const match = allKeys.find((item) => item.k.id === keyId);
      if (!match) return json({ error: 'المفتاح غير موجود.' }, 404);
      const check = await testAiKeyReachability(match.k);
      updateAiKeyTelemetry(
        keyId,
        match.isVault,
        check.ok ? 'healthy' : check.status === 'rate_limited' ? 'rate_limited' : 'error',
        check.ok ? undefined : check.message,
      );
      return json({
        ...buildVaultPublicState(env),
        testResult: {
          ok: check.ok,
          status: check.status,
          latencyMs: check.latencyMs,
          error: check.ok ? undefined : check.message,
          suggestedModel: check.suggestedModel,
        },
      });
    }

    if (!suffix && method === 'PATCH') {
      try {
        const { enabled, priority, label, model, apiKey, baseUrl, provider, extraFields } =
          (await request.json().catch(() => ({}))) as {
            enabled?: boolean;
            priority?: number;
            label?: string;
            model?: string;
            apiKey?: string;
            baseUrl?: string;
            provider?: VaultAiProvider;
            extraFields?: unknown;
          };

        const envMatch = buildEnvAiCandidates(hints).find((k) => k.id === keyId);
        const customVarMatch = buildCustomVarAiCandidates(vaultSecrets.customVariables || []).find(
          (k) => k.id === keyId,
        );
        const idx = vaultSecrets.aiKeys.findIndex((k) => k.id === keyId);
        const externalMatch = envMatch || customVarMatch;
        if (idx === -1 && !externalMatch) {
          return json({ error: 'المفتاح غير موجود في الخزنة.' }, 404);
        }

        const prev = idx !== -1 ? vaultSecrets.aiKeys[idx] : externalMatch!;
        const nextProvider =
          provider && ['gemini', 'groq', 'openai_compatible'].includes(provider)
            ? provider
            : prev.provider;

        const trimmedNewKey = typeof apiKey === 'string' ? apiKey.trim() : '';
        if (trimmedNewKey && trimmedNewKey.length < 8) {
          return json({ error: 'صيغة مفتاح API الجديدة غير صالحة.' }, 400);
        }

        let nextBaseUrl = prev.baseUrl;
        if (nextProvider === 'openai_compatible') {
          if (typeof baseUrl === 'string' && baseUrl.trim()) {
            nextBaseUrl = validateCustomAiBaseUrl(baseUrl);
          } else if (!nextBaseUrl) {
            return json({ error: 'يرجى إدخال رابط Base URL بصيغة https://' }, 400);
          }
        } else {
          nextBaseUrl = undefined;
        }

        const secretChanged =
          Boolean(trimmedNewKey) ||
          nextBaseUrl !== prev.baseUrl ||
          nextProvider !== prev.provider ||
          (typeof model === 'string' && Boolean(model.trim()) && model.trim() !== (prev.model || ''));

        let nextExtraFields = prev.extraFields;
        if (Array.isArray(extraFields)) {
          const sanitized = sanitizeExtraFields(extraFields);
          const prevMap = new Map((prev.extraFields || []).map((f) => [f.id, f.value]));
          nextExtraFields = sanitized.map((f) => ({
            ...f,
            value: f.value || prevMap.get(f.id) || '',
          }));
        }

        const updated: VaultAiKeyRecord = {
          ...prev,
          id: idx !== -1 ? prev.id : createVaultId('aikey'),
          provider: nextProvider,
          apiKey: trimmedNewKey || prev.apiKey,
          baseUrl: nextBaseUrl,
          enabled: typeof enabled === 'boolean' ? enabled : prev.enabled,
          priority:
            typeof priority === 'number' && Number.isFinite(priority)
              ? Math.max(1, Math.min(999, Math.floor(priority)))
              : idx === -1
                ? 1
                : prev.priority,
          label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : prev.label,
          model: typeof model === 'string' && model.trim() ? model.trim().slice(0, 100) : prev.model,
          extraFields: nextExtraFields,
        };

        let testResult:
          | {
              ok: boolean;
              status: string;
              latencyMs: number;
              error?: string;
              suggestedModel?: string;
            }
          | undefined;
        if (secretChanged || idx === -1) {
          const check = await testAiKeyReachability(updated);
          updated.lastStatus = check.status;
          updated.lastCheckedAt = Date.now();
          updated.lastError = check.ok ? undefined : check.message;
          testResult = {
            ok: check.ok,
            status: check.status,
            latencyMs: check.latencyMs,
            error: check.ok ? undefined : check.message,
            suggestedModel: check.suggestedModel,
          };
        }

        if (idx !== -1) {
          vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k, i) => (i === idx ? updated : k));
        } else {
          vaultSecrets.aiKeys = [...vaultSecrets.aiKeys, updated];
          if (envMatch) {
            const replaced = new Set(vaultSecrets.replacedEnvIds || []);
            replaced.add(keyId);
            vaultSecrets.replacedEnvIds = Array.from(replaced);
          }
          if (customVarMatch) {
            const rawVarId = keyId.replace(/^var_/, '');
            vaultSecrets.customVariables = (vaultSecrets.customVariables || []).filter(
              (cv) => cv.id !== rawVarId,
            );
          }
        }

        await persistVaultState(env).catch(() => {});
        return json({ ...buildVaultPublicState(env), ...(testResult ? { testResult } : {}) });
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'تعذر تعديل مفتاح الذكاء الاصطناعي.' },
          400,
        );
      }
    }

    if (!suffix && method === 'DELETE') {
      vaultSecrets.aiKeys = vaultSecrets.aiKeys.filter((k) => k.id !== keyId);
      await persistVaultState(env).catch(() => {});
      return json(buildVaultPublicState(env));
    }
  }

  if (pathname === '/api/admin/vault/databases' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { label, projectUrl, apiKey, capacityLimitMb = 500, priority = 10, autoFailover = true } =
        (await request.json().catch(() => ({}))) as {
          label?: string;
          projectUrl?: string;
          apiKey?: string;
          capacityLimitMb?: number;
          priority?: number;
          autoFailover?: boolean;
        };

      if (!projectUrl || !apiKey) {
        return json({ error: 'يرجى إدخال رابط مشروع Supabase ومفتاح API.' }, 400);
      }
      const cleanUrl = validateSupabaseUrl(projectUrl);
      const cleanKey = apiKey.trim();
      if (cleanKey.length < 16 || cleanKey.length > 1024) {
        return json({ error: 'مفتاح Supabase غير صالح.' }, 400);
      }

      const initialDb: VaultDatabaseRecord = {
        id: createVaultId('supa'),
        label: (label || '').trim().slice(0, 80) || `Supabase #${vaultSecrets.databases.length + 1}`,
        engine: 'supabase',
        projectUrl: cleanUrl,
        apiKey: cleanKey,
        capacityLimitMb: Math.max(10, Math.min(100000, Number(capacityLimitMb) || 500)),
        usedBytes: 0,
        recordCount: 0,
        reachable: null,
        tablesReady: null,
        latencyMs: null,
        status: 'untested',
        priority: Math.max(1, Math.min(999, Math.floor(Number(priority) || 10))),
        autoFailover: Boolean(autoFailover),
      };

      const checkedDb = await checkSupabaseDatabase(initialDb);
      vaultSecrets.databases = [...vaultSecrets.databases, checkedDb];
      await persistVaultState(env).catch(() => {});
      return json({
        ...buildVaultPublicState(env),
        addedId: checkedDb.id,
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر ربط قاعدة البيانات.' },
        400,
      );
    }
  }

  const dbActionMatch = pathname.match(/^\/api\/admin\/vault\/databases\/([^/]+)(\/check)?$/);
  if (dbActionMatch) {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const dbId = decodeURIComponent(dbActionMatch[1]);
    const isCheck = Boolean(dbActionMatch[2]);

    if (isCheck && method === 'POST') {
      const target = getAllTrackedDatabases(env).find((d) => d.id === dbId);
      if (!target) return json({ error: 'قاعدة البيانات غير موجودة.' }, 404);
      const updated = await checkSupabaseDatabase(target);
      persistUpdatedDbRecord(updated);
      return json(buildVaultPublicState(env));
    }

    if (!isCheck && method === 'PATCH') {
      try {
        const { priority, capacityLimitMb, autoFailover, label, projectUrl, apiKey } =
          (await request.json().catch(() => ({}))) as {
            priority?: number;
            capacityLimitMb?: number;
            autoFailover?: boolean;
            label?: string;
            projectUrl?: string;
            apiKey?: string;
          };

        const envDb = envSupabaseStatus || buildEnvSupabaseCandidate(hints);
        const idx = vaultSecrets.databases.findIndex((d) => d.id === dbId);
        if (idx === -1 && !(dbId === 'env_supabase' && envDb)) {
          return json({ error: 'قاعدة البيانات غير موجودة في الخزنة.' }, 404);
        }

        const prev = idx !== -1 ? vaultSecrets.databases[idx] : envDb!;
        const nextUrl =
          typeof projectUrl === 'string' && projectUrl.trim()
            ? validateSupabaseUrl(projectUrl)
            : prev.projectUrl;

        const trimmedNewKey = typeof apiKey === 'string' ? apiKey.trim() : '';
        if (trimmedNewKey && trimmedNewKey.length < 12) {
          return json({ error: 'مفتاح Supabase الجديد قصير جداً أو غير صالح.' }, 400);
        }

        const connChanged = nextUrl !== prev.projectUrl || Boolean(trimmedNewKey) || idx === -1;

        let updated: VaultDatabaseRecord = {
          ...prev,
          id: idx !== -1 ? prev.id : createVaultId('supa'),
          projectUrl: nextUrl,
          apiKey: trimmedNewKey || prev.apiKey,
          label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : prev.label,
          priority:
            typeof priority === 'number' && Number.isFinite(priority)
              ? Math.max(1, Math.min(999, Math.floor(priority)))
              : idx === -1
                ? 1
                : prev.priority,
          capacityLimitMb:
            typeof capacityLimitMb === 'number' && Number.isFinite(capacityLimitMb)
              ? Math.max(10, Math.min(100000, capacityLimitMb))
              : prev.capacityLimitMb,
          autoFailover: typeof autoFailover === 'boolean' ? autoFailover : prev.autoFailover,
        };

        if (connChanged) {
          updated = await checkSupabaseDatabase(updated);
        }

        if (idx !== -1) {
          vaultSecrets.databases = vaultSecrets.databases.map((d, i) => (i === idx ? updated : d));
        } else {
          vaultSecrets.databases = [...vaultSecrets.databases, updated];
          const replaced = new Set(vaultSecrets.replacedEnvIds || []);
          replaced.add('env_supabase');
          vaultSecrets.replacedEnvIds = Array.from(replaced);
        }

        await persistVaultState(env).catch(() => {});
        return json(buildVaultPublicState(env));
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'تعذر تعديل بيانات قاعدة البيانات.' },
          400,
        );
      }
    }

    if (!isCheck && method === 'DELETE') {
      vaultSecrets.databases = vaultSecrets.databases.filter((d) => d.id !== dbId);
      await persistVaultState(env).catch(() => {});
      return json(buildVaultPublicState(env));
    }
  }

  // AI Error Specialist & Code Auto-Generator (Admin Only)
  if (pathname === '/api/admin/vault/ai-diagnose' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;

    const {
      errorText = '',
      taskPrompt = '',
      contextType = 'general',
      targetLabel = '',
    } = (await request.json().catch(() => ({}))) as {
      errorText?: string;
      taskPrompt?: string;
      contextType?: 'supabase' | 'ai_key' | 'general';
      targetLabel?: string;
    };

    if (!errorText.trim() && !taskPrompt.trim()) {
      return json({ error: 'يرجى كتابة الخطأ أو وصف الكود المطلوب إنشاؤه.' }, 400);
    }

    const systemPrompt = `أنت مهندس خبير متخصص في تشخيص أخطاء قواعد البيانات (Supabase / PostgreSQL / RLS / PostgREST Grants / مفاتيح sb_secret_ الجديدة) ومفاتيح الذكاء الاصطناعي (Gemini / Groq / OpenAI) وكتابة الأكواد التصحيحية الجاهزة للتنفيذ الفوري.

معرفة أساسية مهم مراعاتها:
1. خطأ 42501 / 403 permission denied في Supabase (مثل: Grant the required privileges to the current role with: GRANT SELECT ON public.store_inquiries): سببه نقص صلاحيات GRANT على schema public أو الجداول (store_products, store_orders, store_inquiries) لدور service_role أو استخدام مفتاح sb_publishable_/anon بدل sb_secret_/service_role. الحل يشمل كود SQL فيه CREATE TABLE IF NOT EXISTS + GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role + GRANT ALL PRIVILEGES ON TABLE ... TO service_role + ALTER DEFAULT PRIVILEGES + NOTIFY pgrst, 'reload schema'.
2. خطأ 401 Invalid API key في Supabase: يعني إدخال كلمة مرور قاعدة البيانات أو توكن الحساب sbp_ بدل مفتاح المشروع sb_secret_... أو service_role.
3. أجب باللغة العربية الدقيقة وبصيغة JSON فقط تحتوي على الحقول:
- diagnosis: شرح واضح ومباشر للسبب الجذري للخطأ أو ملخص الكود المطلوب.
- fixSteps: مصفوفة خطوات عملية مرتبة (2-5 خطوات).
- generatedCode: الكود الكامل الجاهز للنسخ والتشغيل (SQL أو TypeScript أو JSON أو Bash) لحل المشكلة أو تنفيذ الطلب، أو نص فارغ إذا لم يتطلب كوداً.
- codeLanguage: نوع الكود ('sql' أو 'ts' أو 'bash' أو 'json').
- suggestedAction: 'run_sql' أو 'edit_key' أو 'test_connection'.`;

    const userPrompt = `السياق: ${contextType}
العنصر: ${targetLabel || 'عام'}
رسالة الخطأ الحالية: ${errorText.trim() || 'لا يوجد خطأ نصي محدد'}
طلب الأدمن الإضافي: ${taskPrompt.trim() || 'شخّص الخطأ وأنشئ الكود التصحيحي المناسب فوراً.'}`;

    try {
      const { parsed, providerUsed } = await runVisionJsonAutoFailover<{
        diagnosis?: string;
        fixSteps?: string[];
        generatedCode?: string;
        codeLanguage?: string;
        suggestedAction?: string;
      }>({
        env,
        images: [],
        prompt: userPrompt,
        systemInstruction: systemPrompt,
        geminiSchema: {
          type: 'OBJECT',
          properties: {
            diagnosis: { type: 'STRING' },
            fixSteps: { type: 'ARRAY', items: { type: 'STRING' } },
            generatedCode: { type: 'STRING' },
            codeLanguage: { type: 'STRING' },
            suggestedAction: { type: 'STRING' },
          },
        },
      });
      return json({
        diagnosis: parsed.diagnosis || 'تم تحليل الحالة بنجاح.',
        fixSteps: Array.isArray(parsed.fixSteps) ? parsed.fixSteps : [],
        generatedCode: parsed.generatedCode || '',
        codeLanguage: parsed.codeLanguage || 'sql',
        suggestedAction: parsed.suggestedAction || 'run_sql',
        engine: providerUsed,
      });
    } catch {
      // Deterministic built-in fallback below
    }

    const lowerErr = `${errorText} ${taskPrompt}`.toLowerCase();
    if (lowerErr.includes('42501') || lowerErr.includes('grant') || lowerErr.includes('403')) {
      return json({
        diagnosis:
          'الخطأ (42501 / 403) يعني أن الجداول موجودة أو تحتاج صلاحيات GRANT على schema public ودور service_role (أو أن المفتاح المستخدم Publishable/Anon وليس Secret).',
        fixSteps: [
          'انسخ كود SQL التصحيحي أدناه وشغّله داخل Supabase → SQL Editor.',
          'تأكد من استخدام مفتاح sb_secret_ (أو service_role) ويمكنك تعديله مباشرة من زر التعديل بجوار قاعدة البيانات.',
          'اضغط "فحص السعة" للتحقق من اختفاء الخطأ فوراً.',
        ],
        generatedCode: `grant usage on schema public to anon, authenticated, service_role;\ngrant all privileges on all tables in schema public to service_role;\ngrant all privileges on all sequences in schema public to service_role;\ngrant execute on all functions in schema public to service_role;\nalter default privileges in schema public grant all on tables to service_role;\nnotify pgrst, 'reload schema';`,
        codeLanguage: 'sql',
        suggestedAction: 'run_sql',
        engine: 'smart-fallback',
      });
    }

    return json({
      diagnosis:
        'تعذر الوصول لمزود ذكاء اصطناعي فعال حالياً لتشخيص هذا الطلب، تأكد من صلاحية مفتاح Gemini أو Groq عبر زر "تعديل".',
      fixSteps: [
        'اضغط على زر "تعديل" بجانب المفتاح لتحديث مفتاح API أو التحقق منه.',
        'أو أعد فحص الاتصال بعد حفظ المفتاح الصحيح.',
      ],
      generatedCode: '',
      codeLanguage: 'sql',
      suggestedAction: 'edit_key',
      engine: 'smart-fallback',
    });
  }

  // ===== Custom Variables & Tokens with Extra Fields (Admin Only) =====
  if (pathname === '/api/admin/vault/variables' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const {
      name,
      label,
      category = 'token',
      value,
      isSecret = true,
      notes = '',
      extraFields = [],
    } = (await request.json().catch(() => ({}))) as {
      name?: string;
      label?: string;
      category?: VaultVariableCategory;
      value?: string;
      isSecret?: boolean;
      notes?: string;
      extraFields?: unknown;
    };

    const cleanName = sanitizeCustomVarName(name || '');
    if (!cleanName || cleanName.length < 2) {
      return json({ error: 'يرجى إدخال اسم متغير أو توكن صحيح (حروف أو أرقام أو _).' }, 400);
    }
    const cleanValue = typeof value === 'string' ? value.trim().slice(0, 2048) : '';
    if (!cleanValue) {
      return json({ error: 'يرجى إدخال قيمة المتغير أو التوكين.' }, 400);
    }
    const validCategories: VaultVariableCategory[] = [
      'api',
      'token',
      'payment',
      'cloud',
      'channel',
      'other',
    ];
    const cleanCategory = validCategories.includes(category) ? category : 'token';

    const rec: VaultCustomVariableRecord = {
      id: createVaultId('var'),
      name: cleanName,
      label: (label || cleanName).trim().slice(0, 80),
      category: cleanCategory,
      value: cleanValue,
      isSecret: isSecret !== false,
      notes: typeof notes === 'string' ? notes.trim().slice(0, 240) : '',
      extraFields: sanitizeExtraFields(extraFields),
      updatedAt: Date.now(),
    };

    vaultSecrets.customVariables = [rec, ...(vaultSecrets.customVariables || [])];
    await persistVaultState(env).catch(() => {});
    return json({ ...buildVaultPublicState(env), addedId: rec.id });
  }

  const customVarMatch = pathname.match(/^\/api\/admin\/vault\/variables\/([^/]+)$/);
  if (customVarMatch) {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const varId = decodeURIComponent(customVarMatch[1]);

    if (method === 'PATCH') {
      const list = vaultSecrets.customVariables || [];
      const idx = list.findIndex((v) => v.id === varId);
      if (idx === -1) {
        return json({ error: 'المتغير غير موجود في الخزنة.' }, 404);
      }
      const prev = list[idx];
      const { name, label, category, value, isSecret, notes, extraFields } =
        (await request.json().catch(() => ({}))) as {
          name?: string;
          label?: string;
          category?: VaultVariableCategory;
          value?: string;
          isSecret?: boolean;
          notes?: string;
          extraFields?: unknown;
        };

      const cleanName =
        typeof name === 'string' && name.trim() ? sanitizeCustomVarName(name) : prev.name;
      if (!cleanName || cleanName.length < 2) {
        return json({ error: 'اسم المتغير غير صالح.' }, 400);
      }
      const trimmedVal = typeof value === 'string' ? value.trim().slice(0, 2048) : '';
      const validCategories: VaultVariableCategory[] = [
        'api',
        'token',
        'payment',
        'cloud',
        'channel',
        'other',
      ];
      const cleanCategory =
        category && validCategories.includes(category) ? category : prev.category;

      let nextExtraFields = prev.extraFields;
      if (Array.isArray(extraFields)) {
        const sanitized = sanitizeExtraFields(extraFields);
        const prevMap = new Map((prev.extraFields || []).map((f) => [f.id, f.value]));
        nextExtraFields = sanitized.map((f) => ({
          ...f,
          value: f.value || prevMap.get(f.id) || '',
        }));
      }

      const updated: VaultCustomVariableRecord = {
        ...prev,
        name: cleanName,
        label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : prev.label,
        category: cleanCategory,
        value: trimmedVal || prev.value,
        isSecret: typeof isSecret === 'boolean' ? isSecret : prev.isSecret,
        notes: typeof notes === 'string' ? notes.trim().slice(0, 240) : prev.notes,
        extraFields: nextExtraFields,
        updatedAt: Date.now(),
      };

      vaultSecrets.customVariables = list.map((v, i) => (i === idx ? updated : v));
      await persistVaultState(env).catch(() => {});
      return json(buildVaultPublicState(env));
    }

    if (method === 'DELETE') {
      vaultSecrets.customVariables = (vaultSecrets.customVariables || []).filter(
        (v) => v.id !== varId,
      );
      await persistVaultState(env).catch(() => {});
      return json(buildVaultPublicState(env));
    }
  }

  // ===== Meta (WhatsApp & Facebook) Encrypted Channel Settings & Live Testers =====
  if (pathname === '/api/admin/vault/meta-channels' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    return json(toPublicMetaChannelsView(vaultSecrets.metaChannels, hints));
  }

  if (pathname === '/api/admin/vault/meta-channels' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const {
      metaVerifyToken,
      whatsappAccessToken,
      whatsappPhoneNumberId,
      facebookPageAccessToken,
      facebookPageId,
    } = (await request.json().catch(() => ({}))) as MetaChannelsConfig;

    const current: MetaChannelsConfig = { ...(vaultSecrets.metaChannels || {}) };
    if (typeof metaVerifyToken === 'string' && metaVerifyToken.trim()) {
      current.metaVerifyToken = metaVerifyToken.trim().slice(0, 256);
    }
    if (typeof whatsappAccessToken === 'string' && whatsappAccessToken.trim()) {
      current.whatsappAccessToken = whatsappAccessToken.trim().slice(0, 512);
    }
    if (typeof whatsappPhoneNumberId === 'string') {
      const cleanId = whatsappPhoneNumberId.trim();
      if (cleanId && !isValidMetaNumericId(cleanId)) {
        return json({ error: 'معرّف رقم واتساب (Phone Number ID) يجب أن يكون أرقاماً فقط.' }, 400);
      }
      if (cleanId) current.whatsappPhoneNumberId = cleanId;
    }
    if (typeof facebookPageAccessToken === 'string' && facebookPageAccessToken.trim()) {
      current.facebookPageAccessToken = facebookPageAccessToken.trim().slice(0, 512);
    }
    if (typeof facebookPageId === 'string') {
      const cleanPageId = facebookPageId.trim();
      if (cleanPageId && !isValidMetaNumericId(cleanPageId)) {
        return json({ error: 'معرّف صفحة فيسبوك (Page ID) يجب أن يكون أرقاماً فقط.' }, 400);
      }
      if (cleanPageId) current.facebookPageId = cleanPageId;
    }

    vaultSecrets.metaChannels = current;
    await persistVaultState(env).catch(() => {});
    return json(toPublicMetaChannelsView(vaultSecrets.metaChannels, hints));
  }

  if (pathname === '/api/admin/channels/test' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { whatsappNumber, facebookPageUrl, messengerHandle } =
        (await request.json().catch(() => ({}))) as {
          whatsappNumber?: string;
          facebookPageUrl?: string;
          messengerHandle?: string;
        };
      const result = await runChannelConnectionTests({
        vaultMeta: vaultSecrets.metaChannels,
        env: hints,
        whatsappNumber,
        facebookPageUrl,
        messengerHandle,
      });
      return json({
        ...result,
        channelTokens: toPublicMetaChannelsView(vaultSecrets.metaChannels, hints),
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر اختبار اتصالات واتساب وفيسبوك.' },
        500,
      );
    }
  }

  if (pathname === '/api/admin/channels/send-test-whatsapp' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { toPhone, messageText, storeName = 'عيسى علي · Eissa Aly' } =
        (await request.json().catch(() => ({}))) as {
          toPhone?: string;
          messageText?: string;
          storeName?: string;
        };
      const digits = (toPhone || '').replace(/[^\d]/g, '');
      if (digits.length < 9 || digits.length > 15) {
        return json(
          { error: 'يرجى إدخال رقم واتساب دولي صحيح للتجربة (مثال: 201012345678).' },
          400,
        );
      }

      const bodyText =
        (messageText || '').trim() ||
        `أهلاً بيك يا فندم ومنورنا في ${storeName} 🤍✨ دي رسالة تجربة علشان نطمن إن اتصال الواتساب شغال معاك بكل راحة وتعاون 🤝🌿 تحت أمرك في أي وقت 😊`;

      const eff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, hints);
      if (!eff.whatsappAccessToken || !eff.whatsappPhoneNumberId) {
        return json({
          sentViaCloudApi: false,
          fallbackLink: `https://wa.me/${digits}?text=${encodeURIComponent(bodyText)}`,
          message:
            'الربط الآلي Cloud API غير مضبوط بعد؛ جهزنا لك رابط واتساب مباشر لإرسال الرسالة التجريبية بضغطة واحدة.',
        });
      }
      if (!isValidMetaNumericId(eff.whatsappPhoneNumberId)) {
        return json({ error: 'معرّف رقم الهاتف (Phone Number ID) غير صالح.' }, 400);
      }

      const apiRes = await fetch(
        `https://graph.facebook.com/v20.0/${eff.whatsappPhoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${eff.whatsappAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: digits,
            type: 'text',
            text: { body: bodyText },
          }),
        },
      );
      const apiJson = (await apiRes.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      if (!apiRes.ok) {
        return json(
          {
            error: `رفض واتساب Cloud API الإرسال (${apiRes.status}): ${apiJson.error?.message || 'تأكد من التوكن وصلاحية الرقم.'}`,
          },
          400,
        );
      }

      return json({
        sentViaCloudApi: true,
        messageId: apiJson.messages?.[0]?.id || '',
        message: 'تم إرسال رسالة التجربة عبر WhatsApp Cloud API بنجاح! 🎉🤝',
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر إرسال رسالة التجربة.' },
        500,
      );
    }
  }

  // ===== Supabase Catalog & Order Sync Routes =====
  if (pathname === '/api/store/supabase-health' && method === 'GET') {
    const tracked = getAllTrackedDatabases(env);
    if (tracked.length === 0) {
      return json({ configured: false, databases: [] });
    }
    const checked = await Promise.all(tracked.map((db) => checkSupabaseDatabase(db)));
    checked.forEach(persistUpdatedDbRecord);
    return json({
      configured: true,
      databases: checked.map((d) => ({
        label: d.label,
        reachable: d.reachable,
        tablesReady: d.tablesReady,
        status: d.status,
        latencyMs: d.latencyMs,
        recordCount: d.recordCount,
        lastError: d.lastError || null,
      })),
    });
  }

  if (pathname === '/api/store/catalog-sync' && method === 'GET') {
    const tracked = getAllTrackedDatabases(env);
    if (tracked.length === 0) {
      return json({ products: [], activeDbLabel: null });
    }
    const products = await fetchProductsFromSupabase(tracked);
    const writable = pickWritableSupabaseDatabases(tracked);
    return json({ products, activeDbLabel: writable[0]?.label || null });
  }

  if (pathname === '/api/admin/store/sync-product' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const product = (await request.json().catch(() => ({}))) as StoreProductRecord;
    if (!product || !product.id || !product.name) {
      return json({ error: 'بيانات المنتج غير مكتملة.' }, 400);
    }
    const result = await syncProductWithFailover(
      getAllTrackedDatabases(env),
      product,
      persistUpdatedDbRecord,
    );
    return json(result);
  }

  const syncProdDeleteMatch = pathname.match(/^\/api\/admin\/store\/sync-product\/([^/]+)$/);
  if (syncProdDeleteMatch && method === 'DELETE') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    await deleteProductFromSupabase(
      getAllTrackedDatabases(env),
      decodeURIComponent(syncProdDeleteMatch[1]),
    );
    return json({ deleted: true });
  }

  if (pathname === '/api/store/sync-order' && method === 'POST') {
    const order = (await request.json().catch(() => ({}))) as StoreOrderRecord;
    if (!order || !order.id || !order.customerName) {
      return json({ error: 'بيانات الطلب غير مكتملة.' }, 400);
    }
    const result = await syncOrderWithFailover(
      getAllTrackedDatabases(env),
      order,
      persistUpdatedDbRecord,
    );
    return json(result);
  }

  if (pathname === '/api/admin/store/sync-inquiry' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const inquiry = (await request.json().catch(() => ({}))) as StoreInquiryRecord;
    if (!inquiry || !inquiry.id) {
      return json({ error: 'بيانات الاستفسار غير مكتملة.' }, 400);
    }
    await syncInquiryWithFailover(
      getAllTrackedDatabases(env),
      inquiry,
      persistUpdatedDbRecord,
    );
    return json({ synced: true });
  }

  if (pathname === '/api/chat' && method === 'POST') {
    try {
      const { messages, provider = 'auto', model, systemPrompt, catalog = [] } =
        (await request.json()) as {
          messages?: ChatMessageInput[];
          provider?: VaultAiProvider | 'auto';
          model?: string;
          systemPrompt?: string;
          catalog?: CatalogSummaryItem[];
        };

      if (!Array.isArray(messages) || messages.length === 0) {
        return json({ error: 'يرجى إرسال رسالة واحدة على الأقل.' }, 400);
      }

      const trimmedMessages = messages
        .slice(-20)
        .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
        .map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          text: m.text.slice(0, 12000),
        }));

      if (trimmedMessages.length === 0) {
        return json({ error: 'محتوى الرسالة فارغ.' }, 400);
      }

      const catalogContext =
        Array.isArray(catalog) && catalog.length > 0
          ? `\n\nكتالوج المتجر الحالي (${catalog.length} منتجات) — ملاحظة هامة: ممنوع ذكر أي رقم مخزون للعميل؛ إذا كان المنتج متاحاً قل "الكمية محدودة":\n` +
            catalog
              .slice(0, 40)
              .map(
                (p) =>
                  `- ${p.name} (${p.category}) | السعر: ${p.price} | التوفر: ${Number(p.stock) > 0 ? 'متوفر (الكمية محدودة)' : 'غير متوفر حالياً'} | الوصف: ${p.description}`,
              )
              .join('\n')
          : '';

      const defaultSystem =
        (systemPrompt?.trim() ||
          'أنت المساعد الذكي لمتجر "عيسى علي · Eissa Aly". أسلوبك ذكي ومريح، بلهجة مصرية دافئة ومحبّة، ومليئة بروح التعاون والاهتمام الصادق، مع استخدام رموز تعبر عن الراحة والتعاون (🤍 🤝 🌿 ✨ ☕ 😊) بشكل لطيف ومتوازن. ممنوع تماماً ذكر أرقام أو عدد قطع المخزون؛ بدلاً من ذلك أخبر العميل أن الكمية محدودة.') +
        catalogContext;

      const out = await runChatAutoFailover({
        env,
        preferredProvider: provider,
        model,
        messages: trimmedMessages,
        systemInstruction: defaultSystem,
      });
      return json(out);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'حدث خطأ غير متوقع في المحادثة.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/store/ask-with-file' && method === 'POST') {
    try {
      const {
        mediaBase64,
        mimeType = '',
        textContent,
        fileName = 'file',
        prompt = '',
        provider = 'auto',
        model,
        catalog = [],
      } = (await request.json().catch(() => ({}))) as {
        mediaBase64?: string;
        mimeType?: string;
        textContent?: string;
        fileName?: string;
        prompt?: string;
        provider?: VaultAiProvider | 'auto';
        model?: string;
        catalog?: CatalogSummaryItem[];
      };

      if (!mediaBase64 && !textContent && !prompt.trim()) {
        return json({ error: 'يرجى إرفاق ملف أو صورة أو كتابة سؤالك.' }, 400);
      }

      const catalogList = Array.isArray(catalog)
        ? catalog
            .slice(0, 60)
            .map(
              (p) =>
                `ID="${p.id}" | الاسم: ${p.name} | التصنيف: ${p.category} | السعر: ${p.price} | التوفر: ${Number(p.stock) > 0 ? 'متوفر (الكمية محدودة)' : 'غير متوفر حالياً'} | الوصف: ${p.description}`,
            )
            .join('\n')
        : '';

      const systemPersona =
        'أنت المساعد الذكي لخدمة عملاء متجر "عيسى علي · Eissa Aly". أجب بلهجة مصرية دافئة ومريحة ومحبّة للتعاون (🤍 🤝 🌿 ✨ 😊) وبوضوح تام اعتماداً على كتالوج المتجر والملف المرفق فقط. ممنوع ذكر أي رقم مخزون؛ أخبر العميل دائماً أن الكمية محدودة للمنتجات المتاحة.';

      if (mediaBase64 && mimeType.startsWith('audio/')) {
        const cleanAudio = stripDataUrlPrefix(mediaBase64);
        let spokenText = '';
        const replaced = vaultSecrets.replacedEnvIds || [];
        const customVars = vaultSecrets.customVariables || [];
        const groqCandidates = resolveOrderedAiKeys(
          'groq',
          vaultSecrets.aiKeys,
          hints,
          replaced,
          customVars,
        );
        if (groqCandidates.length > 0) {
          const audioBytes = base64ToBytes(cleanAudio);
          const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('wav') ? 'wav' : 'webm';
          for (const { record, isVault } of groqCandidates) {
            const formData = new FormData();
            formData.append('file', new Blob([audioBytes], { type: mimeType }), `voice.${ext}`);
            formData.append('model', 'whisper-large-v3-turbo');
            const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: { Authorization: `Bearer ${record.apiKey}` },
              body: formData,
            }).catch(() => null);
            if (groqRes && groqRes.ok) {
              const gJson = (await groqRes.json()) as { text?: string };
              spokenText = (gJson.text || '').trim();
              updateAiKeyTelemetry(record.id, isVault, 'healthy');
              break;
            }
          }
        }
        if (!spokenText) {
          const data = await runGeminiWithFailover(env, 'gemini-3.5-transcribe', {
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType, data: cleanAudio } },
                  {
                    text: 'Transcribe this audio accurately in Arabic or English. Return only the spoken text.',
                  },
                ],
              },
            ],
          });
          spokenText = extractGeminiText(data);
        }

        const out = await runChatAutoFailover({
          env,
          preferredProvider: provider,
          model,
          messages: [
            {
              role: 'user',
              text: `تفريغ الرسالة الصوتية المرفقة (${fileName}):\n"${spokenText}"\n${prompt.trim() ? `\nسؤال العميل الإضافي: ${prompt.trim()}` : ''}\n\nأجب العميل وساعده في منتجات المتجر.`,
            },
          ],
          systemInstruction: `${systemPersona}${catalogList ? `\n\nكتالوج المتجر:\n${catalogList}` : ''}`,
        });

        return json({
          reply: out.reply,
          transcript: spokenText,
          matchedIds: [],
          providerUsed: out.providerUsed,
          modelUsed: out.modelUsed,
        });
      }

      if (textContent && !mediaBase64) {
        const out = await runChatAutoFailover({
          env,
          preferredProvider: provider,
          model,
          messages: [
            {
              role: 'user',
              text: `أرفق العميل ملفاً باسم "${fileName}".\nمحتوى الملف:\n${textContent.slice(0, 18000)}\n\nطلب/سؤال العميل: ${prompt.trim() || 'اشرح محتوى هذا الملف وقارنه مع منتجات المتجر المتوفرة واذكر ما يتوفر منها.'}`,
            },
          ],
          systemInstruction: `${systemPersona}${catalogList ? `\n\nكتالوج المتجر:\n${catalogList}` : ''}`,
        });

        return json({
          reply: out.reply,
          matchedIds: [],
          providerUsed: out.providerUsed,
          modelUsed: out.modelUsed,
        });
      }

      if (mediaBase64 && mimeType.startsWith('image/')) {
        const cleanImage = stripDataUrlPrefix(mediaBase64);
        const { parsed, providerUsed, modelUsed } = await runVisionJsonAutoFailover<{
          reply?: string;
          detectedItem?: string;
          matchedIds?: string[];
        }>({
          env,
          images: [{ mimeType, base64: cleanImage }],
          prompt: `العميل أرسل صورة (${fileName}) ومعها الطلب التالي: "${prompt.trim() || 'هل يوجد هذا المنتج أو ما يشبهه في المتجر؟ وما التفاصيل والأسعار؟'}"
كتالوج المتجر الحالي:
${catalogList || 'لا توجد منتجات مسجلة بعد.'}

أجب بلهجة مصرية دافئة ومتعاونة في حقل reply، وأدرج فقط IDs المنتجات المطابقة حقاً في matchedIds (أو []).
أعد JSON فقط بالحقول: reply (نص), detectedItem (نص), matchedIds (مصفوفة نصوص).`,
          geminiSchema: {
            type: 'OBJECT',
            properties: {
              reply: { type: 'STRING' },
              detectedItem: { type: 'STRING' },
              matchedIds: { type: 'ARRAY', items: { type: 'STRING' } },
            },
          },
        });

        const validIds = new Set(catalog.map((p) => p.id));
        const matchedIds = Array.isArray(parsed.matchedIds)
          ? parsed.matchedIds.filter((id) => validIds.has(id))
          : [];

        return json({
          reply: parsed.reply || 'تم فحص الصورة بنجاح.',
          detectedItem: parsed.detectedItem || '',
          matchedIds,
          providerUsed,
          modelUsed,
        });
      }

      if (mediaBase64) {
        const cleanDoc = stripDataUrlPrefix(mediaBase64);
        const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: mimeType || 'application/pdf', data: cleanDoc } },
                {
                  text: `${systemPersona}\n${catalogList ? `كتالوج المتجر:\n${catalogList}\n` : ''}\nحلّل هذا الملف (${fileName}) وأجب عن طلب العميل: ${prompt.trim() || 'لخّص هذا الملف وقارنه مع منتجات المتجر.'}`,
                },
              ],
            },
          ],
        });
        return json({
          reply: extractGeminiText(data) || 'تمت قراءة الملف بنجاح.',
          matchedIds: [],
          providerUsed: 'Gemini',
          modelUsed: 'gemini-4-hydrogen',
        });
      }

      return json({ error: 'تعذر معالجة نوع الملف المرسل.' }, 400);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل الملف المرفق.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/store/analyze-media' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;

    try {
      const {
        mediaBase64,
        mimeType,
        textContent,
        fileName = 'file',
        prompt = '',
        currency = 'EGP',
      } = (await request.json()) as {
        mediaBase64?: string;
        mimeType?: string;
        textContent?: string;
        fileName?: string;
        prompt?: string;
        currency?: string;
      };

      if (!mediaBase64 && !textContent) {
        return json({ error: 'يرجى إرفاق صورة أو ملف أو فيديو أو صوت.' }, 400);
      }

      const isImageMedia = Boolean(mediaBase64 && mimeType && mimeType.startsWith('image/'));
      const images: VisionImageAttachment[] = isImageMedia
        ? [{ mimeType: mimeType!, base64: stripDataUrlPrefix(mediaBase64!) }]
        : [];

      const instruction = `أنت خبير تنظيم وإدارة متاجر إلكترونية. حلّل الملف المرفق (${fileName}) واستخرج منه منتجات منظمة وجاهزة للعرض في المتجر باللغة العربية.
${textContent ? `\nمحتوى الملف النصي:\n${textContent.slice(0, 24000)}\n` : ''}
${prompt ? `\nملاحظة التاجر: ${prompt}\n` : ''}
العملة الافتراضية للمتجر: ${currency}.
أعد النتيجة بصيغة JSON فقط تحتوي على الحقول:
- summary: ملخص واضح بالعربية لما تم فهمه من الملف أو الصورة، مع توصيات تنظيمية مختصرة.
- products: مصفوفة بالمنتجات المستخرجة (بحد أقصى 12 منتجاً)، كل عنصر يحتوي: name, category, price (رقم), stock (رقم صحيح), sku, description.`;

      const geminiSchema = {
        type: 'OBJECT',
        properties: {
          summary: { type: 'STRING' },
          products: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                name: { type: 'STRING' },
                category: { type: 'STRING' },
                price: { type: 'NUMBER' },
                stock: { type: 'INTEGER' },
                sku: { type: 'STRING' },
                description: { type: 'STRING' },
              },
            },
          },
        },
      };

      let parsed: { summary?: string; products?: unknown[] } = {};
      let providerUsed = '';

      if (mediaBase64 && mimeType && !isImageMedia) {
        const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
          contents: [
            {
              role: 'user',
              parts: [{ inlineData: { mimeType, data: mediaBase64 } }, { text: instruction }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: geminiSchema,
          },
        });
        parsed = JSON.parse(extractCleanJsonFromAiText(extractGeminiText(data) || '{}')) as typeof parsed;
        providerUsed = 'Gemini';
      } else {
        const result = await runVisionJsonAutoFailover<typeof parsed>({
          env,
          images,
          prompt: instruction,
          geminiSchema,
        });
        parsed = result.parsed;
        providerUsed = result.providerUsed;
      }

      return json({
        summary: parsed.summary || 'تم تحليل الملف بنجاح.',
        products: Array.isArray(parsed.products) ? parsed.products : [],
        providerUsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل الملف المرفق.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/admin/ai/analyze-video-codes' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { frames = [], userNotes = '', currency = 'EGP' } = (await request.json()) as {
        frames?: VideoCodeFrameInput[];
        userNotes?: string;
        currency?: string;
      };
      if (!Array.isArray(frames) || frames.length === 0) {
        return json({ error: 'يرجى إرسال لقطات من الفيديو لتحليلها.' }, 400);
      }
      const batch = frames
        .slice(0, 16)
        .filter((f) => Boolean(stripDataUrlPrefix(f.base64 || '')));
      if (batch.length === 0) {
        return json({ error: 'لم يتم العثور على صور صالحة داخل لقطات الفيديو.' }, 400);
      }

      const chunkSize = 4;
      const mergedResults: AnalyzedVideoFrameResult[] = [];
      let lastProviderUsed = '';

      for (let i = 0; i < batch.length; i += chunkSize) {
        const chunk = batch.slice(i, i + chunkSize);
        const images: VisionImageAttachment[] = chunk.map((frame) => ({
          mimeType: frame.mimeType || 'image/jpeg',
          base64: stripDataUrlPrefix(frame.base64 || ''),
          caption: `Frame frameId="${frame.id}" index=${frame.index} time="${frame.timestampLabel}":`,
        }));
        const { parsed, providerUsed } = await runVisionJsonAutoFailover<{
          results?: AnalyzedVideoFrameResult[];
        }>({
          env,
          images,
          prompt: buildVideoCodesPrompt(chunk, userNotes, currency),
          maxTokens: 2800,
        });
        lastProviderUsed = providerUsed;
        if (Array.isArray(parsed.results)) {
          mergedResults.push(...parsed.results);
        }
      }

      return json({ results: mergedResults, providerUsed: lastProviderUsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل لقطات الفيديو.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/admin/ai/extract-image-codes' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { images = [], userNotes = '', currency = 'EGP' } = (await request.json()) as {
        images?: ImageCodeInput[];
        userNotes?: string;
        currency?: string;
      };
      if (!Array.isArray(images) || images.length === 0) {
        return json({ error: 'يرجى رفع صورة واحدة على الأقل.' }, 400);
      }
      const batch = images
        .slice(0, 12)
        .filter((img) => Boolean(stripDataUrlPrefix(img.base64 || '')));
      if (batch.length === 0) {
        return json({ error: 'الصور المرفوعة غير صالحة.' }, 400);
      }

      const chunkSize = 4;
      const mergedResults: AnalyzedImageCodeResult[] = [];
      let lastProviderUsed = '';

      for (let i = 0; i < batch.length; i += chunkSize) {
        const chunk = batch.slice(i, i + chunkSize);
        const attachments: VisionImageAttachment[] = chunk.map((img) => ({
          mimeType: img.mimeType || 'image/jpeg',
          base64: stripDataUrlPrefix(img.base64 || ''),
          caption: `Photo imageId="${img.id}" fileName="${img.fileName}":`,
        }));
        const { parsed, providerUsed } = await runVisionJsonAutoFailover<{
          results?: AnalyzedImageCodeResult[];
        }>({
          env,
          images: attachments,
          prompt: buildImageCodesPrompt(chunk, userNotes, currency),
          maxTokens: 2800,
        });
        lastProviderUsed = providerUsed;
        if (Array.isArray(parsed.results)) {
          mergedResults.push(...parsed.results);
        }
      }

      return json({ results: mergedResults, providerUsed: lastProviderUsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر قراءة أكواد الصور المرفوعة.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/admin/ai/match-images-with-video' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const {
        videoFrames = [],
        uploadedImages = [],
        userNotes = '',
      } = (await request.json()) as {
        videoFrames?: Array<VideoMatchCandidate & { base64?: string; mimeType?: string }>;
        uploadedImages?: Array<ImageMatchCandidate & { base64?: string; mimeType?: string }>;
        userNotes?: string;
      };
      if (!Array.isArray(videoFrames) || videoFrames.length === 0) {
        return json({ error: 'يرجى تحليل فيديو أولاً قبل المطابقة.' }, 400);
      }
      if (!Array.isArray(uploadedImages) || uploadedImages.length === 0) {
        return json({ error: 'يرجى رفع الصور المتعددة أولاً للمطابقة.' }, 400);
      }

      const preMatches = buildCodePreMatches(videoFrames, uploadedImages);
      const attachments: VisionImageAttachment[] = [];
      for (const vf of videoFrames.slice(0, 2)) {
        const clean = vf.base64 ? stripDataUrlPrefix(vf.base64) : '';
        if (clean) {
          attachments.push({
            mimeType: vf.mimeType || 'image/jpeg',
            base64: clean,
            caption: `VideoFrame videoFrameId="${vf.id}" (${vf.timestampLabel})`,
          });
        }
      }
      for (const img of uploadedImages.slice(0, 3)) {
        const clean = img.base64 ? stripDataUrlPrefix(img.base64) : '';
        if (clean) {
          attachments.push({
            mimeType: img.mimeType || 'image/jpeg',
            base64: clean,
            caption: `UploadedPhoto imageId="${img.id}" (${img.fileName})`,
          });
        }
      }

      const { parsed, providerUsed } = await runVisionJsonAutoFailover<{
        summary?: string;
        matches?: VideoImageMatchItem[];
        unmatchedImageIds?: string[];
        unmatchedVideoFrameIds?: string[];
      }>({
        env,
        images: attachments,
        prompt: buildMatchPrompt(videoFrames, uploadedImages, preMatches, userNotes),
        maxTokens: 3200,
      });

      return json({
        summary: parsed.summary || 'اكتملت عملية المطابقة بين الفيديو والصور.',
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
        unmatchedImageIds: Array.isArray(parsed.unmatchedImageIds) ? parsed.unmatchedImageIds : [],
        unmatchedVideoFrameIds: Array.isArray(parsed.unmatchedVideoFrameIds)
          ? parsed.unmatchedVideoFrameIds
          : [],
        providerUsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر مطابقة الصور مع الفيديو.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/store/visual-search' && method === 'POST') {
    try {
      const { imageBase64, mimeType, catalog = [] } = (await request.json()) as {
        imageBase64?: string;
        mimeType?: string;
        catalog?: CatalogSummaryItem[];
      };

      if (!imageBase64 || !mimeType) {
        return json({ error: 'يرجى رفع صورة للبحث عنها في المتجر.' }, 400);
      }

      if (!Array.isArray(catalog) || catalog.length === 0) {
        return json({
          found: false,
          detectedItem: 'منتج غير متوفر',
          analysis: 'هذه الصورة غير موجودة في المتجر حالياً لأن الكتالوج فارغ.',
          matchedIds: [],
        });
      }

      const catalogList = catalog
        .slice(0, 60)
        .map(
          (p) =>
            `ID="${p.id}" | الاسم: ${p.name} | التصنيف: ${p.category} | السعر: ${p.price} | التوفر: ${Number(p.stock) > 0 ? 'متوفر (الكمية محدودة)' : 'غير متوفر حالياً'} | الوصف: ${p.description}`,
        )
        .join('\n');

      const cleanImage = stripDataUrlPrefix(imageBase64);
      const { parsed, providerUsed } = await runVisionJsonAutoFailover<{
        found?: boolean;
        detectedItem?: string;
        analysis?: string;
        matchedIds?: string[];
      }>({
        env,
        images: [{ mimeType, base64: cleanImage }],
        prompt: `انظر بدقة إلى هذه الصورة وقارنها بقائمة المنتجات المتوفرة فعلياً في المتجر أدناه:
${catalogList}

قواعد صارمة للنتيجة:
1. أضف ID المنتج في matchedIds فقط إذا كان المنتج الموجود في الصورة يطابق أو يشبه بوضوح منتجاً من نفس النوع والفئة في القائمة.
2. إذا كانت الصورة لمنتج غير موجود في القائمة (مثل سيارة أو حذاء أو طعام بينما المتجر يبيع ساعات وسماعات وحقائب فقط)، فاجعل matchedIds فارغة [] وfound: false واكتب في analysis بوضوح: "هذا المنتج غير موجود في المتجر حالياً." ولا تخترع أي تطابق غير حقيقي.

أعد JSON فقط يحتوي على:
- found: true إذا وجد تطابق حقيقي، و false إذا لم يوجد.
- detectedItem: اسم موجز بالعربية لما يظهر في الصورة.
- analysis: نتيجة البحث بالعربية بوضوح.
- matchedIds: مصفوفة بمعرفات المنتجات المطابقة (IDs فقط، بحد أقصى 4، أو [] عند عدم التطابق).`,
        geminiSchema: {
          type: 'OBJECT',
          properties: {
            found: { type: 'BOOLEAN' },
            detectedItem: { type: 'STRING' },
            analysis: { type: 'STRING' },
            matchedIds: {
              type: 'ARRAY',
              items: { type: 'STRING' },
            },
          },
        },
      });

      const validIdSet = new Set(catalog.map((p) => p.id));
      const matchedIds = Array.isArray(parsed.matchedIds)
        ? parsed.matchedIds.filter((id) => validIdSet.has(id))
        : [];
      const found = Boolean(parsed.found) && matchedIds.length > 0;

      return json({
        found,
        detectedItem: parsed.detectedItem || '',
        analysis: found
          ? parsed.analysis || 'تم العثور على منتجات مطابقة في المتجر.'
          : parsed.analysis || 'هذا المنتج غير موجود في المتجر حالياً.',
        matchedIds,
        providerUsed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إجراء البحث بالصورة.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  async function generateSmartCustomerReply(params: {
    customerMessage: string;
    channel: 'whatsapp' | 'facebook' | 'storefront';
    customerName: string;
    storeName: string;
    currency: string;
    catalog: CatalogSummaryItem[];
    provider: VaultAiProvider | 'auto';
    tone?: CustomerReplyTone;
  }): Promise<{ reply: string; providerUsed: string }> {
    const catalogText =
      params.catalog.length > 0
        ? params.catalog
            .slice(0, 50)
            .map(
              (p) =>
                `- ${p.name} | التصنيف: ${p.category} | السعر: ${p.price} ${params.currency} | التوفر: ${Number(p.stock) > 0 ? 'متوفر (الكمية محدودة)' : 'غير متوفر حالياً'} | ${p.description}`,
            )
            .join('\n')
        : 'المتجر قيد التجهيز حالياً ولا توجد منتجات مدرجة.';

    const systemInstruction = buildEgyptianCustomerReplyInstruction({
      storeName: params.storeName,
      channel: params.channel,
      customerName: params.customerName,
      catalogText,
      tone: params.tone || 'egyptian_warm',
    });

    const result = await runChatAutoFailover({
      env,
      preferredProvider: params.provider,
      messages: [{ role: 'user', text: params.customerMessage.trim() }],
      systemInstruction,
    });
    return { reply: result.reply, providerUsed: result.providerUsed };
  }

  if (pathname === '/api/store/customer-reply' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;

    try {
      const {
        customerMessage,
        channel = 'whatsapp',
        customerName = 'العميل',
        storeName = 'عيسى علي · Eissa Aly',
        currency = 'EGP',
        catalog = [],
        provider = 'auto',
        tone = 'egyptian_warm',
      } = (await request.json()) as {
        customerMessage?: string;
        channel?: 'whatsapp' | 'facebook' | 'storefront';
        customerName?: string;
        storeName?: string;
        currency?: string;
        catalog?: CatalogSummaryItem[];
        provider?: VaultAiProvider | 'auto';
        tone?: CustomerReplyTone;
      };

      if (!customerMessage || !customerMessage.trim()) {
        return json({ error: 'يرجى كتابة رسالة العميل أولاً.' }, 400);
      }

      const result = await generateSmartCustomerReply({
        customerMessage,
        channel,
        customerName,
        storeName,
        currency,
        catalog,
        provider,
        tone,
      });

      return json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر صياغة رد خدمة العملاء.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/admin/channels/simulate-webhook' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const {
        channel = 'whatsapp',
        customerName = 'عميلنا الغالي',
        customerMessage,
        storeName = 'عيسى علي · Eissa Aly',
        currency = 'EGP',
        catalog = [],
        provider = 'auto',
        tone = 'egyptian_warm',
      } = (await request.json()) as {
        channel?: 'whatsapp' | 'facebook';
        customerName?: string;
        customerMessage?: string;
        storeName?: string;
        currency?: string;
        catalog?: CatalogSummaryItem[];
        provider?: VaultAiProvider | 'auto';
        tone?: CustomerReplyTone;
      };

      if (!customerMessage || !customerMessage.trim()) {
        return json({ error: 'يرجى كتابة رسالة عميل لتجربة المحاكاة.' }, 400);
      }

      const eff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, hints);
      const { reply, providerUsed } = await generateSmartCustomerReply({
        customerMessage,
        channel,
        customerName,
        storeName,
        currency,
        catalog,
        provider,
        tone,
      });

      const wouldAutoDispatch =
        channel === 'whatsapp'
          ? Boolean(eff.whatsappAccessToken && eff.whatsappPhoneNumberId)
          : Boolean(eff.facebookPageAccessToken);

      return json({
        channel,
        reply,
        providerUsed,
        webhookStatus: wouldAutoDispatch ? 'ready_to_auto_send' : 'simulation_only_no_token',
        simulatedMetaPayload:
          channel === 'whatsapp'
            ? {
                object: 'whatsapp_business_account',
                entry: [
                  {
                    changes: [
                      {
                        value: {
                          messages: [{ from: '2010xxxxxxxx', text: { body: customerMessage.trim() } }],
                        },
                      },
                    ],
                  },
                ],
              }
            : {
                object: 'page',
                entry: [
                  {
                    messaging: [
                      { sender: { id: 'fb_user_test' }, message: { text: customerMessage.trim() } },
                    ],
                  },
                ],
              },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر محاكاة رد الويب هوك.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/transcribe' && method === 'POST') {
    try {
      const { audioBase64, mimeType = 'audio/webm', provider = 'auto' } =
        (await request.json()) as {
          audioBase64?: string;
          mimeType?: string;
          provider?: VaultAiProvider | 'auto';
        };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return json({ error: 'ملف الصوت غير موجود.' }, 400);
      }

      const replaced = vaultSecrets.replacedEnvIds || [];
      const customVars = vaultSecrets.customVariables || [];
      const groqCandidates = resolveOrderedAiKeys(
        'groq',
        vaultSecrets.aiKeys,
        hints,
        replaced,
        customVars,
      );

      if (provider !== 'gemini' && groqCandidates.length > 0) {
        const audioBytes = base64ToBytes(audioBase64);
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('wav') ? 'wav' : 'webm';
        let lastErr = 'تعذر تحويل الصوت عبر Groq Whisper.';
        let lastStatus = 502;
        for (const { record, isVault } of groqCandidates) {
          const formData = new FormData();
          formData.append('file', new Blob([audioBytes], { type: mimeType }), `voice.${ext}`);
          formData.append('model', 'whisper-large-v3-turbo');

          const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
            method: 'POST',
            headers: { Authorization: `Bearer ${record.apiKey}` },
            body: formData,
          });
          const groqJson = (await groqRes.json()) as {
            text?: string;
            error?: { message?: string };
          };
          if (groqRes.ok) {
            updateAiKeyTelemetry(record.id, isVault, 'healthy');
            return json({
              text: (groqJson.text || '').trim(),
              engine: 'groq-whisper-large-v3-turbo',
            });
          }
          lastStatus = groqRes.status;
          lastErr = groqJson.error?.message || lastErr;
          updateAiKeyTelemetry(
            record.id,
            isVault,
            groqRes.status === 429 ? 'rate_limited' : 'error',
            lastErr,
          );
        }
        if (
          resolveOrderedAiKeys('gemini', vaultSecrets.aiKeys, hints, replaced, customVars).length === 0
        ) {
          return json(
            { error: lastErr, code: 'AI_KEY_REQUIRED', needKey: true, status: lastStatus },
            503,
          );
        }
      }

      const data = await runGeminiWithFailover(env, 'gemini-3.5-transcribe', {
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: audioBase64 } },
              {
                text: 'Transcribe this audio accurately in its original spoken language (Arabic or English). Return only the spoken text without any extra words.',
              },
            ],
          },
        ],
      });

      return json({
        text: extractGeminiText(data),
        engine: 'gemini-3.5-transcribe',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحويل الصوت إلى نص.';
      if (isAiKeyRequiredError(err)) {
        return json({ error: message, code: 'AI_KEY_REQUIRED', needKey: true }, 503);
      }
      return json({ error: message }, 500);
    }
  }

  if (pathname === '/api/tts' && method === 'POST') {
    try {
      const { text, voiceName = 'Kore' } = (await request.json()) as {
        text?: string;
        voiceName?: string;
      };

      if (!text || typeof text !== 'string' || !text.trim()) {
        return json({ error: 'النص المطلوب تحويله لصوت فارغ.' }, 400);
      }

      const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : 'Kore';
      const cleanText = text
        .replace(/```[\s\S]*?```/g, ' تفاصيل تقنية ')
        .replace(/[*_`#>]/g, '')
        .trim()
        .slice(0, 1800);

      const data = await runGeminiWithFailover(env, 'gemini-3.8-flash-lite-tts', {
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: { style: 'Clear, natural, warm assistant voice' },
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice },
            },
          },
        },
      });

      const base64Audio = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return json({ error: 'لم يتم إنشاء ملف صوتي من النموذج.' }, 502);
      }
      return json({ audioBase64: base64Audio, mimeType: 'audio/wav', voiceUsed: safeVoice });
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'تعذر توليد الصوت.' }, 500);
    }
  }

  if (pathname === '/api/image' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;

    try {
      const {
        prompt,
        aspectRatio = '1:1',
        style = 'Cinematic realistic',
        engine = 'flux',
      } = (await request.json()) as {
        prompt?: string;
        aspectRatio?: string;
        style?: string;
        engine?: 'flux' | 'svg';
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return json({ error: 'يرجى كتابة وصف الصورة المطلوبة.' }, 400);
      }

      const trimmedPrompt = prompt.trim().slice(0, 1000);
      const refinedPrompt = await refinePromptToEnglish(env, trimmedPrompt, style);

      if (engine === 'svg') {
        const { svgMarkup, imageDataUrl } = await generateSvgWithGemini(
          env,
          refinedPrompt,
          aspectRatio,
          style,
        );
        return json({
          imageDataUrl,
          svgMarkup,
          mimeType: 'image/svg+xml',
          engine: 'gemini-svg-free',
          refinedPrompt,
          fallbackUsed: false,
        });
      }

      const { width, height } = getDimensions(aspectRatio);
      const seed = Math.floor(Math.random() * 999999);
      const pollUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(
        refinedPrompt,
      )}?width=${width}&height=${height}&nologo=true&seed=${seed}`;

      try {
        const imgRes = await fetch(pollUrl);
        const contentType = imgRes.headers.get('content-type') || '';
        if (imgRes.ok && contentType.startsWith('image/')) {
          const buf = new Uint8Array(await imgRes.arrayBuffer());
          if (buf.byteLength > 1000) {
            return json({
              imageDataUrl: `data:${contentType};base64,${bytesToBase64(buf)}`,
              mimeType: contentType,
              engine: 'flux-free',
              refinedPrompt,
              fallbackUsed: false,
            });
          }
        }
      } catch {
        // Fallback to SVG below
      }

      const { svgMarkup, imageDataUrl } = await generateSvgWithGemini(
        env,
        refinedPrompt,
        aspectRatio,
        style,
      );
      return json({
        imageDataUrl,
        svgMarkup,
        mimeType: 'image/svg+xml',
        engine: 'gemini-svg-free',
        refinedPrompt,
        fallbackUsed: true,
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'حدث خطأ أثناء توليد الصورة.' },
        500,
      );
    }
  }

  if (pathname === '/api/webhooks/meta' && method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const verifyToken = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, hints).metaVerifyToken;
    if (mode === 'subscribe' && verifyToken && token === verifyToken) {
      return new Response(String(challenge || ''), { status: 200 });
    }
    return new Response(null, { status: 403 });
  }

  if (pathname === '/api/webhooks/meta' && method === 'POST') {
    try {
      const payload = (await request.json().catch(() => ({}))) as {
        entry?: Array<{
          changes?: Array<{
            value?: {
              messages?: Array<{ from?: string; text?: { body?: string } }>;
            };
          }>;
          messaging?: Array<{
            sender?: { id?: string };
            message?: { text?: string };
          }>;
        }>;
      };
      const eff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, hints);

      const waMsg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      const waText = waMsg?.text?.body;
      if (
        waMsg?.from &&
        waText &&
        eff.whatsappAccessToken &&
        eff.whatsappPhoneNumberId &&
        isValidMetaNumericId(eff.whatsappPhoneNumberId)
      ) {
        const dbs = getAllTrackedDatabases(env);
        const products = dbs.length > 0 ? await fetchProductsFromSupabase(dbs).catch(() => []) : [];
        const { reply } = await generateSmartCustomerReply({
          customerMessage: waText,
          channel: 'whatsapp',
          customerName: 'عميلنا الغالي',
          storeName: 'عيسى علي · Eissa Aly',
          currency: 'EGP',
          catalog: products.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            price: p.price,
            stock: p.stock,
            description: p.description,
          })),
          provider: 'auto',
          tone: 'egyptian_warm',
        });
        if (reply) {
          await fetch(
            `https://graph.facebook.com/v20.0/${eff.whatsappPhoneNumberId}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${eff.whatsappAccessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: waMsg.from,
                type: 'text',
                text: { body: reply },
              }),
            },
          );
        }
      }

      const fbEvent = payload?.entry?.[0]?.messaging?.[0];
      const fbSenderId = fbEvent?.sender?.id;
      const fbText = fbEvent?.message?.text;
      if (fbSenderId && fbText && eff.facebookPageAccessToken) {
        const dbs = getAllTrackedDatabases(env);
        const products = dbs.length > 0 ? await fetchProductsFromSupabase(dbs).catch(() => []) : [];
        const { reply } = await generateSmartCustomerReply({
          customerMessage: fbText,
          channel: 'facebook',
          customerName: 'عميلنا الغالي',
          storeName: 'عيسى علي · Eissa Aly',
          currency: 'EGP',
          catalog: products.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            price: p.price,
            stock: p.stock,
            description: p.description,
          })),
          provider: 'auto',
          tone: 'egyptian_warm',
        });
        if (reply) {
          await fetch('https://graph.facebook.com/v20.0/me/messages', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${eff.facebookPageAccessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              recipient: { id: fbSenderId },
              message: { text: reply },
            }),
          });
        }
      }
      return new Response(null, { status: 200 });
    } catch {
      return new Response(null, { status: 200 });
    }
  }

  return json({ error: 'Not Found' }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
