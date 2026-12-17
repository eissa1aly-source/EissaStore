import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  SearchCheck,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { TokenInputWithPaste } from './TokenInputWithPaste';
import { adminFetch } from '../lib/adminSession';

export interface FreeAiPresetOption {
  id: string;
  label: string;
  badge: string;
  provider: 'groq' | 'openai_compatible' | 'gemini';
  baseUrl: string;
  defaultModel: string;
  placeholder: string;
  note: string;
}

export const FREE_AI_CLIENT_PRESETS: FreeAiPresetOption[] = [
  {
    id: 'groq',
    label: 'Groq (مجاني سريع)',
    badge: 'مجاني + صور',
    provider: 'groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    placeholder: 'gsk_...',
    note: 'مجاني من console.groq.com — يدعم المحادثة وتحليل الصور والملفات',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (:free)',
    badge: 'نماذج مجانية متعددة',
    provider: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.2-11b-vision-instruct:free',
    placeholder: 'sk-or-v1-...',
    note: 'مجاني مع نماذج :free للكتابة والصور من openrouter.ai/keys',
  },
  {
    id: 'cerebras',
    label: 'Cerebras',
    badge: 'سريع جداً ومجاني',
    provider: 'openai_compatible',
    baseUrl: 'https://api.cerebras.ai/v1',
    defaultModel: 'llama3.1-8b',
    placeholder: 'csk-...',
    note: 'حصة يومية مجانية سريعة من cloud.cerebras.ai',
  },
  {
    id: 'sambanova',
    label: 'SambaNova',
    badge: 'مجاني 70B + Vision',
    provider: 'openai_compatible',
    baseUrl: 'https://api.sambanova.ai/v1',
    defaultModel: 'Meta-Llama-3.3-70B-Instruct',
    placeholder: 'أدخل مفتاح SambaNova',
    note: 'مجاني من cloud.sambanova.ai',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    badge: 'مجاني + Pixtral صور',
    provider: 'openai_compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'pixtral-12b-2409',
    placeholder: 'أدخل مفتاح Mistral',
    note: 'طبقة مجانية من console.mistral.ai تدعم Pixtral للصور',
  },
  {
    id: 'huggingface',
    label: 'Hugging Face',
    badge: 'مجاني HF Token',
    provider: 'openai_compatible',
    baseUrl: 'https://router.huggingface.co/v1',
    defaultModel: 'Qwen/Qwen2.5-VL-7B-Instruct',
    placeholder: 'hf_...',
    note: 'توكن مجاني من huggingface.co/settings/tokens',
  },
  {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    badge: 'رصيد مجاني',
    provider: 'openai_compatible',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.2-11b-vision-instruct',
    placeholder: 'nvapi-...',
    note: 'مجاني للمطورين من build.nvidia.com',
  },
  {
    id: 'together',
    label: 'Together AI',
    badge: 'مجاني للصور',
    provider: 'openai_compatible',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-Vision-Free',
    placeholder: 'tgp_v1_...',
    note: 'نموذج Llama-Vision-Free من api.together.xyz',
  },
  {
    id: 'custom',
    label: 'أي API مجاني آخر (HTTPS)',
    badge: 'OpenAI-Compatible',
    provider: 'openai_compatible',
    baseUrl: '',
    defaultModel: '',
    placeholder: 'sk-... أو أي توكن API',
    note: 'أدخل رابط Base URL بصيغة OpenAI مثل /v1 وسيتعرف عليه النظام تلقائياً',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (اختياري)',
    badge: 'اختياري',
    provider: 'gemini',
    baseUrl: '',
    defaultModel: 'gemini-4-hydrogen',
    placeholder: 'AIza...',
    note: 'اختياري فقط — النظام يعتمد على أي مفتاح مجاني متاح أولاً',
  },
];

interface QuickAiKeyPromptCardProps {
  isAdmin: boolean;
  adminToken: string | null;
  errorText?: string | null;
  onDismiss?: () => void;
  onKeyReady?: () => void | Promise<void>;
  onVaultChanged?: () => void | Promise<void>;
  onOpenStorefront?: () => void;
  onOpenAdminLogin?: () => void;
  onAdminTokenRefreshed?: (token: string) => void;
  onAdminSessionInvalid?: () => void;
}

export function QuickAiKeyPromptCard({
  isAdmin,
  adminToken,
  errorText,
  onDismiss,
  onKeyReady,
  onVaultChanged,
  onOpenStorefront,
  onOpenAdminLogin,
  onAdminTokenRefreshed,
  onAdminSessionInvalid,
}: QuickAiKeyPromptCardProps) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('groq');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const activePreset =
    FREE_AI_CLIENT_PRESETS.find((p) => p.id === selectedPresetId) || FREE_AI_CLIENT_PRESETS[0];

  const handleScanAllKeys = async () => {
    if (!isAdmin || scanning || saving) return;
    setScanning(true);
    setStatusMessage(null);
    try {
      const res = await adminFetch(
        '/api/admin/vault/ai-keys/scan-all',
        {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
          },
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      const data = (await res.json()) as {
        error?: string;
        scanSummary?: { total: number; working: number; failed: number };
        summary?: { total: number; working: number; failed: number };
      };
      if (!res.ok) {
        throw new Error(data.error || 'تعذر فحص المفاتيح المتاحة.');
      }
      await onVaultChanged?.();
      const s = data.scanSummary || data.summary || { total: 0, working: 0, failed: 0 };
      if (s.working > 0) {
        setStatusMessage({
          type: 'ok',
          text: `تم العثور على ${s.working} مفتاح شغال من أصل ${s.total}. جاري إعادة تنفيذ طلبك تلقائياً...`,
        });
        await onKeyReady?.();
      } else if (s.total === 0) {
        setStatusMessage({
          type: 'err',
          text: 'لم يتم العثور على أي مفتاح ذكاء مضبوط في المتغيرات أو الخزنة. الصق أي مفتاح مجاني بالأسفل.',
        });
      } else {
        setStatusMessage({
          type: 'err',
          text: `تم فحص ${s.total} مفتاح ولم يعمل أي منها (${s.failed} متعطل أو انتهت حصته). الصق مفتاحاً مجانياً جديداً بالأسفل.`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل فحص المفاتيح.',
      });
    } finally {
      setScanning(false);
    }
  };

  const handleSaveAndRetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !apiKey.trim() || saving || scanning) return;

    const effectiveBaseUrl =
      selectedPresetId === 'custom' ? customBaseUrl.trim() : activePreset.baseUrl;
    const effectiveModel = (customModel.trim() || activePreset.defaultModel).trim();

    if (activePreset.provider === 'openai_compatible' && !effectiveBaseUrl) {
      setStatusMessage({
        type: 'err',
        text: 'يرجى إدخال رابط Base URL (HTTPS) الخاص بالمزود المجاني.',
      });
      return;
    }

    setSaving(true);
    setStatusMessage(null);
    try {
      const res = await adminFetch(
        '/api/admin/vault/ai-keys',
        {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            label: activePreset.label,
            provider: activePreset.provider,
            apiKey: apiKey.trim(),
            baseUrl: activePreset.provider === 'openai_compatible' ? effectiveBaseUrl : undefined,
            model: effectiveModel || undefined,
            priority: 1,
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      const data = (await res.json()) as {
        error?: string;
        testResult?: { ok: boolean; error?: string };
      };
      if (!res.ok) {
        throw new Error(data.error || 'تعذر حفظ المفتاح.');
      }

      await onVaultChanged?.();
      if (data.testResult?.ok) {
        setApiKey('');
        setStatusMessage({
          type: 'ok',
          text: `تم تفعيل مفتاح ${activePreset.label} بنجاح! جاري إعادة تنفيذ طلبك...`,
        });
        await onKeyReady?.();
      } else {
        setStatusMessage({
          type: 'err',
          text: `تم حفظ المفتاح، لكن اختباره أرجع: ${data.testResult?.error || 'لم يستجب'}. جرّب مفتاحاً أو مزوداً مجانياً آخر.`,
        });
      }
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل إضافة المفتاح.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                المساعد الذكي ينتظر تحديث مفاتيح الذكاء من الأدمن
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {errorText ||
                  'حصة مفاتيح الذكاء المجانية منتهية أو تحتاج تحديثاً من لوحة الأدمن. يمكنك تصفح منتجات المتجر بحرية الآن.'}
              </p>
            </div>
          </div>
          {onDismiss && (
            <button type="button" onClick={onDismiss} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenAdminLogin && (
            <button
              type="button"
              onClick={onOpenAdminLogin}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl"
            >
              <KeyRound className="w-3.5 h-3.5" />
              دخول الأدمن لإضافة أو إصلاح المفتاح
            </button>
          )}
          {onOpenStorefront && (
            <button
              type="button"
              onClick={onOpenStorefront}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
            >
              <Store className="w-3.5 h-3.5" />
              تصفح كتالوج المتجر
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#161B22] border-2 border-amber-400/70 dark:border-amber-600/60 rounded-2xl p-5 space-y-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50">
              أضف أو افحص أي مفتاح ذكاء اصطناعي مجاني للمتابعة
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {errorText ||
                'فحص النظام المفاتيح المتاحة ولم يجد مفتاحاً يستجيب حالياً. يمكنك إعادة فحص متغيرات Cloudflare والخزنة أو لصق أي مفتاح مجاني بالأسفل وسيتم تشغيل طلبك فوراً بدون الحاجة لـ Gemini.'}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-slate-400 hover:text-slate-600"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Auto-Scan All Env + CustomVars + Vault Keys */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={handleScanAllKeys}
          disabled={scanning || saving}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-teal-900 dark:text-teal-100 bg-teal-50 dark:bg-teal-950/40 border border-teal-300 dark:border-teal-700 hover:border-teal-600 disabled:opacity-50 rounded-xl transition-colors"
        >
          {scanning ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <SearchCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
          )}
          {scanning
            ? 'جاري البحث وفحص جميع المفاتيح...'
            : 'البحث وفحص كل المفاتيح في المتغيرات والخزنة'}
        </button>
      </div>

      {statusMessage && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {statusMessage.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* 1-Click Free Provider Selector */}
      <form onSubmit={handleSaveAndRetry} className="space-y-3 pt-2 border-t border-stone-200 dark:border-slate-800">
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            اختر أي مزود ذكاء مجاني (أو رابط OpenAI-Compatible مخصص):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FREE_AI_CLIENT_PRESETS.map((preset) => {
              const active = preset.id === selectedPresetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setSelectedPresetId(preset.id);
                    setCustomBaseUrl(preset.baseUrl);
                    setCustomModel(preset.defaultModel);
                  }}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-stone-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-stone-200 dark:border-slate-700 hover:border-teal-600'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">{activePreset.note}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-medium mb-1">
              مفتاح API ({activePreset.label})
            </label>
            <TokenInputWithPaste
              required
              value={apiKey}
              onChangeValue={setApiKey}
              isSecret
              showSecret={showKey}
              onToggleSecret={() => setShowKey((p) => !p)}
              placeholder={activePreset.placeholder}
              className="py-2 text-xs"
              ariaLabel="مفتاح الذكاء الاصطناعي المجاني"
            />
          </div>

          {selectedPresetId === 'custom' ? (
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium mb-1">رابط API (HTTPS)</label>
              <TokenInputWithPaste
                required
                inputType="url"
                value={customBaseUrl}
                onChangeValue={setCustomBaseUrl}
                placeholder="https://api.example.com/v1"
                className="py-2 text-xs"
                ariaLabel="رابط Base URL"
              />
            </div>
          ) : (
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium mb-1">النموذج (اختياري)</label>
              <input
                type="text"
                dir="ltr"
                value={customModel || activePreset.defaultModel}
                onChange={(e) => setCustomModel(e.target.value)}
                placeholder={activePreset.defaultModel || 'default'}
                className="w-full px-2.5 py-2 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl"
              />
            </div>
          )}

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={saving || scanning || !apiKey.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {saving ? 'جاري التشفير والفحص...' : 'حفظ وتشغيل الطلب'}
            </button>
          </div>
        </div>

        {selectedPresetId === 'custom' && (
          <div>
            <label className="block text-[11px] font-medium mb-1">اسم النموذج (Model ID - اختياري)</label>
            <input
              type="text"
              dir="ltr"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
              placeholder="مثال: gpt-4o-mini أو meta-llama/llama-3.2-11b-vision-instruct:free"
              className="w-full px-3 py-1.5 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        )}
      </form>
    </div>
  );
}
