import {
  type CustomerReplyTone,
  type MetaChannelsConfig,
  type PublicAiKeyView,
  type PublicDatabaseView,
  type StoreInquiryRecord,
  type StoreOrderRecord,
  type StoreProductRecord,
  type VaultAiKeyRecord,
  type VaultAiProvider,
  type VaultCustomVariableRecord,
  type VaultDatabaseRecord,
  type VaultEnvHints,
  type VaultSecretsPayload,
  type VaultVariableCategory,
  applyBulkVaultImport,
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
  fetchProductsFromSupabase,
  getAllDatabasesOrdered,
  getMasterKeyMaterial,
  isValidMetaNumericId,
  pickWritableSupabaseDatabases,
  resolveEffectiveMetaChannels,
  resolveOrderedAiKeys,
  runChannelConnectionTests,
  sanitizeCustomVarName,
  sanitizeExtraFields,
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
const ADMIN_TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

let claimedAdminCredential: { saltHex: string; hashHex: string } | null = null;
let vaultSecrets: VaultSecretsPayload = { aiKeys: [], databases: [], replacedEnvIds: [] };
let envSupabaseStatus: VaultDatabaseRecord | null = null;

function getEnvHints(env: Env): VaultEnvHints {
  return {
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    GROQ_API_KEY: env.GROQ_API_KEY,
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
  };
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
  if (!isVault) return;
  vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k) =>
    k.id === id
      ? {
          ...k,
          usageCount: status === 'healthy' ? k.usageCount + 1 : k.usageCount,
          lastStatus: status,
          lastError: errorMsg,
          lastCheckedAt: Date.now(),
        }
      : k,
  );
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
  const adminPass = (env.ADMIN_PASSWORD || '').trim();
  const claimedHash = claimedAdminCredential?.hashHex || '';
  if (!rawSecret && !adminPass && !claimedHash) return null;
  const keyMaterial = await sha256Bytes(
    rawSecret || `eissa-aly-store-session:${adminPass || claimedHash}`,
  );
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

async function verifyAdminToken(token: string, env: Env): Promise<boolean> {
  if (!token) return false;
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

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const ok = await verifyAdminToken(token, env);
  if (!ok) {
    return json(
      { error: 'هذه الصلاحية متاحة للأدمن فقط. يرجى تسجيل دخول الأدمن.' },
      401,
    );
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
  );
  if (candidates.length === 0) {
    throw new Error('مفتاح GEMINI_API_KEY غير مضبوط في أسرار Cloudflare أو خزنة الأدمن.');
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
  throw lastError instanceof Error ? lastError : new Error('تعذر الاتصال بمفاتيح Gemini المتاحة.');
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
  const replaced = vaultSecrets.replacedEnvIds || [];
  const envAi = buildEnvAiCandidates(getEnvHints(env))
    .filter((k) => !replaced.includes(k.id))
    .map((k) => toPublicAiKeyView(k, 'env'));
  const vaultAi = vaultSecrets.aiKeys
    .slice()
    .sort((a, b) => a.priority - b.priority)
    .map((k) => toPublicAiKeyView(k, 'vault'));

  const trackedDbs = getAllTrackedDatabases(env);
  const databases: PublicDatabaseView[] = trackedDbs.map((db) =>
    toPublicDatabaseView(db, db.id === 'env_supabase' ? 'env' : 'vault'),
  );
  const activeTarget = pickWritableSupabaseDatabases(trackedDbs)[0] || null;

  return {
    aiKeys: [...vaultAi, ...envAi] as PublicAiKeyView[],
    databases,
    activeWriteTargetId: activeTarget?.id || null,
    orderedDatabaseIds: trackedDbs.map((d) => d.id),
    metaChannels: toPublicMetaChannelsView(vaultSecrets.metaChannels, getEnvHints(env)),
    customVariables: (vaultSecrets.customVariables || []).map(toPublicCustomVariableView),
    systemVariables: buildSystemEnvVariablesView(vaultSecrets, getEnvHints(env)),
  };
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const hints = getEnvHints(env);

  if (pathname === '/api/providers' && method === 'GET') {
    const replaced = vaultSecrets.replacedEnvIds || [];
    const hasGemini = resolveOrderedAiKeys('gemini', vaultSecrets.aiKeys, hints, replaced).length > 0;
    const hasGroq = resolveOrderedAiKeys('groq', vaultSecrets.aiKeys, hints, replaced).length > 0;
    const hasCustomAi =
      resolveOrderedAiKeys('openai_compatible', vaultSecrets.aiKeys, hints, replaced).length > 0;
    const hasSupabase = getAllTrackedDatabases(env).length > 0;

    const metaEff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, hints);

    return json({
      geminiConfigured: hasGemini,
      groqConfigured: hasGroq,
      openaiCompatibleConfigured: hasCustomAi,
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
          chat: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
          transcribe: 'whisper-large-v3-turbo',
        },
      },
    });
  }

  if (pathname === '/api/admin/status' && method === 'GET') {
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const envPass = (env.ADMIN_PASSWORD || '').trim();
    return json(
      {
        setupRequired: isAdminSetupRequired(env),
        envConfigured: Boolean(envPass),
        authenticated: await verifyAdminToken(token, env),
      },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }

  if (pathname === '/api/admin/claim' && method === 'POST') {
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
    const saltBytes = crypto.getRandomValues(new Uint8Array(16));
    const saltHex = bytesToHex(saltBytes);
    const hashHex = await pbkdf2HashHex(password, saltHex);
    claimedAdminCredential = { saltHex, hashHex };
    return json({ token: await issueAdminToken(env) }, 200, { 'Cache-Control': 'no-store' });
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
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
    return json({ token: await issueAdminToken(env) }, 200, { 'Cache-Control': 'no-store' });
  }

  // ===== Admin Encrypted Vault & Multi-AI / Multi-Supabase Routes =====
  if (pathname === '/api/admin/vault' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    return json(buildVaultPublicState(env));
  }

  if (pathname === '/api/admin/vault/export-encrypted' && method === 'GET') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const master = getMasterKeyMaterial(
        hints,
        (env.ADMIN_PASSWORD || claimedAdminCredential?.hashHex || '').trim(),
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
      const master = getMasterKeyMaterial(
        hints,
        (env.ADMIN_PASSWORD || claimedAdminCredential?.hashHex || '').trim(),
      );
      vaultSecrets = await decryptVaultPayload(encryptedBlob, master);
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

  if (pathname === '/api/admin/vault/export-bundle' && method === 'POST') {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    try {
      const { password } = (await request.json().catch(() => ({}))) as { password?: string };
      if (typeof password !== 'string' || !password || !(await verifyAdminPassword(password, env))) {
        return json(
          { error: 'يرجى إدخال كلمة مرور الأدمن الصحيحة لتأكيد تنزيل ملف التوكينات الكامل.' },
          401,
        );
      }
      const bundle = buildVaultFullExportBundle(vaultSecrets, hints);
      const master = getMasterKeyMaterial(
        hints,
        (env.ADMIN_PASSWORD || claimedAdminCredential?.hashHex || '').trim(),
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

  const aiKeyActionMatch = pathname.match(/^\/api\/admin\/vault\/ai-keys\/([^/]+)(\/test)?$/);
  if (aiKeyActionMatch) {
    const unauthorized = await requireAdmin(request, env);
    if (unauthorized) return unauthorized;
    const keyId = decodeURIComponent(aiKeyActionMatch[1]);
    const isTest = Boolean(aiKeyActionMatch[2]);

    if (isTest && method === 'POST') {
      const replaced = vaultSecrets.replacedEnvIds || [];
      const allKeys = [
        ...vaultSecrets.aiKeys.map((k) => ({ k, isVault: true })),
        ...buildEnvAiCandidates(hints)
          .filter((k) => !replaced.includes(k.id))
          .map((k) => ({ k, isVault: false })),
      ];
      const match = allKeys.find((item) => item.k.id === keyId);
      if (!match) return json({ error: 'المفتاح غير موجود.' }, 404);
      const check = await testAiKeyReachability(match.k);
      if (match.isVault) {
        vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k) =>
          k.id === keyId
            ? {
                ...k,
                lastStatus: check.status,
                lastError: check.ok ? undefined : check.message,
                lastCheckedAt: Date.now(),
              }
            : k,
        );
      }
      return json({
        ...buildVaultPublicState(env),
        testResult: {
          ok: check.ok,
          status: check.status,
          latencyMs: check.latencyMs,
          error: check.ok ? undefined : check.message,
        },
      });
    }

    if (!isTest && method === 'PATCH') {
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
        const idx = vaultSecrets.aiKeys.findIndex((k) => k.id === keyId);
        if (idx === -1 && !envMatch) {
          return json({ error: 'المفتاح غير موجود في الخزنة.' }, 404);
        }

        const prev = idx !== -1 ? vaultSecrets.aiKeys[idx] : envMatch!;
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
          (typeof model === 'string' && model.trim() !== (prev.model || ''));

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
          | { ok: boolean; status: string; latencyMs: number; error?: string }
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
          };
        }

        if (idx !== -1) {
          vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k, i) => (i === idx ? updated : k));
        } else {
          vaultSecrets.aiKeys = [...vaultSecrets.aiKeys, updated];
          const replaced = new Set(vaultSecrets.replacedEnvIds || []);
          replaced.add(keyId);
          vaultSecrets.replacedEnvIds = Array.from(replaced);
        }

        return json({ ...buildVaultPublicState(env), ...(testResult ? { testResult } : {}) });
      } catch (err) {
        return json(
          { error: err instanceof Error ? err.message : 'تعذر تعديل مفتاح الذكاء الاصطناعي.' },
          400,
        );
      }
    }

    if (!isTest && method === 'DELETE') {
      vaultSecrets.aiKeys = vaultSecrets.aiKeys.filter((k) => k.id !== keyId);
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
      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              diagnosis: { type: 'STRING' },
              fixSteps: { type: 'ARRAY', items: { type: 'STRING' } },
              generatedCode: { type: 'STRING' },
              codeLanguage: { type: 'STRING' },
              suggestedAction: { type: 'STRING' },
            },
          },
        },
      });
      const parsed = JSON.parse(extractGeminiText(data) || '{}') as {
        diagnosis?: string;
        fixSteps?: string[];
        generatedCode?: string;
        codeLanguage?: string;
        suggestedAction?: string;
      };
      return json({
        diagnosis: parsed.diagnosis || 'تم تحليل الحالة بنجاح.',
        fixSteps: Array.isArray(parsed.fixSteps) ? parsed.fixSteps : [],
        generatedCode: parsed.generatedCode || '',
        codeLanguage: parsed.codeLanguage || 'sql',
        suggestedAction: parsed.suggestedAction || 'run_sql',
        engine: 'gemini',
      });
    } catch {
      // Fallback to Groq below
    }

    const groqCandidates = resolveOrderedAiKeys(
      'groq',
      vaultSecrets.aiKeys,
      hints,
      vaultSecrets.replacedEnvIds || [],
    );
    for (const { record, isVault } of groqCandidates) {
      const out = await callOpenAiCompatibleChat(
        record.apiKey,
        'groq',
        record.model || 'llama-3.3-70b-versatile',
        [
          {
            role: 'system',
            content: `${systemPrompt}\nأعد JSON صالحاً فقط بدون markdown backticks.`,
          },
          { role: 'user', content: userPrompt },
        ],
      );
      if (out.ok && out.reply) {
        updateAiKeyTelemetry(record.id, isVault, 'healthy');
        try {
          const clean = out.reply
            .replace(/^```json\s*/i, '')
            .replace(/```$/i, '')
            .trim();
          const parsed = JSON.parse(clean) as {
            diagnosis?: string;
            fixSteps?: string[];
            generatedCode?: string;
            codeLanguage?: string;
            suggestedAction?: string;
          };
          return json({
            diagnosis: parsed.diagnosis || out.reply,
            fixSteps: Array.isArray(parsed.fixSteps) ? parsed.fixSteps : [],
            generatedCode: parsed.generatedCode || '',
            codeLanguage: parsed.codeLanguage || 'sql',
            suggestedAction: parsed.suggestedAction || 'run_sql',
            engine: 'groq',
          });
        } catch {
          return json({
            diagnosis: out.reply,
            fixSteps: [],
            generatedCode: '',
            codeLanguage: 'sql',
            suggestedAction: 'run_sql',
            engine: 'groq',
          });
        }
      }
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
      return json(buildVaultPublicState(env));
    }

    if (method === 'DELETE') {
      vaultSecrets.customVariables = (vaultSecrets.customVariables || []).filter(
        (v) => v.id !== varId,
      );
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
      const { messages, provider = 'gemini', model, systemPrompt, catalog = [] } =
        (await request.json()) as {
          messages?: ChatMessageInput[];
          provider?: VaultAiProvider;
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
          ? `\n\nكتالوج المتجر الحالي (${catalog.length} منتجات):\n` +
            catalog
              .slice(0, 40)
              .map(
                (p) =>
                  `- ${p.name} (${p.category}) | السعر: ${p.price} | المخزون: ${p.stock} | الوصف: ${p.description}`,
              )
              .join('\n')
          : '';

      const defaultSystem =
        (systemPrompt?.trim() ||
          'أنت المساعد الذكي لمتجر "عيسى علي · Eissa Aly". أسلوبك ذكي ومريح، بلهجة مصرية دافئة ومحبّة، ومليئة بروح التعاون والاهتمام الصادق، مع استخدام رموز تعبر عن الراحة والتعاون (🤍 🤝 🌿 ✨ ☕ 😊) بشكل لطيف ومتوازن.') +
        catalogContext;

      if (provider === 'groq' || provider === 'openai_compatible') {
        const candidates = resolveOrderedAiKeys(
          provider,
          vaultSecrets.aiKeys,
          hints,
          vaultSecrets.replacedEnvIds || [],
        );
        if (candidates.length === 0) {
          return json(
            {
              error:
                provider === 'groq'
                  ? 'لا يوجد مفتاح Groq مضاف حالياً. أضفه من لوحة الأدمن > المفاتيح وقواعد البيانات أو من أسرار Cloudflare.'
                  : 'لا يوجد مزود AI إضافي مضاف في خزنة الأدمن.',
              code: 'GROQ_KEY_MISSING',
            },
            400,
          );
        }

        let lastErr = 'تعذر الاتصال بمزود الذكاء الاصطناعي.';
        for (const { record, isVault } of candidates) {
          const targetModel =
            provider === 'groq'
              ? model === 'llama-3.1-8b-instant'
                ? 'llama-3.1-8b-instant'
                : record.model || 'llama-3.3-70b-versatile'
              : model || record.model || 'gpt-4o-mini';

          const out = await callOpenAiCompatibleChat(
            record.apiKey,
            provider === 'groq' ? 'groq' : record.baseUrl || '',
            targetModel,
            [
              { role: 'system', content: defaultSystem },
              ...trimmedMessages.map((m) => ({ role: m.role, content: m.text })),
            ],
          );

          if (out.ok && out.reply) {
            updateAiKeyTelemetry(record.id, isVault, 'healthy');
            return json({ reply: out.reply, providerUsed: provider, modelUsed: targetModel });
          }

          lastErr = out.error || lastErr;
          updateAiKeyTelemetry(
            record.id,
            isVault,
            out.status === 429 ? 'rate_limited' : 'error',
            lastErr,
          );
        }

        return json({ error: lastErr }, 502);
      }

      const geminiContents = trimmedMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: geminiContents,
        systemInstruction: { parts: [{ text: defaultSystem }] },
      });
      const reply = extractGeminiText(data);
      if (!reply) {
        return json({ error: 'لم يتم استلام رد نصي من Gemini.' }, 502);
      }
      return json({ reply, providerUsed: 'gemini', modelUsed: 'gemini-4-hydrogen' });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'حدث خطأ غير متوقع في المحادثة.' },
        500,
      );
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

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (mediaBase64 && mimeType) {
        parts.push({ inlineData: { mimeType, data: mediaBase64 } });
      }

      parts.push({
        text: `أنت خبير تنظيم وإدارة متاجر إلكترونية. حلّل الملف المرفق (${fileName}) واستخرج منه منتجات منظمة وجاهزة للعرض في المتجر باللغة العربية.
${textContent ? `\nمحتوى الملف النصي:\n${textContent.slice(0, 24000)}\n` : ''}
${prompt ? `\nملاحظة التاجر: ${prompt}\n` : ''}
العملة الافتراضية للمتجر: ${currency}.
أعد النتيجة بصيغة JSON مطابقة للمخطط:
- summary: ملخص واضح بالعربية لما تم فهمه من الملف أو الفيديو أو الصوت أو الصورة، مع توصيات تنظيمية مختصرة.
- products: مصفوفة بالمنتجات المستخرجة (على الأقل منتج واحد إذا كان الملف يصف منتجاً أو يحتوي كتالوج منتجات، وبحد أقصى 12 منتجاً). تأكد من وضع أسعار رقمية منطقية وفئات عربية واضحة مثل (إلكترونيات، أزياء، إكسسوارات، عطور ومنزل، عناية شخصية).`,
      });

      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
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
          },
        },
      });

      const parsed = JSON.parse(extractGeminiText(data) || '{}') as {
        summary?: string;
        products?: unknown[];
      };

      return json({
        summary: parsed.summary || 'تم تحليل الملف بنجاح.',
        products: Array.isArray(parsed.products) ? parsed.products : [],
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تحليل الملف المرفق.' },
        500,
      );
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
      const batch = frames.slice(0, 16);
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      for (const frame of batch) {
        const cleanB64 = stripDataUrlPrefix(frame.base64 || '');
        if (!cleanB64) continue;
        parts.push({ text: `Frame frameId="${frame.id}" index=${frame.index} time="${frame.timestampLabel}":` });
        parts.push({ inlineData: { mimeType: frame.mimeType || 'image/jpeg', data: cleanB64 } });
      }
      if (parts.length === 0) {
        return json({ error: 'لم يتم العثور على صور صالحة داخل لقطات الفيديو.' }, 400);
      }
      parts.push({ text: buildVideoCodesPrompt(batch, userNotes, currency) });

      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              results: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    frameId: { type: 'STRING' },
                    index: { type: 'INTEGER' },
                    timestampLabel: { type: 'STRING' },
                    hasProductCode: { type: 'BOOLEAN' },
                    codes: { type: 'ARRAY', items: { type: 'STRING' } },
                    productName: { type: 'STRING' },
                    category: { type: 'STRING' },
                    detectedPrice: { type: 'NUMBER' },
                    description: { type: 'STRING' },
                    codeLocation: { type: 'STRING' },
                    confidence: { type: 'STRING' },
                  },
                },
              },
            },
          },
        },
      });
      const parsed = JSON.parse(extractGeminiText(data) || '{}') as {
        results?: AnalyzedVideoFrameResult[];
      };
      return json({ results: Array.isArray(parsed.results) ? parsed.results : [] });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تحليل لقطات الفيديو.' },
        500,
      );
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
      const batch = images.slice(0, 12);
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      for (const img of batch) {
        const cleanB64 = stripDataUrlPrefix(img.base64 || '');
        if (!cleanB64) continue;
        parts.push({ text: `Photo imageId="${img.id}" fileName="${img.fileName}":` });
        parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: cleanB64 } });
      }
      if (parts.length === 0) {
        return json({ error: 'الصور المرفوعة غير صالحة.' }, 400);
      }
      parts.push({ text: buildImageCodesPrompt(batch, userNotes, currency) });

      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              results: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    imageId: { type: 'STRING' },
                    fileName: { type: 'STRING' },
                    codes: { type: 'ARRAY', items: { type: 'STRING' } },
                    productName: { type: 'STRING' },
                    category: { type: 'STRING' },
                    detectedPrice: { type: 'NUMBER' },
                    visualSignature: { type: 'STRING' },
                    description: { type: 'STRING' },
                    confidence: { type: 'STRING' },
                  },
                },
              },
            },
          },
        },
      });
      const parsed = JSON.parse(extractGeminiText(data) || '{}') as {
        results?: AnalyzedImageCodeResult[];
      };
      return json({ results: Array.isArray(parsed.results) ? parsed.results : [] });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر قراءة أكواد الصور المرفوعة.' },
        500,
      );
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
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      for (const vf of videoFrames.slice(0, 10)) {
        const clean = vf.base64 ? stripDataUrlPrefix(vf.base64) : '';
        if (clean) {
          parts.push({ text: `VideoFrame videoFrameId="${vf.id}" (${vf.timestampLabel})` });
          parts.push({ inlineData: { mimeType: vf.mimeType || 'image/jpeg', data: clean } });
        }
      }
      for (const img of uploadedImages.slice(0, 10)) {
        const clean = img.base64 ? stripDataUrlPrefix(img.base64) : '';
        if (clean) {
          parts.push({ text: `UploadedPhoto imageId="${img.id}" (${img.fileName})` });
          parts.push({ inlineData: { mimeType: img.mimeType || 'image/jpeg', data: clean } });
        }
      }
      parts.push({ text: buildMatchPrompt(videoFrames, uploadedImages, preMatches, userNotes) });

      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              summary: { type: 'STRING' },
              matches: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    videoFrameId: { type: 'STRING' },
                    imageId: { type: 'STRING' },
                    matchedCode: { type: 'STRING' },
                    matchType: { type: 'STRING' },
                    confidence: { type: 'STRING' },
                    reason: { type: 'STRING' },
                    suggestedName: { type: 'STRING' },
                    suggestedCategory: { type: 'STRING' },
                    suggestedPrice: { type: 'NUMBER' },
                    suggestedDescription: { type: 'STRING' },
                  },
                },
              },
              unmatchedImageIds: { type: 'ARRAY', items: { type: 'STRING' } },
              unmatchedVideoFrameIds: { type: 'ARRAY', items: { type: 'STRING' } },
            },
          },
        },
      });
      const parsed = JSON.parse(extractGeminiText(data) || '{}') as {
        summary?: string;
        matches?: VideoImageMatchItem[];
        unmatchedImageIds?: string[];
        unmatchedVideoFrameIds?: string[];
      };
      return json({
        summary: parsed.summary || 'اكتملت عملية المطابقة بين الفيديو والصور.',
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
        unmatchedImageIds: Array.isArray(parsed.unmatchedImageIds) ? parsed.unmatchedImageIds : [],
        unmatchedVideoFrameIds: Array.isArray(parsed.unmatchedVideoFrameIds)
          ? parsed.unmatchedVideoFrameIds
          : [],
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر مطابقة الصور مع الفيديو.' },
        500,
      );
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
            `ID="${p.id}" | الاسم: ${p.name} | التصنيف: ${p.category} | السعر: ${p.price} | الوصف: ${p.description}`,
        )
        .join('\n');

      const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: imageBase64 } },
              {
                text: `انظر بدقة إلى هذه الصورة وقارنها بقائمة المنتجات المتوفرة فعلياً في المتجر أدناه:
${catalogList}

قواعد صارمة للنتيجة:
1. أضف ID المنتج في matchedIds فقط إذا كان المنتج الموجود في الصورة يطابق أو يشبه بوضوح منتجاً من نفس النوع والفئة في القائمة.
2. إذا كانت الصورة لمنتج غير موجود في القائمة (مثل سيارة أو حذاء أو طعام بينما المتجر يبيع ساعات وسماعات وحقائب فقط)، فاجعل matchedIds فارغة [] وfound: false واكتب في analysis بوضوح: "هذا المنتج غير موجود في المتجر حالياً." ولا تخترع أي تطابق غير حقيقي.

أعد JSON فقط يحتوي على:
- found: true إذا وجد تطابق حقيقي، و false إذا لم يوجد.
- detectedItem: اسم موجز بالعربية لما يظهر في الصورة.
- analysis: نتيجة البحث بالعربية بوضوح.
- matchedIds: مصفوفة بمعرفات المنتجات المطابقة (IDs فقط، بحد أقصى 4، أو [] عند عدم التطابق).`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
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
        },
      });

      const parsed = JSON.parse(extractGeminiText(data) || '{}') as {
        found?: boolean;
        detectedItem?: string;
        analysis?: string;
        matchedIds?: string[];
      };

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
      });
    } catch (err) {
      return json(
        { error: err instanceof Error ? err.message : 'تعذر إجراء البحث بالصورة.' },
        500,
      );
    }
  }

  async function generateSmartCustomerReply(params: {
    customerMessage: string;
    channel: 'whatsapp' | 'facebook' | 'storefront';
    customerName: string;
    storeName: string;
    currency: string;
    catalog: CatalogSummaryItem[];
    provider: VaultAiProvider;
    tone?: CustomerReplyTone;
  }): Promise<{ reply: string; providerUsed: string }> {
    const catalogText =
      params.catalog.length > 0
        ? params.catalog
            .slice(0, 50)
            .map(
              (p) =>
                `- ${p.name} | التصنيف: ${p.category} | السعر: ${p.price} ${params.currency} | المتوفر: ${p.stock} قطعة | ${p.description}`,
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

    const tryProviders: VaultAiProvider[] =
      params.provider === 'groq'
        ? ['groq', 'gemini', 'openai_compatible']
        : params.provider === 'openai_compatible'
          ? ['openai_compatible', 'groq', 'gemini']
          : ['gemini', 'groq', 'openai_compatible'];

    let lastErr: unknown = null;
    for (const p of tryProviders) {
      if (p === 'groq' || p === 'openai_compatible') {
        const candidates = resolveOrderedAiKeys(
          p,
          vaultSecrets.aiKeys,
          hints,
          vaultSecrets.replacedEnvIds || [],
        );
        for (const { record, isVault } of candidates) {
          const modelName =
            p === 'groq'
              ? record.model || 'llama-3.3-70b-versatile'
              : record.model || 'gpt-4o-mini';
          const out = await callOpenAiCompatibleChat(
            record.apiKey,
            p === 'groq' ? 'groq' : record.baseUrl || '',
            modelName,
            [
              { role: 'system', content: systemInstruction },
              { role: 'user', content: params.customerMessage.trim() },
            ],
          );
          if (out.ok && out.reply) {
            updateAiKeyTelemetry(record.id, isVault, 'healthy');
            return { reply: out.reply, providerUsed: p };
          }
          lastErr = out.error;
          updateAiKeyTelemetry(
            record.id,
            isVault,
            out.status === 429 ? 'rate_limited' : 'error',
            out.error,
          );
        }
      } else {
        try {
          const data = await runGeminiWithFailover(env, 'gemini-4-hydrogen', {
            contents: [{ role: 'user', parts: [{ text: params.customerMessage.trim() }] }],
            systemInstruction: { parts: [{ text: systemInstruction }] },
          });
          const reply = extractGeminiText(data);
          if (reply) {
            return { reply, providerUsed: 'gemini' };
          }
        } catch (err) {
          lastErr = err;
        }
      }
    }

    throw lastErr instanceof Error
      ? lastErr
      : new Error(typeof lastErr === 'string' ? lastErr : 'تعذر صياغة رد خدمة العملاء.');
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
        provider = 'gemini',
        tone = 'egyptian_warm',
      } = (await request.json()) as {
        customerMessage?: string;
        channel?: 'whatsapp' | 'facebook' | 'storefront';
        customerName?: string;
        storeName?: string;
        currency?: string;
        catalog?: CatalogSummaryItem[];
        provider?: VaultAiProvider;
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
      return json(
        { error: err instanceof Error ? err.message : 'تعذر صياغة رد خدمة العملاء.' },
        500,
      );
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
        provider = 'gemini',
        tone = 'egyptian_warm',
      } = (await request.json()) as {
        channel?: 'whatsapp' | 'facebook';
        customerName?: string;
        customerMessage?: string;
        storeName?: string;
        currency?: string;
        catalog?: CatalogSummaryItem[];
        provider?: VaultAiProvider;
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
      return json(
        { error: err instanceof Error ? err.message : 'تعذر محاكاة رد الويب هوك.' },
        500,
      );
    }
  }

  if (pathname === '/api/transcribe' && method === 'POST') {
    try {
      const { audioBase64, mimeType = 'audio/webm', provider = 'gemini' } =
        (await request.json()) as {
          audioBase64?: string;
          mimeType?: string;
          provider?: VaultAiProvider;
        };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return json({ error: 'ملف الصوت غير موجود.' }, 400);
      }

      if (provider === 'groq') {
        const groqCandidates = resolveOrderedAiKeys(
          'groq',
          vaultSecrets.aiKeys,
          hints,
          vaultSecrets.replacedEnvIds || [],
        );
        if (groqCandidates.length > 0) {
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
            resolveOrderedAiKeys(
              'gemini',
              vaultSecrets.aiKeys,
              hints,
              vaultSecrets.replacedEnvIds || [],
            ).length === 0
          ) {
            return json({ error: lastErr }, lastStatus);
          }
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
      return json(
        { error: err instanceof Error ? err.message : 'تعذر تحويل الصوت إلى نص.' },
        500,
      );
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
          provider: 'gemini',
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
          provider: 'gemini',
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
