import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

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
  if (!process.env.GEMINI_API_KEY) {
    return `${prompt}, ${style} style, high detail, clean composition`;
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Convert this image generation request into a single concise, vivid English visual prompt suitable for an image generator. Include the requested style (${style}). Output ONLY the English prompt with no quotes or explanation.\n\nRequest: ${prompt}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });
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
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('مفتاح GEMINI_API_KEY غير متوفر على الخادم.');
  }
  const { width, height } = getDimensions(aspectRatio);

  const response = await ai.models.generateContent({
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
  });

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
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/providers', (_req: Request, res: Response) => {
    res.json({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      groqConfigured: Boolean(process.env.GROQ_API_KEY),
      whatsappWebhookConfigured: Boolean(
        process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID,
      ),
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
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    res.json({
      setupRequired: isAdminSetupRequired(),
      authenticated: Boolean(token && verifyAdminToken(token)),
    });
  });

  app.post('/api/admin/claim', (req: Request, res: Response) => {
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

  // General Store Assistant Chat (grounded in current catalog)
  app.post('/api/chat', async (req: Request, res: Response) => {
    try {
      const { messages, provider = 'gemini', model, systemPrompt, catalog = [] } = req.body as {
        messages?: ChatMessageInput[];
        provider?: 'gemini' | 'groq';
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
          'أنت أثير، المساعد الذكي لإدارة المتجر الإلكتروني وخدمة العملاء. ساعد التاجر في تنظيم المنتجات، كتابة الأوصاف التسويقية، والرد على استفسارات العملاء باحترافية وباللغة العربية الواضحة.') +
        catalogContext;

      if (provider === 'groq') {
        if (!process.env.GROQ_API_KEY) {
          return res.status(400).json({
            error:
              'مفتاح GROQ_API_KEY غير مضاف بعد في Settings > Secrets. أضفه هناك لاستخدام Groq مجاناً أو بدّل إلى Gemini 4 Flash.',
            code: 'GROQ_KEY_MISSING',
          });
        }

        const groqModel =
          model === 'llama-3.1-8b-instant'
            ? 'llama-3.1-8b-instant'
            : 'llama-3.3-70b-versatile';

        const reply = await callGroqChat(
          [
            { role: 'system', content: defaultSystem },
            ...trimmedMessages.map((m) => ({ role: m.role, content: m.text })),
          ],
          groqModel,
        );

        return res.json({
          reply,
          providerUsed: 'groq',
          modelUsed: groqModel,
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets.',
        });
      }

      const geminiContents = trimmedMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: geminiContents,
        config: {
          systemInstruction: defaultSystem,
        },
      });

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

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets.',
        });
      }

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

      const response = await ai.models.generateContent({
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
      });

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

  // Visual Search inside Store Catalog (Available for Customers & Admin)
  app.post('/api/store/visual-search', async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType, catalog = [] } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        catalog?: CatalogSummaryItem[];
      };

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets.',
        });
      }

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

      const response = await ai.models.generateContent({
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
      });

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

  // Customer Support Auto-Reply Generator (Admin Only)
  app.post('/api/store/customer-reply', requireAdmin, async (req: Request, res: Response) => {
    try {
      const {
        customerMessage,
        channel = 'whatsapp',
        customerName = 'العميل',
        storeName = 'متجر أثير',
        currency = 'EGP',
        catalog = [],
        provider = 'gemini',
      } = req.body as {
        customerMessage?: string;
        channel?: 'whatsapp' | 'facebook' | 'storefront';
        customerName?: string;
        storeName?: string;
        currency?: string;
        catalog?: CatalogSummaryItem[];
        provider?: 'gemini' | 'groq';
      };

      if (!customerMessage || !customerMessage.trim()) {
        return res.status(400).json({ error: 'يرجى كتابة رسالة العميل أولاً.' });
      }

      const channelArabic =
        channel === 'whatsapp' ? 'واتساب' : channel === 'facebook' ? 'فيسبوك ماسنجر' : 'المتجر';

      const catalogText =
        catalog.length > 0
          ? catalog
              .slice(0, 50)
              .map(
                (p) =>
                  `- ${p.name} | التصنيف: ${p.category} | السعر: ${p.price} ${currency} | المتوفر: ${p.stock} قطعة | ${p.description}`,
              )
              .join('\n')
          : 'المتجر قيد التجهيز حالياً ولا توجد منتجات مدرجة.';

      const systemInstruction = `أنت مسؤول خدمة عملاء محترف لـ "${storeName}" على قناة ${channelArabic}.
اعتمد فقط على بيانات المنتجات الحقيقية التالية في الإجابة عن الأسعار والتوفر:
${catalogText}

قواعد الرد:
- خاطب ${customerName} بأسلوب راقٍ وودود ومختصر يناسب رسائل ${channelArabic}.
- اذكر السعر والتوفر بدقة إذا سأل عن منتج موجود، وإذا كان غير موجود اقترح أقرب بديل متوفر.
- شجّعه بلطف على إتمام الطلب أو إرسال العنوان ورقم الهاتف لتأكيد الطلب.`;

      if (provider === 'groq' && process.env.GROQ_API_KEY) {
        const reply = await callGroqChat(
          [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: customerMessage.trim() },
          ],
          'llama-3.3-70b-versatile',
        );
        return res.json({ reply, providerUsed: 'groq' });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'مفتاح GEMINI_API_KEY غير مضبوط.' });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: customerMessage.trim(),
        config: { systemInstruction },
      });

      return res.json({
        reply: (response.text || '').trim(),
        providerUsed: 'gemini',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر صياغة رد خدمة العملاء.';
      return res.status(500).json({ error: message });
    }
  });

  // Speech-to-Text route (Groq Whisper Turbo or Gemini 3.5 Transcribe)
  app.post('/api/transcribe', async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', provider = 'gemini' } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        provider?: 'gemini' | 'groq';
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'ملف الصوت غير موجود.' });
      }

      if (provider === 'groq' && process.env.GROQ_API_KEY) {
        const audioBuffer = Buffer.from(audioBase64, 'base64');
        const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('wav') ? 'wav' : 'webm';
        const formData = new FormData();
        formData.append('file', new Blob([audioBuffer], { type: mimeType }), `voice.${ext}`);
        formData.append('model', 'whisper-large-v3-turbo');

        const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
          },
          body: formData,
        });

        const groqJson = (await groqRes.json()) as { text?: string; error?: { message?: string } };
        if (!groqRes.ok) {
          return res.status(groqRes.status).json({
            error: groqJson.error?.message || 'تعذر تحويل الصوت عبر Groq Whisper.',
          });
        }

        return res.json({
          text: (groqJson.text || '').trim(),
          engine: 'groq-whisper-large-v3-turbo',
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets.',
        });
      }

      const response = await ai.models.generateContent({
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
      });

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

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'مفتاح GEMINI_API_KEY غير مضبوط في Settings > Secrets.',
        });
      }

      const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : 'Kore';
      const cleanText = text
        .replace(/```[\s\S]*?```/g, ' تفاصيل تقنية ')
        .replace(/[*_`#>]/g, '')
        .trim()
        .slice(0, 1800);

      const response = await ttsAi.models.generateContent({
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
      });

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

  // Meta / WhatsApp Cloud API Webhook Endpoint (ready for live webhook verification)
  app.get('/api/webhooks/meta', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = process.env.META_VERIFY_TOKEN;

    if (mode === 'subscribe' && verifyToken && token === verifyToken) {
      return res.status(200).send(String(challenge || ''));
    }
    return res.sendStatus(403);
  });

  app.post('/api/webhooks/meta', async (req: Request, res: Response) => {
    try {
      const payload = req.body as {
        entry?: Array<{
          changes?: Array<{
            value?: {
              messages?: Array<{ from?: string; text?: { body?: string } }>;
            };
          }>;
        }>;
      };

      const incomingMsg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      if (
        incomingMsg?.from &&
        incomingMsg?.text?.body &&
        process.env.WHATSAPP_ACCESS_TOKEN &&
        process.env.WHATSAPP_PHONE_NUMBER_ID &&
        process.env.GEMINI_API_KEY
      ) {
        const replyGen = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: incomingMsg.text.body,
          config: {
            systemInstruction:
              'أنت مساعد خدمة عملاء لمتجر إلكتروني. أجب باختصار ولطف بالعربية وادعُ العميل لزيارة المتجر.',
          },
        });
        const replyText = replyGen.text?.trim();
        if (replyText) {
          await fetch(
            `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: incomingMsg.from,
                type: 'text',
                text: { body: replyText },
              }),
            },
          );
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
