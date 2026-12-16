import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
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
} from './lib/vaultRuntime.ts';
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
} from './lib/mediaCodeMatching.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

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

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
let claimedAdminCredential: { salt: string; hashHex: string } | null = null;
let vaultSecrets: VaultSecretsPayload = {
  aiKeys: [],
  databases: [],
  replacedEnvIds: [],
  customVariables: [],
};
let envSupabaseStatus: VaultDatabaseRecord | null = null;

function getEnvHints(): VaultEnvHints {
  return {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    VAULT_MASTER_KEY: process.env.VAULT_MASTER_KEY,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    META_VERIFY_TOKEN: process.env.META_VERIFY_TOKEN,
    WHATSAPP_ACCESS_TOKEN: process.env.WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
    FACEBOOK_PAGE_ACCESS_TOKEN: process.env.FACEBOOK_PAGE_ACCESS_TOKEN,
    FACEBOOK_PAGE_ID: process.env.FACEBOOK_PAGE_ID,
  };
}

function getAllTrackedDatabases(): VaultDatabaseRecord[] {
  const replaced = vaultSecrets.replacedEnvIds || [];
  const envDb = replaced.includes('env_supabase')
    ? null
    : envSupabaseStatus || buildEnvSupabaseCandidate(getEnvHints());
  const all = envDb ? [envDb, ...vaultSecrets.databases] : [...vaultSecrets.databases];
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

function createGeminiClient(apiKey: string, beta = false): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    ...(beta ? { apiVersion: 'v1beta' } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isFailoverStatusError(err: unknown): { isQuota: boolean; message: string } {
  const message = err instanceof Error ? err.message : String(err);
  const isQuota = /429|quota|rate.?limit|resource.?exhausted/i.test(message);
  return { isQuota, message };
}

async function runGeminiWithFailover<T>(
  fn: (client: GoogleGenAI) => Promise<T>,
  beta = false,
): Promise<T> {
  const candidates = resolveOrderedAiKeys(
    'gemini',
    vaultSecrets.aiKeys,
    getEnvHints(),
    vaultSecrets.replacedEnvIds || [],
  );
  if (candidates.length === 0) {
    throw new Error('مفتاح GEMINI_API_KEY غير مضبوط في Secrets أو خزنة الأدمن.');
  }
  let lastError: unknown;
  for (const { record, isVault } of candidates) {
    try {
      const client = createGeminiClient(record.apiKey, beta);
      const result = await fn(client);
      updateAiKeyTelemetry(record.id, isVault, 'healthy');
      return result;
    } catch (err) {
      lastError = err;
      const { isQuota, message } = isFailoverStatusError(err);
      updateAiKeyTelemetry(record.id, isVault, isQuota ? 'rate_limited' : 'error', message);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('تعذر الاتصال بمفاتيح Gemini المتاحة.');
}

function scryptHash(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, salt, 64);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAdminSetupRequired(): boolean {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  return !envPass && !claimedAdminCredential;
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPass) {
    return timingSafeEqualStr(candidate, envPass);
  }
  if (!claimedAdminCredential) return false;
  const candidateHash = scryptHash(candidate, claimedAdminCredential.salt);
  const storedHash = Buffer.from(claimedAdminCredential.hashHex, 'hex');
  if (candidateHash.length !== storedHash.length) return false;
  return crypto.timingSafeEqual(candidateHash, storedHash);
}

function issueAdminToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ role: 'admin', exp: Date.now() + ADMIN_TOKEN_TTL_MS }),
    'utf-8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !verifyAdminToken(token)) {
    return res.status(401).json({ error: 'هذه الصلاحية متاحة للأدمن فقط. يرجى تسجيل دخول الأدمن.' });
  }
  next();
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

async function refinePromptToEnglish(prompt: string, style: string): Promise<string> {
  try {
    const response = await runGeminiWithFailover((client) =>
      client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Convert this image generation request into a single concise, vivid English visual prompt suitable for an image generator. Include the requested style (${style}). Output ONLY the English prompt with no quotes or explanation.\n\nRequest: ${prompt}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      }),
    );
    const text = response.text?.trim();
    if (text && text.length > 3) {
      return text;
    }
  } catch {
    // Fallback to raw prompt
  }
  return `${prompt}, ${style} style, detailed composition`;
}

async function generateSvgWithGemini(
  prompt: string,
  aspectRatio: string,
  style: string,
): Promise<{ svgMarkup: string; imageDataUrl: string }> {
  const { width, height } = getDimensions(aspectRatio);

  const response = await runGeminiWithFailover((client) =>
    client.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Create a rich, expressive, museum-quality vector illustration in pure SVG for: "${prompt}".
Style direction: ${style}.
Requirements:
- Exact root tag: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
- Use <defs> with multi-stop linearGradient and radialGradient backgrounds, layered foreground/midground/background silhouettes, subtle atmospheric lighting, and crisp geometric/organic paths.
- Include rich visual detail (at least 18-30 meaningful SVG elements). Do not include any <script> tags or external URLs.
- Return ONLY the raw SVG markup starting with <svg and ending with </svg>.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    }),
  );

  const svgMarkup = sanitizeSvg(response.text || '');
  const base64Svg = Buffer.from(svgMarkup, 'utf-8').toString('base64');
  return {
    svgMarkup,
    imageDataUrl: `data:image/svg+xml;base64,${base64Svg}`,
  };
}

async function callGroqChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  model = 'llama-3.3-70b-versatile',
): Promise<string> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    throw new Error(
      'مفتاح GROQ_API_KEY غير مضاف بعد في إعدادات الأسرار (Settings > Secrets).',
    );
  }

  const groqResponse = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${groqKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.6,
      max_tokens: 2048,
    }),
  });

  const groqData = (await groqResponse.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (!groqResponse.ok) {
    throw new Error(groqData.error?.message || 'حدث خطأ أثناء الاتصال بخدمة Groq.');
  }

  const reply = groqData.choices?.[0]?.message?.content?.trim();
  if (!reply) {
    throw new Error('لم يتم استلام رد من Groq.');
  }
  return reply;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '45mb' }));

  app.get('/api/providers', (_req: Request, res: Response) => {
    const env = getEnvHints();
    const replaced = vaultSecrets.replacedEnvIds || [];
    const geminiKeys = resolveOrderedAiKeys('gemini', vaultSecrets.aiKeys, env, replaced);
    const groqKeys = resolveOrderedAiKeys('groq', vaultSecrets.aiKeys, env, replaced);
    const customKeys = resolveOrderedAiKeys('openai_compatible', vaultSecrets.aiKeys, env, replaced);
    const dbs = getAllTrackedDatabases();

    const metaEff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, env);

    res.json({
      geminiConfigured: geminiKeys.length > 0,
      groqConfigured: groqKeys.length > 0,
      openaiCompatibleConfigured: customKeys.length > 0,
      supabaseConfigured: dbs.length > 0,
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
  });

  // Admin Auth Routes (server-side verification only)
  app.get('/api/admin/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    res.json({
      setupRequired: isAdminSetupRequired(),
      authenticated: Boolean(token && verifyAdminToken(token)),
    });
  });

  app.post('/api/admin/claim', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isAdminSetupRequired()) {
      return res.status(409).json({
        error: 'تم تعيين كلمة مرور الأدمن مسبقاً. يرجى تسجيل الدخول.',
      });
    }
    const { password } = req.body as { password?: string };
    if (typeof password !== 'string' || password.trim().length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'يجب أن تكون كلمة مرور الأدمن 6 أحرف على الأقل.' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hashHex = scryptHash(password, salt).toString('hex');
    claimedAdminCredential = { salt, hashHex };
    return res.json({ token: issueAdminToken() });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (isAdminSetupRequired()) {
      return res.status(400).json({
        error: 'يرجى تعيين كلمة مرور الأدمن أولاً.',
        setupRequired: true,
      });
    }
    const { password } = req.body as { password?: string };
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'يرجى إدخال كلمة مرور الأدمن.' });
    }
    if (!verifyAdminPassword(password)) {
      return res.status(401).json({ error: 'كلمة مرور الأدمن غير صحيحة.' });
    }
    return res.json({ token: issueAdminToken() });
  });

  function buildVaultPublicState() {
    const env = getEnvHints();
    const replaced = vaultSecrets.replacedEnvIds || [];
    const envAi = buildEnvAiCandidates(env)
      .filter((k) => !replaced.includes(k.id))
      .map((k) => toPublicAiKeyView(k, 'env'));
    const vaultAi = [...vaultSecrets.aiKeys]
      .sort((a, b) => a.priority - b.priority)
      .map((k) => toPublicAiKeyView(k, 'vault'));

    const tracked = getAllTrackedDatabases();
    const dbs: PublicDatabaseView[] = tracked.map((d) =>
      toPublicDatabaseView(d, d.id === 'env_supabase' ? 'env' : 'vault'),
    );
    const writable = pickWritableSupabaseDatabases(tracked);

    return {
      aiKeys: [...vaultAi, ...envAi] as PublicAiKeyView[],
      databases: dbs,
      activeWriteTargetId: writable[0]?.id || null,
      orderedDatabaseIds: tracked.map((d) => d.id),
      metaChannels: toPublicMetaChannelsView(vaultSecrets.metaChannels, env),
      customVariables: (vaultSecrets.customVariables || []).map(toPublicCustomVariableView),
      systemVariables: buildSystemEnvVariablesView(vaultSecrets, env),
    };
  }

  // Admin Encrypted Vault & Multi-Database Management Routes
  app.get('/api/admin/vault', requireAdmin, (_req: Request, res: Response) => {
    res.json(buildVaultPublicState());
  });

  app.get('/api/admin/vault/export-encrypted', requireAdmin, async (_req: Request, res: Response) => {
    try {
      const master = getMasterKeyMaterial(getEnvHints(), SESSION_SECRET);
      const encryptedBlob = await encryptVaultPayload(vaultSecrets, master);
      res.json({ encryptedBlob });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تشفير الخزنة.',
      });
    }
  });

  app.post('/api/admin/vault/import-encrypted', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { encryptedBlob } = req.body as { encryptedBlob?: string };
      if (!encryptedBlob || typeof encryptedBlob !== 'string') {
        return res.status(400).json({ error: 'بيانات الخزنة غير صالحة.' });
      }
      const master = getMasterKeyMaterial(getEnvHints(), SESSION_SECRET);
      const decrypted = await decryptVaultPayload(encryptedBlob, master);
      vaultSecrets = decrypted;
      return res.json(buildVaultPublicState());
    } catch {
      return res.status(400).json({ error: 'تعذر فك تشفير بيانات الخزنة المحفوظة.' });
    }
  });

  app.get('/api/admin/vault/export-env', requireAdmin, (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const bundle = buildVaultFullExportBundle(vaultSecrets, getEnvHints());
      return res.json({
        exportedAt: bundle.exportedAt,
        stats: bundle.stats,
        envText: bundle.envText,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تجهيز ملف المتغيرات.',
      });
    }
  });

  app.post('/api/admin/vault/export-bundle', requireAdmin, async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const { password } = req.body as { password?: string };
      if (typeof password !== 'string' || !password || !verifyAdminPassword(password)) {
        return res.status(401).json({
          error: 'يرجى إدخال كلمة مرور الأدمن الصحيحة لتأكيد تنزيل ملف التوكينات الكامل.',
        });
      }
      const bundle = buildVaultFullExportBundle(vaultSecrets, getEnvHints());
      const master = getMasterKeyMaterial(getEnvHints(), SESSION_SECRET);
      const encryptedBlob = await encryptVaultPayload(vaultSecrets, master);
      return res.json({ ...bundle, encryptedBlob });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر تجهيز ملف التوكينات الكامل.',
      });
    }
  });

  app.post('/api/admin/vault/bulk-import', requireAdmin, (req: Request, res: Response) => {
    try {
      const { entries, jsonBundle } = req.body as {
        entries?: Array<{ key: string; value: string; label?: string; category?: VaultVariableCategory; notes?: string }>;
        jsonBundle?: Partial<VaultSecretsPayload> | null;
      };
      const result = applyBulkVaultImport(vaultSecrets, { entries, jsonBundle });
      if (result.importedCount === 0) {
        return res.status(400).json({
          error: 'لم يتم العثور على مفاتيح أو متغيرات صالحة للاستيراد.',
        });
      }
      vaultSecrets = result.nextVault;
      return res.json({
        ...buildVaultPublicState(),
        importedCount: result.importedCount,
        summary: result.summary,
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر استيراد التوكينات والمتغيرات.',
      });
    }
  });

  app.post('/api/admin/vault/ai-keys', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { label, provider, apiKey, baseUrl, model, priority, extraFields } = req.body as {
        label?: string;
        provider?: VaultAiProvider;
        apiKey?: string;
        baseUrl?: string;
        model?: string;
        priority?: number;
        extraFields?: unknown;
      };

      if (!provider || !['gemini', 'groq', 'openai_compatible'].includes(provider)) {
        return res.status(400).json({ error: 'نوع مزود الذكاء الاصطناعي غير صالح.' });
      }
      if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 8) {
        return res.status(400).json({ error: 'يرجى إدخال مفتاح API صحيح.' });
      }
      let cleanBaseUrl: string | undefined;
      if (provider === 'openai_compatible') {
        cleanBaseUrl = validateCustomAiBaseUrl(baseUrl || '');
      }

      const defaultModel =
        provider === 'gemini'
          ? 'gemini-4-hydrogen'
          : provider === 'groq'
            ? 'llama-3.3-70b-versatile'
            : (model || 'gpt-4o-mini').trim();

      const rec: VaultAiKeyRecord = {
        id: createVaultId('key'),
        label: (label || `مفتاح ${provider}`).trim().slice(0, 80),
        provider,
        apiKey: apiKey.trim(),
        baseUrl: cleanBaseUrl,
        model: (model || defaultModel).trim().slice(0, 80),
        priority: Math.max(1, Math.min(999, Math.floor(Number(priority) || vaultSecrets.aiKeys.length + 1))),
        enabled: true,
        usageCount: 0,
        lastStatus: 'untested',
        extraFields: sanitizeExtraFields(extraFields),
      };

      const check = await testAiKeyReachability(rec);
      rec.lastStatus = check.status;
      rec.lastCheckedAt = Date.now();
      if (!check.ok) rec.lastError = check.message;

      vaultSecrets.aiKeys.push(rec);
      return res.json({
        ...buildVaultPublicState(),
        addedId: rec.id,
        testResult: {
          ok: check.ok,
          status: check.status,
          latencyMs: check.latencyMs,
          error: check.ok ? undefined : check.message,
        },
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إضافة مفتاح الذكاء الاصطناعي.',
      });
    }
  });

  app.patch('/api/admin/vault/ai-keys/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const { enabled, priority, label, model, apiKey, baseUrl, provider, extraFields } = req.body as {
        enabled?: boolean;
        priority?: number;
        label?: string;
        model?: string;
        apiKey?: string;
        baseUrl?: string;
        provider?: VaultAiProvider;
        extraFields?: unknown;
      };

      const envMatch = buildEnvAiCandidates(getEnvHints()).find((k) => k.id === id);
      const idx = vaultSecrets.aiKeys.findIndex((k) => k.id === id);

      if (idx === -1 && !envMatch) {
        return res.status(404).json({ error: 'المفتاح غير موجود في الخزنة.' });
      }

      const prev = idx !== -1 ? vaultSecrets.aiKeys[idx] : envMatch!;
      const nextProvider =
        provider && ['gemini', 'groq', 'openai_compatible'].includes(provider)
          ? provider
          : prev.provider;

      const trimmedNewKey = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (trimmedNewKey && trimmedNewKey.length < 8) {
        return res.status(400).json({ error: 'صيغة مفتاح API الجديدة غير صالحة.' });
      }

      let nextBaseUrl = prev.baseUrl;
      if (nextProvider === 'openai_compatible') {
        if (typeof baseUrl === 'string' && baseUrl.trim()) {
          nextBaseUrl = validateCustomAiBaseUrl(baseUrl);
        } else if (!nextBaseUrl) {
          return res.status(400).json({ error: 'يرجى إدخال رابط Base URL بصيغة https://' });
        }
      } else {
        nextBaseUrl = undefined;
      }

      const secretChanged =
        Boolean(trimmedNewKey) ||
        nextBaseUrl !== prev.baseUrl ||
        nextProvider !== prev.provider ||
        (typeof model === 'string' && model.trim() && model.trim() !== prev.model);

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
        id: idx !== -1 ? prev.id : createVaultId('key'),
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
        model: typeof model === 'string' && model.trim() ? model.trim().slice(0, 80) : prev.model,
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
        vaultSecrets.aiKeys[idx] = updated;
      } else {
        vaultSecrets.aiKeys.push(updated);
        const replaced = new Set(vaultSecrets.replacedEnvIds || []);
        replaced.add(id);
        vaultSecrets.replacedEnvIds = Array.from(replaced);
      }

      return res.json({ ...buildVaultPublicState(), ...(testResult ? { testResult } : {}) });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر تعديل مفتاح الذكاء الاصطناعي.',
      });
    }
  });

  app.delete('/api/admin/vault/ai-keys/:id', requireAdmin, (req: Request, res: Response) => {
    vaultSecrets.aiKeys = vaultSecrets.aiKeys.filter((k) => k.id !== req.params.id);
    return res.json(buildVaultPublicState());
  });

  app.post('/api/admin/vault/ai-keys/:id/test', requireAdmin, async (req: Request, res: Response) => {
    const env = getEnvHints();
    const replaced = vaultSecrets.replacedEnvIds || [];
    const all = [
      ...vaultSecrets.aiKeys.map((record) => ({ record, isVault: true })),
      ...buildEnvAiCandidates(env)
        .filter((k) => !replaced.includes(k.id))
        .map((record) => ({ record, isVault: false })),
    ];
    const target = all.find((x) => x.record.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'المفتاح غير موجود.' });
    }
    const check = await testAiKeyReachability(target.record);
    if (target.isVault) {
      vaultSecrets.aiKeys = vaultSecrets.aiKeys.map((k) =>
        k.id === target.record.id
          ? {
              ...k,
              lastStatus: check.status,
              lastError: check.ok ? undefined : check.message,
              lastCheckedAt: Date.now(),
            }
          : k,
      );
    }
    return res.json({
      ...buildVaultPublicState(),
      testResult: {
        ok: check.ok,
        status: check.status,
        latencyMs: check.latencyMs,
        error: check.ok ? undefined : check.message,
      },
    });
  });

  app.post('/api/admin/vault/databases', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { label, projectUrl, apiKey, capacityLimitMb, priority, autoFailover = true } = req.body as {
        label?: string;
        projectUrl?: string;
        apiKey?: string;
        capacityLimitMb?: number;
        priority?: number;
        autoFailover?: boolean;
      };
      const cleanUrl = validateSupabaseUrl(projectUrl || '');
      if (!apiKey || typeof apiKey !== 'string' || apiKey.trim().length < 12) {
        return res.status(400).json({ error: 'يرجى إدخال مفتاح Supabase (sb_secret_ أو service_role) بشكل صحيح.' });
      }
      const draft: VaultDatabaseRecord = {
        id: createVaultId('supa'),
        label: (label || `Supabase ${vaultSecrets.databases.length + 1}`).trim().slice(0, 80),
        engine: 'supabase',
        projectUrl: cleanUrl,
        apiKey: apiKey.trim(),
        capacityLimitMb: Math.max(10, Math.min(50000, Number(capacityLimitMb) || 500)),
        usedBytes: 0,
        recordCount: 0,
        reachable: null,
        tablesReady: null,
        latencyMs: null,
        status: 'untested',
        priority: Math.max(1, Math.min(999, Math.floor(Number(priority) || vaultSecrets.databases.length + 1))),
        autoFailover: Boolean(autoFailover),
      };
      const checked = await checkSupabaseDatabase(draft);
      vaultSecrets.databases.push(checked);
      return res.json({
        ...buildVaultPublicState(),
        addedId: checked.id,
      });
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إضافة قاعدة بيانات Supabase.',
      });
    }
  });

  app.patch('/api/admin/vault/databases/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
      const id = req.params.id;
      const { label, priority, capacityLimitMb, autoFailover, projectUrl, apiKey } = req.body as {
        label?: string;
        priority?: number;
        capacityLimitMb?: number;
        autoFailover?: boolean;
        projectUrl?: string;
        apiKey?: string;
      };

      const envDb = envSupabaseStatus || buildEnvSupabaseCandidate(getEnvHints());
      const idx = vaultSecrets.databases.findIndex((d) => d.id === id);
      if (idx === -1 && !(id === 'env_supabase' && envDb)) {
        return res.status(404).json({ error: 'قاعدة البيانات غير موجودة في الخزنة.' });
      }

      const prev = idx !== -1 ? vaultSecrets.databases[idx] : envDb!;
      const nextUrl =
        typeof projectUrl === 'string' && projectUrl.trim()
          ? validateSupabaseUrl(projectUrl)
          : prev.projectUrl;

      const trimmedNewKey = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (trimmedNewKey && trimmedNewKey.length < 12) {
        return res.status(400).json({ error: 'مفتاح Supabase الجديد قصير جداً أو غير صالح.' });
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
            ? Math.max(10, Math.min(50000, capacityLimitMb))
            : prev.capacityLimitMb,
        autoFailover: typeof autoFailover === 'boolean' ? autoFailover : prev.autoFailover,
      };

      if (connChanged) {
        updated = await checkSupabaseDatabase(updated);
      }

      if (idx !== -1) {
        vaultSecrets.databases[idx] = updated;
      } else {
        vaultSecrets.databases.push(updated);
        const replaced = new Set(vaultSecrets.replacedEnvIds || []);
        replaced.add('env_supabase');
        vaultSecrets.replacedEnvIds = Array.from(replaced);
      }

      return res.json(buildVaultPublicState());
    } catch (err) {
      return res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر تعديل بيانات قاعدة البيانات.',
      });
    }
  });

  app.delete('/api/admin/vault/databases/:id', requireAdmin, (req: Request, res: Response) => {
    vaultSecrets.databases = vaultSecrets.databases.filter((d) => d.id !== req.params.id);
    return res.json(buildVaultPublicState());
  });

  app.post('/api/admin/vault/databases/:id/check', requireAdmin, async (req: Request, res: Response) => {
    const target = getAllTrackedDatabases().find((d) => d.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'قاعدة البيانات غير موجودة.' });
    }
    const checked = await checkSupabaseDatabase(target);
    persistUpdatedDbRecord(checked);
    return res.json(buildVaultPublicState());
  });

  // AI Error Specialist & Code Auto-Generator (Admin Only)
  app.post('/api/admin/vault/ai-diagnose', requireAdmin, async (req: Request, res: Response) => {
    const {
      errorText = '',
      taskPrompt = '',
      contextType = 'general',
      targetLabel = '',
    } = req.body as {
      errorText?: string;
      taskPrompt?: string;
      contextType?: 'supabase' | 'ai_key' | 'general';
      targetLabel?: string;
    };

    if (!errorText.trim() && !taskPrompt.trim()) {
      return res.status(400).json({ error: 'يرجى كتابة الخطأ أو وصف الكود المطلوب إنشاؤه.' });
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

    // Try Gemini first
    try {
      const response = await runGeminiWithFailover((client) =>
        client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: userPrompt,
          config: {
            systemInstruction: systemPrompt,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                diagnosis: { type: Type.STRING },
                fixSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
                generatedCode: { type: Type.STRING },
                codeLanguage: { type: Type.STRING },
                suggestedAction: { type: Type.STRING },
              },
            },
          },
        }),
      );
      const parsed = JSON.parse((response.text || '{}').trim()) as {
        diagnosis?: string;
        fixSteps?: string[];
        generatedCode?: string;
        codeLanguage?: string;
        suggestedAction?: string;
      };
      return res.json({
        diagnosis: parsed.diagnosis || 'تم تحليل الحالة بنجاح.',
        fixSteps: Array.isArray(parsed.fixSteps) ? parsed.fixSteps : [],
        generatedCode: parsed.generatedCode || '',
        codeLanguage: parsed.codeLanguage || 'sql',
        suggestedAction: parsed.suggestedAction || 'run_sql',
        engine: 'gemini',
      });
    } catch {
      // Try Groq fallback if Gemini unavailable
    }

    const groqCandidates = resolveOrderedAiKeys(
      'groq',
      vaultSecrets.aiKeys,
      getEnvHints(),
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
          return res.json({
            diagnosis: parsed.diagnosis || out.reply,
            fixSteps: Array.isArray(parsed.fixSteps) ? parsed.fixSteps : [],
            generatedCode: parsed.generatedCode || '',
            codeLanguage: parsed.codeLanguage || 'sql',
            suggestedAction: parsed.suggestedAction || 'run_sql',
            engine: 'groq',
          });
        } catch {
          return res.json({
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

    // Deterministic built-in fallback if all AI keys fail or aren't ready
    const lowerErr = `${errorText} ${taskPrompt}`.toLowerCase();
    if (lowerErr.includes('42501') || lowerErr.includes('grant') || lowerErr.includes('403')) {
      return res.json({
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

    return res.json({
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
  });

  // ===== Custom Variables & Tokens with Extra Fields (Admin Only) =====
  app.post('/api/admin/vault/variables', requireAdmin, (req: Request, res: Response) => {
    const {
      name,
      label,
      category = 'token',
      value,
      isSecret = true,
      notes = '',
      extraFields = [],
    } = req.body as {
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
      return res.status(400).json({ error: 'يرجى إدخال اسم متغير أو توكن صحيح (حروف أو أرقام أو _).' });
    }
    const cleanValue = typeof value === 'string' ? value.trim().slice(0, 2048) : '';
    if (!cleanValue) {
      return res.status(400).json({ error: 'يرجى إدخال قيمة المتغير أو التوكين.' });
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
    return res.json({ ...buildVaultPublicState(), addedId: rec.id });
  });

  app.patch('/api/admin/vault/variables/:id', requireAdmin, (req: Request, res: Response) => {
    const id = req.params.id;
    const list = vaultSecrets.customVariables || [];
    const idx = list.findIndex((v) => v.id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'المتغير غير موجود في الخزنة.' });
    }
    const prev = list[idx];
    const { name, label, category, value, isSecret, notes, extraFields } = req.body as {
      name?: string;
      label?: string;
      category?: VaultVariableCategory;
      value?: string;
      isSecret?: boolean;
      notes?: string;
      extraFields?: unknown;
    };

    const cleanName = typeof name === 'string' && name.trim() ? sanitizeCustomVarName(name) : prev.name;
    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ error: 'اسم المتغير غير صالح.' });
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
    return res.json(buildVaultPublicState());
  });

  app.delete('/api/admin/vault/variables/:id', requireAdmin, (req: Request, res: Response) => {
    vaultSecrets.customVariables = (vaultSecrets.customVariables || []).filter(
      (v) => v.id !== req.params.id,
    );
    return res.json(buildVaultPublicState());
  });

  // ===== Meta (WhatsApp & Facebook) Encrypted Channel Settings & Live Testers (Admin Only) =====
  app.get('/api/admin/vault/meta-channels', requireAdmin, (_req: Request, res: Response) => {
    return res.json(toPublicMetaChannelsView(vaultSecrets.metaChannels, getEnvHints()));
  });

  app.post('/api/admin/vault/meta-channels', requireAdmin, (req: Request, res: Response) => {
    const {
      metaVerifyToken,
      whatsappAccessToken,
      whatsappPhoneNumberId,
      facebookPageAccessToken,
      facebookPageId,
    } = req.body as MetaChannelsConfig;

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
        return res.status(400).json({ error: 'معرّف رقم واتساب (Phone Number ID) يجب أن يكون أرقاماً فقط.' });
      }
      if (cleanId) current.whatsappPhoneNumberId = cleanId;
    }
    if (typeof facebookPageAccessToken === 'string' && facebookPageAccessToken.trim()) {
      current.facebookPageAccessToken = facebookPageAccessToken.trim().slice(0, 512);
    }
    if (typeof facebookPageId === 'string') {
      const cleanPageId = facebookPageId.trim();
      if (cleanPageId && !isValidMetaNumericId(cleanPageId)) {
        return res.status(400).json({ error: 'معرّف صفحة فيسبوك (Page ID) يجب أن يكون أرقاماً فقط.' });
      }
      if (cleanPageId) current.facebookPageId = cleanPageId;
    }

    vaultSecrets.metaChannels = current;
    return res.json(toPublicMetaChannelsView(vaultSecrets.metaChannels, getEnvHints()));
  });

  app.post('/api/admin/channels/test', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { whatsappNumber, facebookPageUrl, messengerHandle } = req.body as {
        whatsappNumber?: string;
        facebookPageUrl?: string;
        messengerHandle?: string;
      };
      const result = await runChannelConnectionTests({
        vaultMeta: vaultSecrets.metaChannels,
        env: getEnvHints(),
        whatsappNumber,
        facebookPageUrl,
        messengerHandle,
      });
      return res.json({
        ...result,
        channelTokens: toPublicMetaChannelsView(vaultSecrets.metaChannels, getEnvHints()),
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر اختبار اتصالات واتساب وفيسبوك.',
      });
    }
  });

  app.post('/api/admin/channels/send-test-whatsapp', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { toPhone, messageText, storeName = 'عيسى علي · Eissa Aly' } = req.body as {
        toPhone?: string;
        messageText?: string;
        storeName?: string;
      };
      const digits = (toPhone || '').replace(/[^\d]/g, '');
      if (digits.length < 9 || digits.length > 15) {
        return res.status(400).json({ error: 'يرجى إدخال رقم واتساب دولي صحيح للتجربة (مثال: 201012345678).' });
      }

      const bodyText =
        (messageText || '').trim() ||
        `أهلاً بيك يا فندم ومنورنا في ${storeName} 🤍✨ دي رسالة تجربة علشان نطمن إن اتصال الواتساب شغال معاك بكل راحة وتعاون 🤝🌿 تحت أمرك في أي وقت 😊`;

      const eff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, getEnvHints());
      if (!eff.whatsappAccessToken || !eff.whatsappPhoneNumberId) {
        return res.json({
          sentViaCloudApi: false,
          fallbackLink: `https://wa.me/${digits}?text=${encodeURIComponent(bodyText)}`,
          message:
            'الربط الآلي Cloud API غير مضبوط بعد؛ جهزنا لك رابط واتساب مباشر لإرسال الرسالة التجريبية بضغطة واحدة.',
        });
      }
      if (!isValidMetaNumericId(eff.whatsappPhoneNumberId)) {
        return res.status(400).json({ error: 'معرّف رقم الهاتف (Phone Number ID) غير صالح.' });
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
        return res.status(400).json({
          error: `رفض واتساب Cloud API الإرسال (${apiRes.status}): ${apiJson.error?.message || 'تأكد من التوكن وصلاحية الرقم.'}`,
        });
      }

      return res.json({
        sentViaCloudApi: true,
        messageId: apiJson.messages?.[0]?.id || '',
        message: 'تم إرسال رسالة التجربة عبر WhatsApp Cloud API بنجاح! 🎉🤝',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر إرسال رسالة التجربة.',
      });
    }
  });

  app.get('/api/store/supabase-health', async (_req: Request, res: Response) => {
    const dbs = getAllTrackedDatabases();
    if (dbs.length === 0) {
      return res.json({ configured: false, databases: [] });
    }
    const checked = await Promise.all(dbs.map((db) => checkSupabaseDatabase(db)));
    checked.forEach(persistUpdatedDbRecord);
    return res.json({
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
  });

  // Supabase Multi-DB Catalog Sync & Failover Endpoints
  app.get('/api/store/catalog-sync', async (_req: Request, res: Response) => {
    const dbs = getAllTrackedDatabases();
    if (dbs.length === 0) {
      return res.json({ products: [], activeDbLabel: null });
    }
    const products = await fetchProductsFromSupabase(dbs);
    const writable = pickWritableSupabaseDatabases(dbs);
    return res.json({ products, activeDbLabel: writable[0]?.label || null });
  });

  app.post('/api/admin/store/sync-product', requireAdmin, async (req: Request, res: Response) => {
    const product = req.body as StoreProductRecord;
    if (!product || !product.id || !product.name) {
      return res.status(400).json({ error: 'بيانات المنتج غير مكتملة.' });
    }
    const result = await syncProductWithFailover(
      getAllTrackedDatabases(),
      product,
      persistUpdatedDbRecord,
    );
    return res.json(result);
  });

  app.delete('/api/admin/store/sync-product/:id', requireAdmin, async (req: Request, res: Response) => {
    await deleteProductFromSupabase(getAllTrackedDatabases(), req.params.id);
    return res.json({ deleted: true });
  });

  app.post('/api/store/sync-order', async (req: Request, res: Response) => {
    const order = req.body as StoreOrderRecord;
    if (!order || !order.id || !order.customerName) {
      return res.status(400).json({ error: 'بيانات الطلب غير مكتملة.' });
    }
    const result = await syncOrderWithFailover(
      getAllTrackedDatabases(),
      order,
      persistUpdatedDbRecord,
    );
    return res.json(result);
  });

  app.post('/api/admin/store/sync-inquiry', requireAdmin, async (req: Request, res: Response) => {
    const inquiry = req.body as StoreInquiryRecord;
    if (!inquiry || !inquiry.id) {
      return res.status(400).json({ error: 'بيانات الاستفسار غير مكتملة.' });
    }
    await syncInquiryWithFailover(
      getAllTrackedDatabases(),
      inquiry,
      persistUpdatedDbRecord,
    );
    return res.json({ synced: true });
  });

  // General Store Assistant Chat (grounded in current catalog, multi-key failover)
  app.post('/api/chat', async (req: Request, res: Response) => {
    try {
      const { messages, provider = 'gemini', model, systemPrompt, catalog = [] } = req.body as {
        messages?: ChatMessageInput[];
        provider?: VaultAiProvider;
        model?: string;
        systemPrompt?: string;
        catalog?: CatalogSummaryItem[];
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'يرجى إرسال رسالة واحدة على الأقل.' });
      }

      const trimmedMessages = messages
        .slice(-20)
        .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
        .map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          text: m.text.slice(0, 12000),
        }));

      if (trimmedMessages.length === 0) {
        return res.status(400).json({ error: 'محتوى الرسالة فارغ.' });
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
          getEnvHints(),
          vaultSecrets.replacedEnvIds || [],
        );
        if (candidates.length === 0) {
          return res.status(400).json({
            error:
              provider === 'groq'
                ? 'لا يوجد مفتاح Groq مضاف حالياً. أضفه من لوحة الأدمن > المفاتيح وقواعد البيانات أو من Secrets.'
                : 'لا يوجد مزود AI إضافي مضاف في خزنة الأدمن.',
            code: 'GROQ_KEY_MISSING',
          });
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
            return res.json({
              reply: out.reply,
              providerUsed: provider,
              modelUsed: targetModel,
            });
          }

          lastErr = out.error || lastErr;
          updateAiKeyTelemetry(
            record.id,
            isVault,
            out.status === 429 ? 'rate_limited' : 'error',
            lastErr,
          );
        }

        return res.status(502).json({ error: lastErr });
      }

      const geminiContents = trimmedMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

      const response = await runGeminiWithFailover((client) =>
        client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: geminiContents,
          config: {
            systemInstruction: defaultSystem,
          },
        }),
      );

      const reply = response.text?.trim();
      if (!reply) {
        return res.status(502).json({ error: 'لم يتم استلام رد نصي من Gemini.' });
      }

      return res.json({
        reply,
        providerUsed: 'gemini',
        modelUsed: 'gemini-4-hydrogen',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'حدث خطأ غير متوقع في المحادثة.';
      return res.status(500).json({ error: message });
    }
  });

  // Multimodal Media Analyzer (Admin Only): Images, Videos, Audio files, PDFs, CSV/TXT/JSON catalogs
  app.post('/api/store/analyze-media', requireAdmin, async (req: Request, res: Response) => {
    try {
      const {
        mediaBase64,
        mimeType,
        textContent,
        fileName = 'file',
        prompt = '',
        currency = 'EGP',
      } = req.body as {
        mediaBase64?: string;
        mimeType?: string;
        textContent?: string;
        fileName?: string;
        prompt?: string;
        currency?: string;
      };

      if (!mediaBase64 && !textContent) {
        return res.status(400).json({ error: 'يرجى إرفاق صورة أو ملف أو فيديو أو صوت.' });
      }

      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];

      if (mediaBase64 && mimeType) {
        parts.push({
          inlineData: {
            mimeType,
            data: mediaBase64,
          },
        });
      }

      const instruction = `أنت خبير تنظيم وإدارة متاجر إلكترونية. حلّل الملف المرفق (${fileName}) واستخرج منه منتجات منظمة وجاهزة للعرض في المتجر باللغة العربية.
${textContent ? `\nمحتوى الملف النصي:\n${textContent.slice(0, 24000)}\n` : ''}
${prompt ? `\nملاحظة التاجر: ${prompt}\n` : ''}
العملة الافتراضية للمتجر: ${currency}.
أعد النتيجة بصيغة JSON مطابقة للمخطط:
- summary: ملخص واضح بالعربية لما تم فهمه من الملف أو الفيديو أو الصوت أو الصورة، مع توصيات تنظيمية مختصرة.
- products: مصفوفة بالمنتجات المستخرجة (على الأقل منتج واحد إذا كان الملف يصف منتجاً أو يحتوي كتالوج منتجات، وبحد أقصى 12 منتجاً). تأكد من وضع أسعار رقمية منطقية وفئات عربية واضحة مثل (إلكترونيات، أزياء، إكسسوارات، عطور ومنزل، عناية شخصية).`;

      parts.push({ text: instruction });

      const response = await runGeminiWithFailover((client) =>
        client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summary: { type: Type.STRING },
                products: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      category: { type: Type.STRING },
                      price: { type: Type.NUMBER },
                      stock: { type: Type.INTEGER },
                      sku: { type: Type.STRING },
                      description: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        summary?: string;
        products?: Array<{
          name?: string;
          category?: string;
          price?: number;
          stock?: number;
          sku?: string;
          description?: string;
        }>;
      };

      return res.json({
        summary: parsed.summary || 'تم تحليل الملف بنجاح.',
        products: Array.isArray(parsed.products) ? parsed.products : [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل الملف المرفق.';
      return res.status(500).json({ error: message });
    }
  });

  // Admin AI Video Frame Product Code Extractor
  app.post('/api/admin/ai/analyze-video-codes', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { frames = [], userNotes = '', currency = 'EGP' } = req.body as {
        frames?: VideoCodeFrameInput[];
        userNotes?: string;
        currency?: string;
      };

      if (!Array.isArray(frames) || frames.length === 0) {
        return res.status(400).json({ error: 'يرجى إرسال لقطات من الفيديو لتحليلها.' });
      }
      const batch = frames.slice(0, 16);
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      for (const frame of batch) {
        const cleanB64 = stripDataUrlPrefix(frame.base64 || '');
        if (!cleanB64) continue;
        inputBlocks.push({
          type: 'text',
          text: `Frame frameId="${frame.id}" index=${frame.index} time="${frame.timestampLabel}":`,
        });
        inputBlocks.push({
          type: 'image',
          mime_type: frame.mimeType || 'image/jpeg',
          data: cleanB64,
        });
      }

      if (inputBlocks.length === 0) {
        return res.status(400).json({ error: 'لم يتم العثور على صور صالحة داخل لقطات الفيديو.' });
      }

      inputBlocks.push({
        type: 'text',
        text: buildVideoCodesPrompt(batch, userNotes, currency),
      });

      const interaction = await runGeminiWithFailover((client) =>
        client.interactions.create({
          model: 'gemini-4-hydrogen',
          input: inputBlocks,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                results: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      frameId: { type: 'string' },
                      index: { type: 'integer' },
                      timestampLabel: { type: 'string' },
                      hasProductCode: { type: 'boolean' },
                      codes: { type: 'array', items: { type: 'string' } },
                      productName: { type: 'string' },
                      category: { type: 'string' },
                      detectedPrice: { type: 'number' },
                      description: { type: 'string' },
                      codeLocation: { type: 'string' },
                      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
                    },
                    required: [
                      'frameId',
                      'index',
                      'timestampLabel',
                      'hasProductCode',
                      'codes',
                      'productName',
                      'category',
                      'detectedPrice',
                      'description',
                      'codeLocation',
                      'confidence',
                    ],
                  },
                },
              },
              required: ['results'],
            },
          },
        }),
      );

      const rawText = (interaction.output_text || '{}')
        .replace(/^```json\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      const parsed = JSON.parse(rawText) as { results?: AnalyzedVideoFrameResult[] };
      return res.json({
        results: Array.isArray(parsed.results) ? parsed.results : [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل لقطات الفيديو.';
      return res.status(500).json({ error: message });
    }
  });

  // Admin AI Multi-Image Product Code Extractor
  app.post('/api/admin/ai/extract-image-codes', requireAdmin, async (req: Request, res: Response) => {
    try {
      const { images = [], userNotes = '', currency = 'EGP' } = req.body as {
        images?: ImageCodeInput[];
        userNotes?: string;
        currency?: string;
      };

      if (!Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: 'يرجى رفع صورة واحدة على الأقل.' });
      }
      const batch = images.slice(0, 12);
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      for (const img of batch) {
        const cleanB64 = stripDataUrlPrefix(img.base64 || '');
        if (!cleanB64) continue;
        inputBlocks.push({
          type: 'text',
          text: `Photo imageId="${img.id}" fileName="${img.fileName}":`,
        });
        inputBlocks.push({
          type: 'image',
          mime_type: img.mimeType || 'image/jpeg',
          data: cleanB64,
        });
      }

      if (inputBlocks.length === 0) {
        return res.status(400).json({ error: 'الصور المرفوعة غير صالحة.' });
      }

      inputBlocks.push({
        type: 'text',
        text: buildImageCodesPrompt(batch, userNotes, currency),
      });

      const interaction = await runGeminiWithFailover((client) =>
        client.interactions.create({
          model: 'gemini-4-hydrogen',
          input: inputBlocks,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                results: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      imageId: { type: 'string' },
                      fileName: { type: 'string' },
                      codes: { type: 'array', items: { type: 'string' } },
                      productName: { type: 'string' },
                      category: { type: 'string' },
                      detectedPrice: { type: 'number' },
                      visualSignature: { type: 'string' },
                      description: { type: 'string' },
                      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
                    },
                    required: [
                      'imageId',
                      'fileName',
                      'codes',
                      'productName',
                      'category',
                      'detectedPrice',
                      'visualSignature',
                      'description',
                      'confidence',
                    ],
                  },
                },
              },
              required: ['results'],
            },
          },
        }),
      );

      const rawText = (interaction.output_text || '{}')
        .replace(/^```json\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      const parsed = JSON.parse(rawText) as { results?: AnalyzedImageCodeResult[] };
      return res.json({
        results: Array.isArray(parsed.results) ? parsed.results : [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر قراءة أكواد الصور المرفوعة.';
      return res.status(500).json({ error: message });
    }
  });

  // Admin AI Match Uploaded Photos against Extracted Video Frames
  app.post('/api/admin/ai/match-images-with-video', requireAdmin, async (req: Request, res: Response) => {
    try {
      const {
        videoFrames = [],
        uploadedImages = [],
        userNotes = '',
      } = req.body as {
        videoFrames?: Array<VideoMatchCandidate & { base64?: string; mimeType?: string }>;
        uploadedImages?: Array<ImageMatchCandidate & { base64?: string; mimeType?: string }>;
        userNotes?: string;
      };

      if (!Array.isArray(videoFrames) || videoFrames.length === 0) {
        return res.status(400).json({ error: 'يرجى تحليل فيديو أولاً قبل المطابقة.' });
      }
      if (!Array.isArray(uploadedImages) || uploadedImages.length === 0) {
        return res.status(400).json({ error: 'يرجى رفع الصور المتعددة أولاً للمطابقة.' });
      }

      const preMatches = buildCodePreMatches(videoFrames, uploadedImages);
      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      // Attach compact visual references (up to 10 video frames + 10 images) for visual verification
      for (const vf of videoFrames.slice(0, 10)) {
        const clean = vf.base64 ? stripDataUrlPrefix(vf.base64) : '';
        if (clean) {
          inputBlocks.push({ type: 'text', text: `VideoFrame videoFrameId="${vf.id}" (${vf.timestampLabel})` });
          inputBlocks.push({ type: 'image', mime_type: vf.mimeType || 'image/jpeg', data: clean });
        }
      }
      for (const img of uploadedImages.slice(0, 10)) {
        const clean = img.base64 ? stripDataUrlPrefix(img.base64) : '';
        if (clean) {
          inputBlocks.push({ type: 'text', text: `UploadedPhoto imageId="${img.id}" (${img.fileName})` });
          inputBlocks.push({ type: 'image', mime_type: img.mimeType || 'image/jpeg', data: clean });
        }
      }

      inputBlocks.push({
        type: 'text',
        text: buildMatchPrompt(videoFrames, uploadedImages, preMatches, userNotes),
      });

      const interaction = await runGeminiWithFailover((client) =>
        client.interactions.create({
          model: 'gemini-4-hydrogen',
          input: inputBlocks,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                summary: { type: 'string' },
                matches: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      videoFrameId: { type: 'string' },
                      imageId: { type: 'string' },
                      matchedCode: { type: 'string' },
                      matchType: {
                        type: 'string',
                        enum: ['code_and_visual', 'code_exact', 'visual_similarity'],
                      },
                      confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
                      reason: { type: 'string' },
                      suggestedName: { type: 'string' },
                      suggestedCategory: { type: 'string' },
                      suggestedPrice: { type: 'number' },
                      suggestedDescription: { type: 'string' },
                    },
                    required: [
                      'videoFrameId',
                      'imageId',
                      'matchedCode',
                      'matchType',
                      'confidence',
                      'reason',
                      'suggestedName',
                      'suggestedCategory',
                      'suggestedPrice',
                      'suggestedDescription',
                    ],
                  },
                },
                unmatchedImageIds: { type: 'array', items: { type: 'string' } },
                unmatchedVideoFrameIds: { type: 'array', items: { type: 'string' } },
              },
              required: ['summary', 'matches', 'unmatchedImageIds', 'unmatchedVideoFrameIds'],
            },
          },
        }),
      );

      const rawText = (interaction.output_text || '{}')
        .replace(/^```json\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      const parsed = JSON.parse(rawText) as {
        summary?: string;
        matches?: VideoImageMatchItem[];
        unmatchedImageIds?: string[];
        unmatchedVideoFrameIds?: string[];
      };

      return res.json({
        summary: parsed.summary || 'اكتملت عملية المطابقة بين الفيديو والصور.',
        matches: Array.isArray(parsed.matches) ? parsed.matches : [],
        unmatchedImageIds: Array.isArray(parsed.unmatchedImageIds) ? parsed.unmatchedImageIds : [],
        unmatchedVideoFrameIds: Array.isArray(parsed.unmatchedVideoFrameIds)
          ? parsed.unmatchedVideoFrameIds
          : [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر مطابقة الصور مع الفيديو.';
      return res.status(500).json({ error: message });
    }
  });

  // Visual Search inside Store Catalog (Available for Customers & Admin)
  app.post('/api/store/visual-search', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType, catalog = [] } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        catalog?: CatalogSummaryItem[];
      };

      if (!imageBase64 || !mimeType) {
        return res.status(400).json({ error: 'يرجى رفع صورة للبحث عنها في المتجر.' });
      }

      if (!Array.isArray(catalog) || catalog.length === 0) {
        return res.json({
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

      const response = await runGeminiWithFailover((client) =>
        client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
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
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                found: { type: Type.BOOLEAN },
                detectedItem: { type: Type.STRING },
                analysis: { type: Type.STRING },
                matchedIds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text || '{}').trim()) as {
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

      return res.json({
        found,
        detectedItem: parsed.detectedItem || '',
        analysis: found
          ? parsed.analysis || 'تم العثور على منتجات مطابقة في المتجر.'
          : parsed.analysis || 'هذا المنتج غير موجود في المتجر حالياً.',
        matchedIds,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إجراء البحث بالصورة.';
      return res.status(500).json({ error: message });
    }
  });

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
          getEnvHints(),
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
          const response = await runGeminiWithFailover((client) =>
            client.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: params.customerMessage.trim(),
              config: { systemInstruction },
            }),
          );
          const reply = (response.text || '').trim();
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

  // Customer Support Auto-Reply Generator (Admin Only)
  app.post('/api/store/customer-reply', requireAdmin, async (req: Request, res: Response) => {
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
      } = req.body as {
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
        return res.status(400).json({ error: 'يرجى كتابة رسالة العميل أولاً.' });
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

      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر صياغة رد خدمة العملاء.';
      return res.status(500).json({ error: message });
    }
  });

  // Simulate Incoming WhatsApp / Facebook Webhook Event & Auto-Reply (Admin Only)
  app.post('/api/admin/channels/simulate-webhook', requireAdmin, async (req: Request, res: Response) => {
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
      } = req.body as {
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
        return res.status(400).json({ error: 'يرجى كتابة رسالة عميل لتجربة المحاكاة.' });
      }

      const eff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, getEnvHints());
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

      return res.json({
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
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر محاكاة رد الويب هوك.',
      });
    }
  });

  // Speech-to-Text route (Groq Whisper Turbo or Gemini 3.5 Transcribe)
  app.post('/api/transcribe', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', provider = 'gemini' } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        provider?: VaultAiProvider;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'ملف الصوت غير موجود.' });
      }

      if (provider === 'groq') {
        const groqCandidates = resolveOrderedAiKeys(
          'groq',
          vaultSecrets.aiKeys,
          getEnvHints(),
          vaultSecrets.replacedEnvIds || [],
        );
        if (groqCandidates.length > 0) {
          const audioBuffer = Buffer.from(audioBase64, 'base64');
          const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('wav') ? 'wav' : 'webm';
          let lastErr = 'تعذر تحويل الصوت عبر Groq Whisper.';
          let lastStatus = 502;
          for (const { record, isVault } of groqCandidates) {
            const formData = new FormData();
            formData.append('file', new Blob([audioBuffer], { type: mimeType }), `voice.${ext}`);
            formData.append('model', 'whisper-large-v3-turbo');

            const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${record.apiKey}`,
              },
              body: formData,
            });

            const groqJson = (await groqRes.json()) as { text?: string; error?: { message?: string } };
            if (groqRes.ok) {
              updateAiKeyTelemetry(record.id, isVault, 'healthy');
              return res.json({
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
          // Fall through to Gemini if Groq fails or return error if no Gemini configured
          if (
            resolveOrderedAiKeys(
              'gemini',
              vaultSecrets.aiKeys,
              getEnvHints(),
              vaultSecrets.replacedEnvIds || [],
            ).length === 0
          ) {
            return res.status(lastStatus).json({ error: lastErr });
          }
        }
      }

      const response = await runGeminiWithFailover((client) =>
        client.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: audioBase64,
                },
              },
              {
                text: 'Transcribe this audio accurately in its original spoken language (Arabic or English). Return only the spoken text without any extra words.',
              },
            ],
          },
        }),
      );

      return res.json({
        text: (response.text || '').trim(),
        engine: 'gemini-3.5-transcribe',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحويل الصوت إلى نص.';
      return res.status(500).json({ error: message });
    }
  });

  // Text-to-Speech route (Gemini 3.8 Flash Lite TTS - Free Tier)
  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const { text, voiceName = 'Kore' } = req.body as {
        text?: string;
        voiceName?: string;
      };

      if (!text || typeof text !== 'string' || !text.trim()) {
        return res.status(400).json({ error: 'النص المطلوب تحويله لصوت فارغ.' });
      }

      const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : 'Kore';
      const cleanText = text
        .replace(/```[\s\S]*?```/g, ' تفاصيل تقنية ')
        .replace(/[*_`#>]/g, '')
        .trim()
        .slice(0, 1800);

      const response = await runGeminiWithFailover(
        (client) =>
          client.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: cleanText,
                    speechMetadata: {
                      style: 'Clear, natural, warm assistant voice',
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoice },
                },
              },
            },
          }),
        true,
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(502).json({ error: 'لم يتم إنشاء ملف صوتي من النموذج.' });
      }

      return res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        voiceUsed: safeVoice,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر توليد الصوت.';
      return res.status(500).json({ error: message });
    }
  });

  // Free Image Generation route (Admin Only)
  app.post('/api/image', requireAdmin, async (req: Request, res: Response) => {
    try {
      const {
        prompt,
        aspectRatio = '1:1',
        style = 'Cinematic realistic',
        engine = 'flux',
      } = req.body as {
        prompt?: string;
        aspectRatio?: string;
        style?: string;
        engine?: 'flux' | 'svg';
      };

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'يرجى كتابة وصف الصورة المطلوبة.' });
      }

      const trimmedPrompt = prompt.trim().slice(0, 1000);
      const refinedPrompt = await refinePromptToEnglish(trimmedPrompt, style);

      if (engine === 'svg') {
        const { svgMarkup, imageDataUrl } = await generateSvgWithGemini(
          refinedPrompt,
          aspectRatio,
          style,
        );
        return res.json({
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

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 22000);

      try {
        const imgRes = await fetch(pollUrl, { signal: controller.signal });
        clearTimeout(timeout);
        const contentType = imgRes.headers.get('content-type') || '';

        if (imgRes.ok && contentType.startsWith('image/')) {
          const arrayBuffer = await imgRes.arrayBuffer();
          if (arrayBuffer.byteLength > 1000) {
            const base64 = Buffer.from(arrayBuffer).toString('base64');
            return res.json({
              imageDataUrl: `data:${contentType};base64,${base64}`,
              mimeType: contentType,
              engine: 'flux-free',
              refinedPrompt,
              fallbackUsed: false,
            });
          }
        }
      } catch {
        clearTimeout(timeout);
      }

      const { svgMarkup, imageDataUrl } = await generateSvgWithGemini(
        refinedPrompt,
        aspectRatio,
        style,
      );

      return res.json({
        imageDataUrl,
        svgMarkup,
        mimeType: 'image/svg+xml',
        engine: 'gemini-svg-free',
        refinedPrompt,
        fallbackUsed: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'حدث خطأ أثناء توليد الصورة.';
      return res.status(500).json({ error: message });
    }
  });

  // Meta / WhatsApp Cloud API & Facebook Messenger Webhook Endpoint
  app.get('/api/webhooks/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, getEnvHints()).metaVerifyToken;

    if (mode === 'subscribe' && verifyToken && token === verifyToken) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.sendStatus(403);
  });

  app.post('/api/webhooks/meta', async (req: Request, res: Response) => {
    try {
      const payload = req.body as {
        object?: string;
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

      const eff = resolveEffectiveMetaChannels(vaultSecrets.metaChannels, getEnvHints());

      // 1. WhatsApp Cloud API message
      const waMsg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      const waText = waMsg?.text?.body;
      if (
        waMsg?.from &&
        waText &&
        eff.whatsappAccessToken &&
        eff.whatsappPhoneNumberId &&
        isValidMetaNumericId(eff.whatsappPhoneNumberId)
      ) {
        const dbs = getAllTrackedDatabases();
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

      // 2. Facebook Messenger message
      const fbEvent = payload?.entry?.[0]?.messaging?.[0];
      const fbSenderId = fbEvent?.sender?.id;
      const fbText = fbEvent?.message?.text;
      if (fbSenderId && fbText && eff.facebookPageAccessToken) {
        const dbs = getAllTrackedDatabases();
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

      return res.sendStatus(200);
    } catch {
      return res.sendStatus(200);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
