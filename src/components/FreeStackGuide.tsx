import { CheckCircle2, Clock } from 'lucide-react';

interface FreeStackGuideProps {
  groqConfigured: boolean;
  geminiConfigured: boolean;
  anyAiConfigured?: boolean;
  availableKeyCount?: number;
  workingProviders?: string[];
  firestoreConnected: boolean;
}

const DATABASE_COMPARISON = [
  {
    name: 'Firebase Firestore (مفعّلة الآن)',
    type: 'NoSQL سحابية فورية',
    freeQuota: '50,000 قراءة / 40,000 كتابة يومياً',
    storage: '1 GB',
    bestFor: 'تطبيقات المحادثة، المزامنة الفورية، وتسجيل دخول جوجل',
  },
  {
    name: 'Supabase',
    type: 'PostgreSQL + Auth',
    freeQuota: 'طلبات غير محدودة ضمن 500 MB',
    storage: '500 MB',
    bestFor: 'الجداول العلائقية المعقدة واستعلامات SQL',
  },
  {
    name: 'Neon',
    type: 'Serverless Postgres',
    freeQuota: '190 ساعة حوسبة شهرياً',
    storage: '512 MB',
    bestFor: 'المشاريع البرمجية التي تحتاج Postgres دون توقف نهائي',
  },
];

export function FreeStackGuide({
  groqConfigured,
  geminiConfigured,
  anyAiConfigured = false,
  availableKeyCount = 0,
  workingProviders = [],
  firestoreConnected,
}: FreeStackGuideProps) {
  const freeAiReady = anyAiConfigured || groqConfigured || geminiConfigured;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <section className="space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
          دليل البنية المجانية وقاعدة البيانات
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
          يعمل المتجر بمرونة كاملة على أي مفتاح ذكاء اصطناعي مجاني بدون إلزام بـ Gemini: يبحث النظام
          تلقائياً في المتغيرات والخزنة عن أي مفتاح شغال من Groq أو OpenRouter (:free) أو Cerebras
          أو SambaNova أو Mistral أو Hugging Face أو NVIDIA أو Together AI.
        </p>
      </section>

      {/* Live Stack Status */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">البحث التلقائي في الذكاء المجاني</h2>
            {freeAiReady ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                شغال ({availableKeyCount || workingProviders.length || 1})
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                <Clock className="w-4 h-4" />
                بانتظار مفتاح
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {workingProviders.length > 0
              ? `المزودات المكتشفة حالياً: ${workingProviders.join(' · ')}`
              : 'أضف أي مفتاح API مجاني في متغيرات Cloudflare أو خزنة الأدمن وسيعمل تلقائياً.'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Groq Llama + Vision + Whisper</h2>
            {groqConfigured ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                مفعّل
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                <Clock className="w-4 h-4" />
                متاح مجاناً
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            مجاني تماماً ويدعم المحادثة وتحليل صور المنتجات ولقطات الفيديو وتفريغ الصوت.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Firebase Firestore + Supabase</h2>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              {firestoreConnected ? 'متصل' : 'مهيأ'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            يحفظ المنتجات والطلبات والمفاتيح المشفرة بأمان كامل مع التبديل التلقائي بين قواعد البيانات.
          </p>
        </div>
      </section>

      {/* Free Database Comparison Table */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          مقارنة أفضل قواعد البيانات المجانية
        </h2>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">قاعدة البيانات</th>
                <th className="py-3 px-4 font-semibold">النوع</th>
                <th className="py-3 px-4 font-semibold">الحد المجاني</th>
                <th className="py-3 px-4 font-semibold">التخزين</th>
                <th className="py-3 px-4 font-semibold">الأنسب لـ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {DATABASE_COMPARISON.map((row) => (
                <tr key={row.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {row.name}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {row.type}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 tabular-nums">
                    {row.freeQuota}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                    {row.storage}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">{row.bestFor}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Supported Free AI Providers */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          المتغيرات والمفاتيح المجانية المدعومة تلقائياً بدون Gemini
        </h2>
        <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          <li>
            يمكنك وضع أي مفتاح مجاني في متغيرات الاستضافة أو خزنة الأدمن مثل:{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">GROQ_API_KEY</code> أو{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">OPENROUTER_API_KEY</code> أو{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">CEREBRAS_API_KEY</code> أو{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">SAMBANOVA_API_KEY</code> أو{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">MISTRAL_API_KEY</code> أو{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">HF_TOKEN</code> أو{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">NVIDIA_API_KEY</code>.
          </li>
          <li>
            النظام يكتشف أيضاً أي متغير مخصص تضيفه بنمط <code className="font-mono">gsk_...</code> أو{' '}
            <code className="font-mono">sk-or-...</code> أو <code className="font-mono">hf_...</code> أو{' '}
            <code className="font-mono">nvapi-...</code> ويجرب المفاتيح الشغالة واحداً تلو الآخر تلقائياً.
          </li>
          <li>
            وإذا انتهت حصة كل المفاتيح أو لم يستجب أي مفتاح، ستظهر لك نافذة فورية تتيح فحص كل
            المفاتيح أو لصق مفتاح مجاني جديد وإعادة تنفيذ نفس الطلب تلقائياً.
          </li>
        </ol>
      </section>

      {/* Cloudflare Workers + Static Assets Deployment Guide */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          خطوات النشر المجاني على Cloudflare (Workers + Static Assets)
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          المشروع مجهز بملفي <code className="font-mono">wrangler.jsonc</code> و
          <code className="font-mono">worker/index.ts</code> لتشغيل واجهة المتجر وجميع مسارات الذكاء
          الاصطناعي والأدمن مباشرة على الخطة المجانية في Cloudflare.
        </p>
        <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          <li>
            أمر البناء <code className="font-mono">npm run build</code> وأمر النشر{' '}
            <code className="font-mono">npx wrangler deploy</code>.
          </li>
          <li>
            من إعدادات العامل في Cloudflare اذهب إلى{' '}
            <strong>Settings &gt; Variables and Secrets</strong> وأضف كلمة مرور الأدمن{' '}
            <code className="font-mono">ADMIN_PASSWORD</code> مع أي مفتاح AI مجاني تفضله (مثل{' '}
            <code className="font-mono">GROQ_API_KEY</code> أو{' '}
            <code className="font-mono">OPENROUTER_API_KEY</code>).
          </li>
          <li>
            لمزامنة جوجل عبر Firebase بعد النشر، أضف رابط موقعك على Cloudflare داخل{' '}
            <strong>Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</strong>.
          </li>
        </ol>
      </section>
    </div>
  );
}
