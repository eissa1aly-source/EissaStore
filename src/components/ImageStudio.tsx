import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Download,
  Copy,
  Check,
  Trash2,
  ImageIcon,
  Wand2,
  AlertCircle,
} from 'lucide-react';
import {
  type ImageRecordItem,
  generateSafeId,
  fetchUserImageHistory,
  saveCloudImageRecord,
  deleteCloudImageRecord,
} from '../lib/firebase';
import {
  saveLocalImageBlob,
  getLocalImageBlob,
  deleteLocalImageBlob,
} from '../lib/localMediaStore';
import { adminFetch } from '../lib/adminSession';

interface StudioImageItem extends ImageRecordItem {
  imageDataUrl: string | null;
}

interface ImageStudioProps {
  adminToken: string | null;
  user: User | null;
  authReady: boolean;
  onAdminTokenRefreshed?: (token: string) => void;
  onAdminSessionInvalid?: () => void;
}

const SAMPLE_PROMPTS = [
  'منظر مستقبلي لمدينة عربية مستدامة عند الغروب بعمارة حديثة وحدائق معلقة',
  'رائد فضاء يقف على سطح المريخ وينظر إلى مجرة مضيئة بأسلوب سينمائي',
  'قهوة عربية في فنجان تراثي على طاولة خشبية دافئة مع إضاءة صباحية ناعمة',
  'شعار هندسي حديث يعبر عن الذكاء الاصطناعي والطبيعة بتدرجات الزمرد والذهب',
];

const STYLES = [
  { id: 'Cinematic realistic photography', label: 'واقعي سينمائي' },
  { id: 'Digital concept art illustration', label: 'رسم رقمي فني' },
  { id: 'Minimalist 3D studio render', label: 'ثلاثي الأبعاد' },
  { id: 'Clean geometric editorial vector', label: 'هندسي فيكتور' },
];

const RATIOS: Array<'1:1' | '16:9' | '9:16' | '4:3'> = ['1:1', '16:9', '9:16', '4:3'];

export function ImageStudio({
  adminToken,
  user,
  authReady,
  onAdminTokenRefreshed,
  onAdminSessionInvalid,
}: ImageStudioProps) {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState(STYLES[0].id);
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3'>('1:1');
  const [engine, setEngine] = useState<'flux' | 'svg'>('flux');
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [items, setItems] = useState<StudioImageItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;
    fetchUserImageHistory(user.uid)
      .then(async (records) => {
        if (cancelled) return;
        const hydrated = await Promise.all(
          records.map(async (rec) => ({
            ...rec,
            imageDataUrl: await getLocalImageBlob(rec.id),
          })),
        );
        if (!cancelled) setItems(hydrated);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || generating) return;

    setGenerating(true);
    setErrorMsg(null);
    setNoticeMsg(null);

    try {
      const res = await adminFetch(
        '/api/image',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            prompt: trimmed,
            aspectRatio,
            style,
            engine,
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );

      const data = (await res.json()) as {
        imageDataUrl?: string;
        engine?: 'flux-free' | 'gemini-svg-free';
        refinedPrompt?: string;
        fallbackUsed?: boolean;
        error?: string;
      };

      if (!res.ok || !data.imageDataUrl) {
        throw new Error(data.error || 'تعذر توليد الصورة.');
      }

      if (data.fallbackUsed) {
        setNoticeMsg(
          'خدمة Flux المجانية مشغولة حالياً، فتم توليد تصميم فيكتور بديل مجاناً عبر Gemini 4 Flash.',
        );
      }

      const id = generateSafeId('img');
      const selectedStyleLabel = STYLES.find((s) => s.id === style)?.label || 'واقعي';
      const newItem: StudioImageItem = {
        id,
        ownerId: user?.uid || 'guest',
        prompt: trimmed,
        refinedPrompt: data.refinedPrompt || trimmed,
        engine: data.engine || 'flux-free',
        aspectRatio,
        style: selectedStyleLabel,
        createdAtMs: Date.now(),
        imageDataUrl: data.imageDataUrl,
      };

      setItems((prev) => [newItem, ...prev]);
      await saveLocalImageBlob(id, data.imageDataUrl);

      if (user) {
        await saveCloudImageRecord({
          id: newItem.id,
          ownerId: user.uid,
          prompt: newItem.prompt,
          refinedPrompt: newItem.refinedPrompt,
          engine: newItem.engine,
          aspectRatio: newItem.aspectRatio,
          style: newItem.style,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء توليد الصورة.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownloadPng = (item: StudioImageItem) => {
    if (!item.imageDataUrl) return;

    if (!item.imageDataUrl.startsWith('data:image/svg+xml')) {
      const a = document.createElement('a');
      a.href = item.imageDataUrl;
      a.download = `atheer_${item.id}.jpg`;
      a.click();
      return;
    }

    // Rasterize SVG cleanly to PNG download
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 1024;
      canvas.height = img.height || 1024;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `atheer_${item.id}.png`;
      a.click();
    };
    img.src = item.imageDataUrl;
  };

  const handleDownloadSvg = (item: StudioImageItem) => {
    if (!item.imageDataUrl?.startsWith('data:image/svg+xml')) return;
    const a = document.createElement('a');
    a.href = item.imageDataUrl;
    a.download = `atheer_${item.id}.svg`;
    a.click();
  };

  const handleDelete = async (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
    await deleteLocalImageBlob(id);
    if (user) {
      await deleteCloudImageRecord(id).catch(() => {});
    }
  };

  const handleCopyPrompt = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  return (
    <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-8">
      <div className="mb-8 space-y-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
          استوديو توليد الصور المجاني
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl">
          اكتب وصفك بالعربية وسنقوم بتحويله إلى صورة مجانية بالكامل (عبر محرك Flux المجاني أو رسم
          فيكتور عبر Gemini 4 Flash) مع حفظ سجل الأوصاف في Firestore.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Controls Column */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
        >
          <div className="space-y-2">
            <label htmlFor="image-prompt" className="block text-sm font-semibold">
              وصف الصورة
            </label>
            <textarea
              id="image-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="مثال: قلعة أندلسية وسط غابة ضبابية وقت الفجر بإضاءة ذهبية..."
              className="w-full p-3 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/40"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              أفكار سريعة للتجربة
            </span>
            <div className="space-y-1.5">
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setPrompt(sample)}
                  className="w-full text-right text-xs text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 py-1 truncate block transition-colors"
                >
                  + {sample}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-semibold">الأسلوب الفني</span>
            <div className="grid grid-cols-2 gap-2">
              {STYLES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStyle(item.id)}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border text-center transition-colors whitespace-nowrap ${
                    style === item.id
                      ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 text-teal-700 dark:text-teal-300'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-semibold">الأبعاد</span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {RATIOS.map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspectRatio(ratio)}
                  className={`flex-1 py-1.5 text-xs font-mono font-medium rounded-md transition-colors tabular-nums ${
                    aspectRatio === ratio
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-semibold">محرك التوليد المجاني</span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setEngine('flux')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  engine === 'flux'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Flux مجاني (واقعي)
              </button>
              <button
                type="button"
                onClick={() => setEngine('svg')}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  engine === 'svg'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                فيكتور Gemini (SVG)
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={!prompt.trim() || generating}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-40 rounded-lg transition-colors"
          >
            <Wand2 className="w-4 h-4" />
            {generating ? 'جاري رسم الصورة...' : 'توليد الصورة مجاناً'}
          </button>
        </form>

        {/* Gallery Column */}
        <div className="lg:col-span-8 space-y-4">
          {errorMsg && (
            <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-lg flex items-center gap-2 text-xs text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {noticeMsg && (
            <div className="p-3.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-300">
              {noticeMsg}
            </div>
          )}

          {generating && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                جاري توليد صورتك الآن...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                يتم تحسين الوصف ورسم الصورة مجاناً على الخادم.
              </p>
            </div>
          )}

          {items.length === 0 && !generating ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-3">
              <ImageIcon className="w-8 h-8 text-slate-400 mx-auto" />
              <h2 className="text-base font-semibold text-slate-800 dark:text-slate-200">
                معرض الصور فارغ حالياً
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                اكتب أي فكرة في اللوحة الجانبية واضغط على «توليد الصورة مجاناً» لإنشاء صور ورسومات
                قابلة للتحميل فوراً.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {items.map((item) => (
                <article
                  key={item.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-square bg-slate-100 dark:bg-slate-950 flex items-center justify-center overflow-hidden border-b border-slate-200 dark:border-slate-800">
                    {item.imageDataUrl ? (
                      <img
                        src={item.imageDataUrl}
                        alt={item.prompt}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="p-6 text-center space-y-2 text-slate-400">
                        <ImageIcon className="w-8 h-8 mx-auto" />
                        <p className="text-xs">
                          تم حفظ الوصف في Firestore (الصورة محفوظة محلياً في المتصفح الذي أنشأها)
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>
                          {item.engine === 'gemini-svg-free' ? 'فيكتور Gemini' : 'Flux مجاني'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.aspectRatio}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.style}</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                        {item.prompt}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        {item.imageDataUrl && (
                          <button
                            type="button"
                            onClick={() => handleDownloadPng(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-600 hover:bg-teal-700 rounded-lg transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            تحميل PNG
                          </button>
                        )}
                        {item.imageDataUrl?.startsWith('data:image/svg+xml') && (
                          <button
                            type="button"
                            onClick={() => handleDownloadSvg(item)}
                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                          >
                            SVG
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopyPrompt(item.id, item.prompt)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md"
                          aria-label="نسخ الوصف"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-4 h-4 text-teal-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-md"
                          aria-label="حذف الصورة"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
