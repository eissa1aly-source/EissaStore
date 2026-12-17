import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  MessageCircle,
  Share2,
  Send,
  Copy,
  Check,
  Volume2,
  VolumeX,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FlaskConical,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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
import { AdminVaultPanel } from './AdminVaultPanel';
import { TokenInputWithPaste } from './TokenInputWithPaste';
import { QuickAiKeyPromptCard } from './QuickAiKeyPromptCard';
import { isAiKeyRequiredClientError, safeParseJsonResponse } from '../lib/mediaProcessing';
import { adminFetch } from '../lib/adminSession';

interface ChannelsAndOrdersViewProps {
  adminToken: string | null;
  googleUser?: User | null;
  googleUserEmail: string | null;
  authReady: boolean;
  authBusy: boolean;
  onGoogleAuthAction: () => void;
  onConnectGoogleDrive?: () => Promise<string | null>;
  onOpenFreeCloudTab?: () => void;
  storeProfile: StoreProfileItem;
  onSaveStoreProfile: (next: StoreProfileItem) => Promise<void>;
  products: ProductItem[];
  orders: StoreOrderItem[];
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  inquiries: CustomerInquiryItem[];
  onSaveInquiry: (item: Omit<CustomerInquiryItem, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onDeleteInquiry: (id: string) => Promise<void>;
  provider: AiProvider | 'openai_compatible';
  voiceName: VoiceName;
  whatsappWebhookConfigured: boolean;
  firebaseMetrics: {
    connected: boolean;
    usedBytes: number;
    recordCount: number;
  };
  onVaultChanged: () => Promise<void> | void;
  onAdminTokenRefreshed?: (token: string) => void;
  onAdminSessionInvalid?: () => void;
  onIssueInvoiceFromOrder?: (order: StoreOrderItem) => void;
}

type ReplyTone = 'egyptian_warm' | 'egyptian_fast' | 'formal_warm';

interface PublicMetaChannelsView {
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

interface ChannelConnectionCheckResult {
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
  channelTokens?: PublicMetaChannelsView;
}

const SAMPLE_CUSTOMER_MESSAGES: Array<{
  channel: SocialChannel;
  customerName: string;
  message: string;
}> = [
  {
    channel: 'whatsapp',
    customerName: 'أحمد محمود',
    message: 'السلام عليكم، لو سمحت الساعة الذكية متوفرة عندكم وبكام؟ والتوصيل للقاهرة قد إيه؟',
  },
  {
    channel: 'facebook',
    customerName: 'سارة علي',
    message: 'مساء الخير يا فندم، كنت بسأل عن الشنطة الجلد وألوانها ولو حبيت أطلبها النهاردة',
  },
  {
    channel: 'whatsapp',
    customerName: 'خالد حسن',
    message: 'عاوز حاجة شيك تنفع هدية لوالدتي وتكون بسعر حلو، ترشحلي إيه من المتجر؟',
  },
];

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'طلب جديد',
  confirmed: 'تم التأكيد',
  shipped: 'تم الشحن',
};

export function ChannelsAndOrdersView({
  adminToken,
  googleUser = null,
  googleUserEmail,
  authReady,
  authBusy,
  onGoogleAuthAction,
  onConnectGoogleDrive,
  onOpenFreeCloudTab,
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
  firebaseMetrics,
  onVaultChanged,
  onAdminTokenRefreshed,
  onAdminSessionInvalid,
  onIssueInvoiceFromOrder,
}: ChannelsAndOrdersViewProps) {
  const [subTab, setSubTab] = useState<'replies' | 'channels' | 'orders' | 'vault'>('replies');

  // Customer Reply Studio state
  const [channel, setChannel] = useState<SocialChannel>('whatsapp');
  const [replyTone, setReplyTone] = useState<ReplyTone>('egyptian_warm');
  const [customerName, setCustomerName] = useState('');
  const [customerMessage, setCustomerMessage] = useState('');
  const [generatedReply, setGeneratedReply] = useState('');
  const [generatingReply, setGeneratingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyKeyRequired, setReplyKeyRequired] = useState<string | null>(null);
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

  // Meta Encrypted Tokens & Connection Testing Suite state
  const [metaTokensView, setMetaTokensView] = useState<PublicMetaChannelsView | null>(null);
  const [metaVerifyInput, setMetaVerifyInput] = useState('');
  const [waAccessTokenInput, setWaAccessTokenInput] = useState('');
  const [waPhoneIdInput, setWaPhoneIdInput] = useState('');
  const [fbPageTokenInput, setFbPageTokenInput] = useState('');
  const [fbPageIdInput, setFbPageIdInput] = useState('');
  const [showMetaSecrets, setShowMetaSecrets] = useState(false);
  const [showVerifyField, setShowVerifyField] = useState(false);
  const [showWaTokenField, setShowWaTokenField] = useState(false);
  const [showFbTokenField, setShowFbTokenField] = useState(false);
  const [savingMetaTokens, setSavingMetaTokens] = useState(false);
  const [metaTokenNotice, setMetaTokenNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [testingChannels, setTestingChannels] = useState(false);
  const [channelTestResult, setChannelTestResult] = useState<ChannelConnectionCheckResult | null>(null);
  const [channelTestErr, setChannelTestErr] = useState<string | null>(null);
  const [webhookCopied, setWebhookCopied] = useState(false);

  // Send Test WhatsApp Message state
  const [testWaRecipient, setTestWaRecipient] = useState(storeProfile.whatsappNumber || '');
  const [testWaMsg, setTestWaMsg] = useState('');
  const [sendingTestWa, setSendingTestWa] = useState(false);
  const [testWaOutcome, setTestWaOutcome] = useState<{
    ok: boolean;
    text: string;
    fallbackLink?: string;
  } | null>(null);

  // Webhook Simulation state
  const [simChannel, setSimChannel] = useState<'whatsapp' | 'facebook'>('whatsapp');
  const [simMessage, setSimMessage] = useState(
    'السلام عليكم، لو سمحت إيه العروض المتاحة عندكم النهاردة وأسعار الشحن؟',
  );
  const [simRunning, setSimRunning] = useState(false);
  const [simOutcome, setSimOutcome] = useState<{
    reply: string;
    providerUsed: string;
    webhookStatus: string;
    simulatedMetaPayload: unknown;
  } | null>(null);

  useEffect(() => {
    setStoreName(storeProfile.storeName);
    setStoreTagline(storeProfile.storeTagline);
    setCurrency(storeProfile.currency);
    setWhatsappNumber(storeProfile.whatsappNumber);
    setFacebookPageUrl(storeProfile.facebookPageUrl);
    setMessengerHandle(storeProfile.messengerHandle);
    setTestWaRecipient((prev) => prev || storeProfile.whatsappNumber || '');
  }, [storeProfile]);

  const fetchMetaChannelsView = useCallback(async () => {
    try {
      const res = await adminFetch(
        '/api/admin/vault/meta-channels',
        { method: 'GET' },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      if (res.status === 401) {
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as PublicMetaChannelsView;
        setMetaTokensView(data);
        if (data.whatsappPhoneNumberId) setWaPhoneIdInput((p) => p || data.whatsappPhoneNumberId);
        if (data.facebookPageId) setFbPageIdInput((p) => p || data.facebookPageId);
      }
    } catch {
      // ignore initial check errors
    }
  }, [adminToken, onAdminTokenRefreshed, onAdminSessionInvalid]);

  useEffect(() => {
    if (subTab === 'channels') {
      fetchMetaChannelsView();
    }
  }, [subTab, fetchMetaChannelsView]);

  const handleSaveMetaTokens = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingMetaTokens) return;
    setSavingMetaTokens(true);
    setMetaTokenNotice(null);
    try {
      const res = await adminFetch(
        '/api/admin/vault/meta-channels',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            metaVerifyToken: metaVerifyInput.trim() || undefined,
            whatsappAccessToken: waAccessTokenInput.trim() || undefined,
            whatsappPhoneNumberId: waPhoneIdInput.trim() || undefined,
            facebookPageAccessToken: fbPageTokenInput.trim() || undefined,
            facebookPageId: fbPageIdInput.trim() || undefined,
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      if (res.status === 401) {
        return;
      }
      const data = (await res.json()) as PublicMetaChannelsView & { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ توكينات Meta.');
      setMetaTokensView(data);
      setMetaVerifyInput('');
      setWaAccessTokenInput('');
      setFbPageTokenInput('');
      await onVaultChanged();
      setMetaTokenNotice({
        type: 'ok',
        text: 'تم تشفير وحفظ بيانات الربط على الخادم بنجاح. يمكنك الآن تشغيل الاختبار المباشر.',
      });
    } catch (err) {
      setMetaTokenNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'فشل حفظ بيانات Meta.',
      });
    } finally {
      setSavingMetaTokens(false);
    }
  };

  const handleRunChannelTests = async () => {
    if (testingChannels) return;
    setTestingChannels(true);
    setChannelTestErr(null);
    try {
      const res = await adminFetch(
        '/api/admin/channels/test',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            whatsappNumber,
            facebookPageUrl,
            messengerHandle,
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      if (res.status === 401) {
        return;
      }
      const data = (await res.json()) as ChannelConnectionCheckResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'تعذر تشغيل فحص القنوات.');
      setChannelTestResult(data);
      if (data.channelTokens) setMetaTokensView(data.channelTokens);
    } catch (err) {
      setChannelTestErr(err instanceof Error ? err.message : 'حدث خطأ أثناء فحص الاتصالات.');
    } finally {
      setTestingChannels(false);
    }
  };

  const handleSendTestWhatsapp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingTestWa) return;
    setSendingTestWa(true);
    setTestWaOutcome(null);
    try {
      const res = await adminFetch(
        '/api/admin/channels/send-test-whatsapp',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            toPhone: testWaRecipient.trim() || whatsappNumber.trim(),
            messageText: testWaMsg.trim(),
            storeName: storeProfile.storeName,
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      if (res.status === 401) {
        return;
      }
      const data = (await res.json()) as {
        sentViaCloudApi?: boolean;
        fallbackLink?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'تعذر إرسال رسالة التجربة.');
      setTestWaOutcome({
        ok: true,
        text: data.message || 'تم تجهيز رسالة التجربة بنجاح.',
        fallbackLink: data.fallbackLink,
      });
    } catch (err) {
      setTestWaOutcome({
        ok: false,
        text: err instanceof Error ? err.message : 'تعذر إرسال رسالة التجربة.',
      });
    } finally {
      setSendingTestWa(false);
    }
  };

  const runSimulateWebhook = async () => {
    if (!simMessage.trim() || simRunning) return;
    setSimRunning(true);
    setChannelTestErr(null);
    setReplyKeyRequired(null);
    try {
      const res = await adminFetch(
        '/api/admin/channels/simulate-webhook',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            channel: simChannel,
            customerName: 'أحمد (تجربة)',
            customerMessage: simMessage.trim(),
            storeName: storeProfile.storeName,
            currency: storeProfile.currency,
            provider,
            tone: replyTone,
            catalog: products.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
              price: p.price,
              stock: p.stock,
              description: p.description,
            })),
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      if (res.status === 401) {
        return;
      }
      const data = await safeParseJsonResponse<{
        reply?: string;
        providerUsed?: string;
        webhookStatus?: string;
        simulatedMetaPayload?: unknown;
      }>(res, 'فشل محاكاة الرد التلقائي.');
      if (!data.reply) throw new Error('فشل محاكاة الرد التلقائي.');
      setSimOutcome({
        reply: data.reply,
        providerUsed: data.providerUsed || provider,
        webhookStatus: data.webhookStatus || 'simulation_only_no_token',
        simulatedMetaPayload: data.simulatedMetaPayload,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر محاكاة رسالة العميل.';
      if (isAiKeyRequiredClientError(err)) {
        setReplyKeyRequired(msg);
      } else {
        setChannelTestErr(msg);
      }
    } finally {
      setSimRunning(false);
    }
  };

  const handleSimulateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSimulateWebhook();
  };

  const runGenerateReply = async () => {
    if (!customerMessage.trim() || generatingReply) return;

    setGeneratingReply(true);
    setReplyError(null);
    setReplyKeyRequired(null);
    try {
      const res = await adminFetch(
        '/api/store/customer-reply',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            customerMessage: customerMessage.trim(),
            channel,
            customerName: customerName.trim() || 'عميلنا العزيز',
            storeName: storeProfile.storeName,
            currency: storeProfile.currency,
            provider,
            tone: replyTone,
            catalog: products.map((p) => ({
              id: p.id,
              name: p.name,
              category: p.category,
              price: p.price,
              stock: p.stock,
              description: p.description,
            })),
          }),
        },
        {
          adminToken,
          onTokenRefreshed: onAdminTokenRefreshed,
          onSessionInvalid: onAdminSessionInvalid,
        },
      );
      const data = await safeParseJsonResponse<{ reply?: string }>(res, 'تعذر صياغة الرد.');
      if (!data.reply) {
        throw new Error('تعذر صياغة الرد.');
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
      const msg = err instanceof Error ? err.message : 'حدث خطأ.';
      if (isAiKeyRequiredClientError(err)) {
        setReplyKeyRequired(msg);
      } else {
        setReplyError(msg);
      }
    } finally {
      setGeneratingReply(false);
    }
  };

  const handleGenerateReply = async (e: React.FormEvent) => {
    e.preventDefault();
    await runGenerateReply();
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
          <button
            type="button"
            onClick={() => setSubTab('vault')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
              subTab === 'vault'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            المفاتيح وقواعد البيانات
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
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">تجهيز رد ذكي للعميل</h2>
              <button
                type="button"
                onClick={() => setSubTab('channels')}
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                تجربة اتصالات واتساب وفيسبوك ←
              </button>
            </div>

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

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                أسلوب ونبرة الرد بالذكاء الاصطناعي
              </label>
              <select
                value={replyTone}
                onChange={(e) => setReplyTone(e.target.value as ReplyTone)}
                className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              >
                <option value="egyptian_warm">
                  مصري دافئ ومحبّ (راحة وتعاون وودّ 🤍🤝🌿)
                </option>
                <option value="egyptian_fast">
                  مصري عملي وسريع (ترحيب وإنجاز ✨🤝)
                </option>
                <option value="formal_warm">
                  عربي فصيح راقٍ (ودّ وراحة واطمئنان ☕🤍)
                </option>
              </select>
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

            {replyKeyRequired && (
              <QuickAiKeyPromptCard
                isAdmin={true}
                adminToken={adminToken}
                errorText={replyKeyRequired}
                onDismiss={() => setReplyKeyRequired(null)}
                onVaultChanged={onVaultChanged}
                onAdminTokenRefreshed={onAdminTokenRefreshed}
                onAdminSessionInvalid={onAdminSessionInvalid}
                onKeyReady={async () => {
                  setReplyKeyRequired(null);
                  if (customerMessage.trim()) await runGenerateReply();
                }}
              />
            )}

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

      {/* Sub-Tab 2: Store Branding, Facebook / WhatsApp Channels & Live Connection Tester */}
      {subTab === 'channels' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 space-y-6">
              <form
                onSubmit={handleSaveSettingsSubmit}
                className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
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

              {/* Encrypted Meta Cloud API & Facebook Page Tokens Form */}
              <form
                onSubmit={handleSaveMetaTokens}
                className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <h2 className="text-base font-bold">توكينات الربط الآلي (Meta Cloud API)</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMetaSecrets((p) => !p)}
                    className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"
                  >
                    {showMetaSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {showMetaSecrets ? 'إخفاء' : 'إظهار'}
                  </button>
                </div>

                <p className="text-xs text-slate-500 leading-relaxed">
                  اختياري للرد التلقائي عبر الخادم: تُحفظ التوكينات مشفرة بتشفير AES-256-GCM ولا تعود
                  للمتصفح أبداً. (الروابط المباشرة wa.me و m.me تعمل فوراً بدون أي توكين).
                </p>

                {metaTokensView && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] p-2.5 bg-stone-50 dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800">
                    <div>
                      <span className="text-slate-500 block">Verify Token</span>
                      <span className="font-mono font-semibold">
                        {metaTokensView.verifyTokenConfigured ? metaTokensView.maskedVerifyToken : 'غير مضبوط'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">WhatsApp API</span>
                      <span className="font-mono font-semibold">
                        {metaTokensView.whatsappTokenConfigured
                          ? metaTokensView.maskedWhatsappToken
                          : 'غير مضبوط'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Facebook Page</span>
                      <span className="font-mono font-semibold">
                        {metaTokensView.facebookTokenConfigured
                          ? metaTokensView.maskedFacebookToken
                          : 'غير مضبوط'}
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">META_VERIFY_TOKEN</label>
                    <TokenInputWithPaste
                      value={metaVerifyInput}
                      onChangeValue={setMetaVerifyInput}
                      isSecret
                      showSecret={showMetaSecrets || showVerifyField}
                      onToggleSecret={() => setShowVerifyField((p) => !p)}
                      placeholder="اتركه فارغاً للإبقاء على الحالي"
                      className="text-xs"
                      ariaLabel="META_VERIFY_TOKEN"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">WHATSAPP_PHONE_NUMBER_ID</label>
                    <TokenInputWithPaste
                      value={waPhoneIdInput}
                      onChangeValue={setWaPhoneIdInput}
                      placeholder="مثال: 109876543210123"
                      className="text-xs"
                      ariaLabel="WHATSAPP_PHONE_NUMBER_ID"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">WHATSAPP_ACCESS_TOKEN</label>
                  <TokenInputWithPaste
                    value={waAccessTokenInput}
                    onChangeValue={setWaAccessTokenInput}
                    isSecret
                    showSecret={showMetaSecrets || showWaTokenField}
                    onToggleSecret={() => setShowWaTokenField((p) => !p)}
                    placeholder="EAA... (اتركه فارغاً للإبقاء على التوكن الحالي)"
                    className="text-xs"
                    ariaLabel="WHATSAPP_ACCESS_TOKEN"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">FACEBOOK_PAGE_ACCESS_TOKEN</label>
                    <TokenInputWithPaste
                      value={fbPageTokenInput}
                      onChangeValue={setFbPageTokenInput}
                      isSecret
                      showSecret={showMetaSecrets || showFbTokenField}
                      onToggleSecret={() => setShowFbTokenField((p) => !p)}
                      placeholder="EAA..."
                      className="text-xs"
                      ariaLabel="FACEBOOK_PAGE_ACCESS_TOKEN"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">FACEBOOK_PAGE_ID (اختياري)</label>
                    <TokenInputWithPaste
                      value={fbPageIdInput}
                      onChangeValue={setFbPageIdInput}
                      placeholder="معرّف الصفحة الرقمي"
                      className="text-xs"
                      ariaLabel="FACEBOOK_PAGE_ID"
                    />
                  </div>
                </div>

                {metaTokenNotice && (
                  <div
                    className={`text-xs p-2.5 rounded-lg border ${
                      metaTokenNotice.type === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {metaTokenNotice.text}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
                    تشفير خادمي محمي
                  </span>
                  <button
                    type="submit"
                    disabled={savingMetaTokens}
                    className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-teal-700 hover:opacity-90 rounded-xl transition-opacity"
                  >
                    {savingMetaTokens ? 'جاري التشفير والحفظ...' : 'حفظ التوكينات مشفرة'}
                  </button>
                </div>
              </form>
            </div>

            {/* Right Column: Live Interactive WhatsApp & Facebook Connection Tester */}
            <div className="lg:col-span-6 space-y-6">
              <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Activity className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                    <h2 className="text-base font-bold">اختبار اتصالات واتساب وفيسبوك المباشر</h2>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunChannelTests}
                    disabled={testingChannels}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testingChannels ? 'animate-spin' : ''}`} />
                    {testingChannels ? 'جاري الفحص...' : 'اختبار الاتصال الآن'}
                  </button>
                </div>

                {/* Webhook URL copy box */}
                <div className="p-3 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500">رابط Meta Webhook للنسخ في مطوري فيسبوك وواتساب</div>
                    <div dir="ltr" className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                      {typeof window !== 'undefined'
                        ? `${window.location.origin}/api/webhooks/meta`
                        : '/api/webhooks/meta'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const url =
                        typeof window !== 'undefined'
                          ? `${window.location.origin}/api/webhooks/meta`
                          : '/api/webhooks/meta';
                      navigator.clipboard.writeText(url).catch(() => {});
                      setWebhookCopied(true);
                      window.setTimeout(() => setWebhookCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg shrink-0"
                  >
                    {webhookCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {webhookCopied ? 'تم النسخ' : 'نسخ الرابط'}
                  </button>
                </div>

                {channelTestErr && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{channelTestErr}</span>
                  </div>
                )}

                {channelTestResult ? (
                  <div className="space-y-2.5">
                    {/* 1. WhatsApp Direct Link */}
                    <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          {channelTestResult.whatsappDirect.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-500" />
                          )}
                          <span>1. رابط واتساب المباشر (wa.me)</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {channelTestResult.whatsappDirect.message}
                        </p>
                      </div>
                      {channelTestResult.whatsappDirect.link && (
                        <a
                          href={`${channelTestResult.whatsappDirect.link}?text=${encodeURIComponent(
                            `أهلاً بيكم في ${storeProfile.storeName} 🤍✨ حابب أجرب التواصل على واتساب 🤝🌿`,
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          فتح واتساب
                        </a>
                      )}
                    </div>

                    {/* 2. Facebook / Messenger Direct */}
                    <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          {channelTestResult.facebookDirect.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-500" />
                          )}
                          <span>2. رابط صفحة فيسبوك وماسنجر</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {channelTestResult.facebookDirect.message}
                        </p>
                      </div>
                      {channelTestResult.facebookDirect.messengerLink && (
                        <a
                          href={channelTestResult.facebookDirect.messengerLink}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          فتح فيسبوك
                        </a>
                      )}
                    </div>

                    {/* 3. WhatsApp Cloud API Live */}
                    <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold">
                        <span className="flex items-center gap-1.5">
                          {channelTestResult.whatsappCloudApi.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : channelTestResult.whatsappCloudApi.configured ? (
                            <AlertTriangle className="w-4 h-4 text-rose-600" />
                          ) : (
                            <Clock className="w-4 h-4 text-amber-500" />
                          )}
                          <span>3. اتصال WhatsApp Cloud API الآلي</span>
                        </span>
                        {channelTestResult.whatsappCloudApi.latencyMs !== null && (
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {channelTestResult.whatsappCloudApi.latencyMs}ms
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {channelTestResult.whatsappCloudApi.message}
                      </p>
                    </div>

                    {/* 4. Facebook Graph API Live */}
                    <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold">
                        <span className="flex items-center gap-1.5">
                          {channelTestResult.facebookGraphApi.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : channelTestResult.facebookGraphApi.configured ? (
                            <AlertTriangle className="w-4 h-4 text-rose-600" />
                          ) : (
                            <Clock className="w-4 h-4 text-amber-500" />
                          )}
                          <span>4. اتصال صفحة فيسبوك (Graph API)</span>
                        </span>
                        {channelTestResult.facebookGraphApi.latencyMs !== null && (
                          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {channelTestResult.facebookGraphApi.latencyMs}ms
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {channelTestResult.facebookGraphApi.message}
                      </p>
                    </div>

                    {/* 5. Webhook Verify Token */}
                    <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        {channelTestResult.webhook.ok ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-500" />
                        )}
                        <span>5. تحقق Webhook Meta التلقائي</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {channelTestResult.webhook.message}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 py-2">
                    اضغط على <strong>"اختبار الاتصال الآن"</strong> لفحص رقم الواتساب وصفحة فيسبوك
                    وتوكينات الربط الآلي في لحظة.
                  </p>
                )}
              </div>

              {/* Send Test WhatsApp Message Card */}
              <form
                onSubmit={handleSendTestWhatsapp}
                className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  <h3 className="text-sm font-bold">إرسال رسالة واتساب تجريبية</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    dir="ltr"
                    value={testWaRecipient}
                    onChange={(e) => setTestWaRecipient(e.target.value)}
                    placeholder="رقم التجربة مثل 201012345678"
                    className="px-3 py-2 text-xs font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                  <button
                    type="submit"
                    disabled={sendingTestWa}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingTestWa ? 'جاري الإرسال...' : 'إرسال رسالة التجربة'}
                  </button>
                </div>
                <input
                  type="text"
                  value={testWaMsg}
                  onChange={(e) => setTestWaMsg(e.target.value)}
                  placeholder="نص مخصص للتجربة (أو اتركه فارغاً لرسالة مصرية دافئة جاهزة 🤍🤝)"
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
                {testWaOutcome && (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      testWaOutcome.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    <div>{testWaOutcome.text}</div>
                    {testWaOutcome.fallbackLink && (
                      <a
                        href={testWaOutcome.fallbackLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        افتح واتساب وأرسل رسالة التجربة الآن
                      </a>
                    )}
                  </div>
                )}
              </form>

              {/* Webhook Simulation + Egyptian AI Auto-Reply Tester */}
              <form
                onSubmit={handleSimulateWebhook}
                className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="w-4 h-4 text-teal-600" />
                    <h3 className="text-sm font-bold">محاكاة استقبال رسالة والرد المصري التلقائي</h3>
                  </div>
                  <div className="flex items-center gap-1 p-0.5 bg-stone-100 dark:bg-slate-800 rounded-lg text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSimChannel('whatsapp')}
                      className={`px-2.5 py-1 rounded-md ${
                        simChannel === 'whatsapp'
                          ? 'bg-white dark:bg-slate-900 font-semibold shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      واتساب
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimChannel('facebook')}
                      className={`px-2.5 py-1 rounded-md ${
                        simChannel === 'facebook'
                          ? 'bg-white dark:bg-slate-900 font-semibold shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      فيسبوك
                    </button>
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  placeholder="اكتب رسالة عميل للتأكد من الرد المصري الذكي قبل تفعيل البوت..."
                  className="w-full p-2.5 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />

                <button
                  type="submit"
                  disabled={simRunning || !simMessage.trim()}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {simRunning ? 'جاري تجربة الرد المصري...' : 'تجربة الرد الآلي على الرسالة'}
                </button>

                {simOutcome && (
                  <div className="p-3.5 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        الرد التلقائي ({simOutcome.providerUsed})
                      </span>
                      <span>
                        {simOutcome.webhookStatus === 'ready_to_auto_send'
                          ? 'جاهز للإرسال التلقائي الحقيقي'
                          : 'معاينة الرد (بدون توكن إرسال بعد)'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                      {simOutcome.reply}
                    </p>
                  </div>
                )}
              </form>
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
                  {onIssueInvoiceFromOrder && <th className="py-3 px-4">الفاتورة</th>}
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
                    {onIssueInvoiceFromOrder && (
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onIssueInvoiceFromOrder(order)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                        >
                          إصدار فاتورة
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {/* Sub-Tab 4: Encrypted Multi-AI & Multi-Supabase Vault */}
      {subTab === 'vault' && (
        <AdminVaultPanel
          adminToken={adminToken}
          firebaseMetrics={firebaseMetrics}
          onVaultChanged={onVaultChanged}
          onAdminTokenRefreshed={onAdminTokenRefreshed}
          onAdminSessionInvalid={onAdminSessionInvalid}
          googleUser={googleUser}
          onConnectGoogleDrive={onConnectGoogleDrive}
          products={products}
          orders={orders}
          inquiries={inquiries}
          storeProfile={storeProfile}
          onOpenFreeCloudTab={onOpenFreeCloudTab}
        />
      )}
    </div>
  );
}
