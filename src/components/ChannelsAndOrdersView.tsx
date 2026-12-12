import React, { useState } from 'react';
import {
  MessageCircle,
  Share2,
  Send,
  Copy,
  Check,
  Volume2,
  VolumeX,
  CheckCircle2,
  Clock,
  Trash2,
} from 'lucide-react';
import {
  type AiProvider,
  type CustomerInquiryItem,
  type OrderStatus,
  type ProductItem,
  type SocialChannel,
  type StoreCurrency,
  type StoreOrderItem,
  type StoreProfileItem,
  type VoiceName,
  generateSafeId,
} from '../lib/firebase';

interface ChannelsAndOrdersViewProps {
  adminToken: string | null;
  googleUserEmail: string | null;
  authReady: boolean;
  authBusy: boolean;
  onGoogleAuthAction: () => void;
  storeProfile: StoreProfileItem;
  onSaveStoreProfile: (next: StoreProfileItem) => Promise<void>;
  products: ProductItem[];
  orders: StoreOrderItem[];
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  inquiries: CustomerInquiryItem[];
  onSaveInquiry: (item: Omit<CustomerInquiryItem, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onDeleteInquiry: (id: string) => Promise<void>;
  provider: AiProvider;
  voiceName: VoiceName;
  whatsappWebhookConfigured: boolean;
}

const SAMPLE_CUSTOMER_MESSAGES: Array<{
  channel: SocialChannel;
  customerName: string;
  message: string;
}> = [
  {
    channel: 'whatsapp',
    customerName: 'أحمد محمود',
    message: 'السلام عليكم، هل الساعة الذكية التيتانيوم متوفرة حالياً وبكم سعرها؟',
  },
  {
    channel: 'facebook',
    customerName: 'سارة علي',
    message: 'لو سمحتي عاوزة أعرف تفاصيل الشنطة الجلد الطبيعية وهل ينفع أحط فيها لابتوب؟',
  },
  {
    channel: 'whatsapp',
    customerName: 'خالد حسن',
    message: 'عاوز سماعة استوديو عازلة للضوضاء، التوصيل بياخد قد إيه والدفع إزاي؟',
  },
];

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'طلب جديد',
  confirmed: 'تم التأكيد',
  shipped: 'تم الشحن',
};

export function ChannelsAndOrdersView({
  adminToken,
  googleUserEmail,
  authReady,
  authBusy,
  onGoogleAuthAction,
  storeProfile,
  onSaveStoreProfile,
  products,
  orders,
  onUpdateOrderStatus,
  inquiries,
  onSaveInquiry,
  onDeleteInquiry,
  provider,
  voiceName,
  whatsappWebhookConfigured,
}: ChannelsAndOrdersViewProps) {
  const [subTab, setSubTab] = useState<'replies' | 'channels' | 'orders'>('replies');

  // Customer Reply Studio state
  const [channel, setChannel] = useState<SocialChannel>('whatsapp');
  const [customerName, setCustomerName] = useState('');
  const [customerMessage, setCustomerMessage] = useState('');
  const [generatedReply, setGeneratedReply] = useState('');
  const [generatingReply, setGeneratingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [copiedReply, setCopiedReply] = useState(false);
  const [speakingReply, setSpeakingReply] = useState(false);

  // Store & Social Channel Settings state
  const [storeName, setStoreName] = useState(storeProfile.storeName);
  const [storeTagline, setStoreTagline] = useState(storeProfile.storeTagline);
  const [currency, setCurrency] = useState<StoreCurrency>(storeProfile.currency);
  const [whatsappNumber, setWhatsappNumber] = useState(storeProfile.whatsappNumber);
  const [facebookPageUrl, setFacebookPageUrl] = useState(storeProfile.facebookPageUrl);
  const [messengerHandle, setMessengerHandle] = useState(storeProfile.messengerHandle);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  const handleGenerateReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerMessage.trim() || generatingReply) return;

    setGeneratingReply(true);
    setReplyError(null);
    try {
      const res = await fetch('/api/store/customer-reply', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken || ''}`,
        },
        body: JSON.stringify({
          customerMessage: customerMessage.trim(),
          channel,
          customerName: customerName.trim() || 'عميلنا العزيز',
          storeName: storeProfile.storeName,
          currency: storeProfile.currency,
          provider,
          catalog: products.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            price: p.price,
            stock: p.stock,
            description: p.description,
          })),
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'تعذر صياغة الرد.');
      }

      setGeneratedReply(data.reply);
      await onSaveInquiry({
        id: generateSafeId('inq'),
        ownerId: storeProfile.uid,
        channel,
        customerName: customerName.trim() || 'عميل',
        customerMessage: customerMessage.trim(),
        aiReply: data.reply,
        status: 'replied',
      });
    } catch (err) {
      setReplyError(err instanceof Error ? err.message : 'حدث خطأ.');
    } finally {
      setGeneratingReply(false);
    }
  };

  const handleSpeakReply = async () => {
    if (!generatedReply.trim()) return;
    if (speakingReply) {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      setSpeakingReply(false);
      return;
    }

    setSpeakingReply(true);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: generatedReply, voiceName }),
      });
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!res.ok || !data.audioBase64) throw new Error('TTS unavailable');
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audio.onended = () => setSpeakingReply(false);
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(generatedReply.slice(0, 600));
        utter.lang = 'ar-SA';
        utter.onend = () => setSpeakingReply(false);
        window.speechSynthesis.speak(utter);
      } else {
        setSpeakingReply(false);
      }
    }
  };

  const getWhatsAppShareUrl = (text: string) => {
    const cleanNum = whatsappNumber.replace(/[^\d]/g, '');
    return cleanNum
      ? `https://wa.me/${cleanNum}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const getFacebookMessengerUrl = () => {
    if (messengerHandle.trim()) {
      return `https://m.me/${messengerHandle.trim().replace(/^@/, '')}`;
    }
    return facebookPageUrl.trim() || 'https://www.facebook.com';
  };

  const handleSaveSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSaved(false);
    try {
      await onSaveStoreProfile({
        uid: storeProfile.uid,
        storeName: storeName.trim() || storeProfile.storeName,
        storeTagline: storeTagline.trim(),
        currency,
        whatsappNumber: whatsappNumber.trim(),
        facebookPageUrl: facebookPageUrl.trim(),
        messengerHandle: messengerHandle.trim(),
      });
      setSettingsSaved(true);
      window.setTimeout(() => setSettingsSaved(false), 2500);
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            إدارة العملاء وقنوات فيسبوك وواتساب
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            ردود ذكية من كتالوج متجرك الفعلي، ربط قنوات التواصل، ومتابعة الطلبات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onGoogleAuthAction}
            disabled={!authReady || authBusy}
            className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-lg transition-colors whitespace-nowrap"
          >
            {googleUserEmail ? `مزامنة السحابة (${googleUserEmail})` : 'ربط حساب جوجل لحفظ السحابة'}
          </button>

        <div className="flex items-center gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('replies')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'replies'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            الرد على العملاء
          </button>
          <button
            type="button"
            onClick={() => setSubTab('channels')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'channels'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            ربط فيسبوك وواتساب
          </button>
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap tabular-nums ${
              subTab === 'orders'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            الطلبات ({orders.length})
          </button>
        </div>
        </div>
      </div>

      {/* Sub-Tab 1: Smart Customer Replies */}
      {subTab === 'replies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleGenerateReply}
            className="lg:col-span-6 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold">تجهيز رد ذكي للعميل</h2>

            <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-slate-800 rounded-lg">
              {(['whatsapp', 'facebook', 'storefront'] as SocialChannel[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setChannel(ch)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    channel === ch
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {ch === 'whatsapp' ? 'واتساب' : ch === 'facebook' ? 'فيسبوك' : 'المتجر'}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-500">رسائل عملاء شائعة للتجربة</span>
              <div className="space-y-1">
                {SAMPLE_CUSTOMER_MESSAGES.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setChannel(sample.channel);
                      setCustomerName(sample.customerName);
                      setCustomerMessage(sample.message);
                    }}
                    className="w-full text-right text-xs text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 py-1 truncate block"
                  >
                    + ({sample.channel === 'whatsapp' ? 'واتساب' : 'فيسبوك'}) {sample.message}
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="اسم العميل (اختياري)"
              className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />

            <textarea
              required
              rows={4}
              value={customerMessage}
              onChange={(e) => setCustomerMessage(e.target.value)}
              placeholder="الصق رسالة العميل من واتساب أو تعليق فيسبوك هنا..."
              className="w-full p-3 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />

            {replyError && (
              <div className="text-xs text-rose-600 dark:text-rose-400">{replyError}</div>
            )}

            <button
              type="submit"
              disabled={!customerMessage.trim() || generatingReply}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-xl transition-colors"
            >
              <Send className="w-4 h-4" />
              {generatingReply ? 'جاري صياغة الرد...' : 'توليد الرد من كتالوج المتجر'}
            </button>

            {generatedReply && (
              <div className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-3">
                <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                  الرد المقترح للعميل
                </div>
                <textarea
                  rows={4}
                  value={generatedReply}
                  onChange={(e) => setGeneratedReply(e.target.value)}
                  className="w-full p-2.5 text-sm bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={getWhatsAppShareUrl(generatedReply)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    إرسال عبر واتساب
                  </a>
                  <a
                    href={getFacebookMessengerUrl()}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => navigator.clipboard.writeText(generatedReply).catch(() => {})}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    نسخ وفتح فيسبوك
                  </a>
                  <button
                    type="button"
                    onClick={handleSpeakReply}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                  >
                    {speakingReply ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    {speakingReply ? 'إيقاف' : 'استماع'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(generatedReply).catch(() => {});
                      setCopiedReply(true);
                      window.setTimeout(() => setCopiedReply(false), 1500);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                  >
                    {copiedReply ? (
                      <Check className="w-3.5 h-3.5 text-teal-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    نسخ
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Inquiry History */}
          <div className="lg:col-span-6 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="text-base font-bold tabular-nums">
              سجل استفسارات العملاء ({inquiries.length})
            </h2>
            {inquiries.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                سيظهر هنا سجل رسائل العملاء والردود الجاهزة المحفوظة في Firestore.
              </p>
            ) : (
              <div className="space-y-3 max-h-[540px] overflow-y-auto">
                {inquiries.map((inq) => (
                  <div
                    key={inq.id}
                    className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>
                        {inq.customerName} ·{' '}
                        {inq.channel === 'whatsapp'
                          ? 'واتساب'
                          : inq.channel === 'facebook'
                            ? 'فيسبوك'
                            : 'المتجر'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteInquiry(inq.id)}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      سؤال العميل: {inq.customerMessage}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed pt-1 border-t border-stone-200 dark:border-slate-800">
                      الرد: {inq.aiReply}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Store Branding & Facebook / WhatsApp Channels */}
      {subTab === 'channels' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveSettingsSubmit}
            className="lg:col-span-7 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-base font-bold">بيانات المتجر وروابط فيسبوك وواتساب</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">اسم المتجر</label>
                <input
                  required
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">العملة</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as StoreCurrency)}
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="EGP">جنيه مصري (EGP)</option>
                  <option value="SAR">ريال سعودي (SAR)</option>
                  <option value="USD">دولار أمريكي (USD)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">وصف المتجر (يظهر في الواجهة)</label>
              <input
                type="text"
                value={storeTagline}
                onChange={(e) => setStoreTagline(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">
                  رقم واتساب للأعمال (بصيغة دولية مثل 2010xxxxxxxx)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="201012345678"
                  className="w-full px-3 py-2 text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  معرّف فيسبوك ماسنجر (m.me/username)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={messengerHandle}
                  onChange={(e) => setMessengerHandle(e.target.value)}
                  placeholder="your.store.page"
                  className="w-full px-3 py-2 text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">رابط صفحة فيسبوك</label>
              <input
                type="url"
                dir="ltr"
                value={facebookPageUrl}
                onChange={(e) => setFacebookPageUrl(e.target.value)}
                placeholder="https://facebook.com/yourpage"
                className="w-full px-3 py-2 text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
              >
                {savingSettings ? 'جاري الحفظ...' : 'حفظ إعدادات المتجر'}
              </button>
              {settingsSaved && (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  تم الحفظ بنجاح
                </span>
              )}
            </div>
          </form>

          <div className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">الربط الآلي مع Meta Webhook</h2>
              {whatsappWebhookConfigured ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  مفعّل
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                  <Clock className="w-4 h-4" />
                  اختياري عبر الخادم
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              يعمل الربط المباشر عبر روابط <code className="font-mono">wa.me</code> و
              <code className="font-mono">m.me</code> فوراً بدون أي تكلفة. وإذا أردت استقبال والرد
              تلقائياً عبر WhatsApp Cloud API، أضف المتغيرات التالية في{' '}
              <strong>Settings &gt; Secrets</strong>:
            </p>
            <div dir="ltr" className="p-3 bg-stone-100 dark:bg-slate-950 rounded-lg text-xs font-mono space-y-1">
              <div>WEBHOOK: /api/webhooks/meta</div>
              <div>META_VERIFY_TOKEN</div>
              <div>WHATSAPP_ACCESS_TOKEN</div>
              <div>WHATSAPP_PHONE_NUMBER_ID</div>
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Store Orders */}
      {subTab === 'orders' && (
        <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
          {orders.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              لا توجد طلبات مسجلة بعد. ستظهر الطلبات هنا بمجرد إتمام العميل للطلب من سلة المتجر.
            </div>
          ) : (
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-stone-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-3 px-4">العميل</th>
                  <th className="py-3 px-4">الهاتف والعنوان</th>
                  <th className="py-3 px-4">المنتجات</th>
                  <th className="py-3 px-4">الإجمالي</th>
                  <th className="py-3 px-4">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 text-sm">
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="py-3.5 px-4 font-semibold whitespace-nowrap">
                      {order.customerName}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                      <div className="tabular-nums">{order.customerPhone}</div>
                      <div className="text-slate-500">{order.customerAddress}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-300 max-w-xs">
                      {order.itemsSummary}
                    </td>
                    <td className="py-3.5 px-4 font-bold tabular-nums whitespace-nowrap">
                      {order.totalAmount} {order.currency}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <select
                        disabled={order.status === 'shipped'}
                        value={order.status}
                        onChange={(e) =>
                          onUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                        }
                        className="px-2.5 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
                      >
                        {(['new', 'confirmed', 'shipped'] as OrderStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
