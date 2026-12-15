import { CheckCircle2, Clock } from 'lucide-react';

interface FreeStackGuideProps {
  groqConfigured: boolean;
  geminiConfigured: boolean;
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
  firestoreConnected,
}: FreeStackGuideProps) {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <section className="space-y-3">
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
          دليل البنية المجانية وقاعدة البيانات
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
          يعمل هذا التطبيق حالياً ببنية مجانية بالكامل تجمع بين الذكاء الاصطناعي التفاعلي، تحويل
          الصوت، توليد الصور، وحفظ المحادثات سحابياً.
        </p>
      </section>

      {/* Live Stack Status */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Gemini 4 Flash + الصوت</h2>
            {geminiConfigured ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                جاهز
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                <Clock className="w-4 h-4" />
                بانتظار المفتاح
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            يشغّل المحادثة، تحويل الصوت إلى نص، الرد الصوتي، ورسم الفيكتور مجاناً من الخادم.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Groq Llama 3.3 + Whisper</h2>
            {groqConfigured ? (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                مفعّل
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                <Clock className="w-4 h-4" />
                غير مضاف بعد
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            يدعم سرعة استجابة فائقة عبر مفتاح Groq المجاني عند إضافته في الأسرار.
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Firebase Firestore</h2>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              {firestoreConnected ? 'متصل' : 'مهيأ'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            يحفظ المحادثات وتفضيلاتك وسجل أوامر الصور بأمان كامل لكل مستخدم.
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

      {/* How to plug in free Groq API key safely */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          خطوات تفعيل مفتاح Groq المجاني الخاص بك بأمان
        </h2>
        <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          <li>
            افتح لوحة <strong>Settings &gt; Secrets</strong> في المنصة بدلاً من وضع المفتاح داخل
            المتصفح.
          </li>
          <li>
            أضف متغيراً جديداً باسم <code className="font-mono text-teal-600 dark:text-teal-400">GROQ_API_KEY</code>{' '}
            والصق مفتاح Groq المجاني الخاص بك.
          </li>
          <li>
            ارجع إلى تبويب <strong>المحادثة</strong> واختر <strong>Groq Llama 3.3</strong> لتعمل
            المحادثة وتحويل الصوت عبر <code className="font-mono">whisper-large-v3-turbo</code>{' '}
            بسرعة Groq الفائقة.
          </li>
        </ol>
      </section>

      {/* Cloudflare Workers + Static Assets Deployment Guide */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          خطوات النشر المجاني على Cloudflare (Workers + Static Assets)
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          المشروع مجهز الآن بملفي <code className="font-mono">wrangler.jsonc</code> و
          <code className="font-mono">worker/index.ts</code> لتشغيل واجهة المتجر وجميع مسارات الذكاء
          الاصطناعي والأدمن مباشرة على الخطة المجانية في Cloudflare.
        </p>
        <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
          <li>
            ارفع الكود إلى مستودع GitHub أو نفّذ محلياً{' '}
            <code className="font-mono text-teal-600 dark:text-teal-400">npm run build && npx wrangler deploy</code>{' '}
            (في لوحة Cloudflare Workers &amp; Pages اربط المستودع بأمر البناء{' '}
            <code className="font-mono">npm run build</code> وأمر النشر{' '}
            <code className="font-mono">npx wrangler deploy</code>).
          </li>
          <li>
            من إعدادات العامل في Cloudflare اذهب إلى{' '}
            <strong>Settings &gt; Variables and Secrets</strong> وأضف الأسرار:{' '}
            <code className="font-mono">GEMINI_API_KEY</code> و
            <code className="font-mono">GROQ_API_KEY</code> و
            <code className="font-mono">ADMIN_PASSWORD</code> و
            <code className="font-mono">SESSION_SECRET</code>.
          </li>
          <li>
            لمزامنة جوجل عبر Firebase بعد النشر، أضف رابط موقعك على Cloudflare (مثل{' '}
            <code className="font-mono">eissa-aly-store.your-subdomain.workers.dev</code>) داخل{' '}
            <strong>Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</strong>.
          </li>
        </ol>
      </section>
    </div>
  );
}
