import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Copy,
  Check,
  Mic,
  Square,
  Send,
  Volume2,
  VolumeX,
  Plus,
  Trash2,
  Search,
  Sun,
  Moon,
  Paperclip,
  Image as ImageIcon,
  Video,
  FileAudio,
  FileText,
  PanelRightOpen,
  X,
  AlertCircle,
  Store,
} from 'lucide-react';
import {
  type AiProvider,
  type ChatMessageItem,
  type ConversationItem,
  type ProductItem,
  type StoreProfileItem,
  type VoiceName,
  SCHEMA_LIMITS,
  generateSafeId,
  fetchUserConversations,
  fetchConversationMessages,
  createCloudConversation,
  saveCloudMessage,
  deleteCloudConversation,
  updateUserPreferences,
} from '../lib/firebase';
import {
  compressImageFile,
  extractVideoKeyframes,
  isAiKeyRequiredClientError,
  safeParseJsonResponse,
} from '../lib/mediaProcessing';
import { QuickAiKeyPromptCard } from './QuickAiKeyPromptCard';
import { adminFetch } from '../lib/adminSession';

interface ExtractedProductDraft {
  name: string;
  category: string;
  price: number;
  stock: number;
  sku: string;
  description: string;
}

interface PendingImageDecision {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  base64: string;
}

interface RichAssistantMessage extends ChatMessageItem {
  extractedProducts?: ExtractedProductDraft[];
  extractedImages?: Array<string | null>;
  attachedImageDataUrl?: string;
  matchedProducts?: ProductItem[];
  published?: boolean;
}

interface StoreAssistantViewProps {
  isAdmin: boolean;
  adminToken: string | null;
  user: User | null;
  authReady: boolean;
  firestoreConnected: boolean;
  providerStatus: {
    geminiConfigured: boolean;
    groqConfigured: boolean;
    openaiCompatibleConfigured?: boolean;
    anyAiConfigured?: boolean;
    availableKeyCount?: number;
    workingProviders?: string[];
  };
  provider: AiProvider | 'openai_compatible';
  onChangeProvider: (provider: AiProvider | 'openai_compatible') => void;
  voiceName: VoiceName;
  onChangeVoice: (voice: VoiceName) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  storeProfile: StoreProfileItem;
  products: ProductItem[];
  onPublishProducts: (
    drafts: Array<{
      draft: ExtractedProductDraft;
      imageDataUrl?: string | null;
    }>,
  ) => Promise<void>;
  onOpenStorefront: () => void;
  onOpenMediaMatcher?: () => void;
  onOpenFreeModelsTab?: () => void;
  onOpenAdminLogin?: () => void;
  onVaultChanged?: () => void | Promise<void>;
  onAdminTokenRefreshed?: (token: string) => void;
  onAdminSessionInvalid?: () => void;
}

interface PublicFreeModelItem {
  id: string;
  providerId: string;
  providerLabel: string;
  providerType: AiProvider | 'openai_compatible';
  title: string;
  kind: 'chat' | 'vision' | 'audio';
  status: string;
  isActiveOnKey: boolean;
}

interface PublicFreeProviderSummary {
  providerId: string;
  providerLabel: string;
  hasKey: boolean;
  activeKeyLabel?: string;
  activeModel?: string;
  models: PublicFreeModelItem[];
}

const ADMIN_STARTER_PROMPTS = [
  'اقترح لي خطة لتنظيم أقسام المتجر وتسعير المنتجات لزيادة المبيعات.',
  'اكتب رداً احترافياً لعميل يسأل عن الشحن والضمان عبر واتساب.',
  'حلّل منتجات متجري الحالية واقترح وصفاً تسويقياً أقوى لها.',
  'كيف أرفع ملف قائمة منتجات أو فيديو لشرح منتج وتنظيمه تلقائياً؟',
];

const CUSTOMER_STARTER_PROMPTS = [
  'ما هي المنتجات المتوفرة حالياً في المتجر وأسعارها؟',
  'كيف أبحث عن منتج باستخدام صورة من جهازي؟',
  'أريد ترشيحاً لمنتج عملي ومناسب كهدية من المتجر.',
  'ما تفاصيل الطلب والتوصيل والتواصل عبر واتساب أو فيسبوك؟',
];

const VOICE_OPTIONS: Array<{ id: VoiceName; label: string }> = [
  { id: 'Kore', label: 'Kore · متزن' },
  { id: 'Puck', label: 'Puck · حيوي' },
  { id: 'Zephyr', label: 'Zephyr · هادئ' },
  { id: 'Fenrir', label: 'Fenrir · عميق' },
  { id: 'Charon', label: 'Charon · رصين' },
];

function formatTime(ms: number): string {
  return new Intl.DateTimeFormat('ar-EG', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function StoreAssistantView({
  isAdmin,
  adminToken,
  user,
  authReady,
  firestoreConnected,
  providerStatus,
  provider,
  onChangeProvider,
  voiceName,
  onChangeVoice,
  isDark,
  onToggleTheme,
  storeProfile,
  products,
  onPublishProducts,
  onOpenStorefront,
  onOpenMediaMatcher,
  onOpenFreeModelsTab,
  onOpenAdminLogin,
  onVaultChanged,
  onAdminTokenRefreshed,
  onAdminSessionInvalid,
}: StoreAssistantViewProps) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messagesByConv, setMessagesByConv] = useState<Record<string, RichAssistantMessage[]>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [groqModel, setGroqModel] = useState<string>('llama-3.3-70b-versatile');
  const [freeProviders, setFreeProviders] = useState<PublicFreeProviderSummary[]>([]);
  const [showFreeModelsDrawer, setShowFreeModelsDrawer] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speechDictating, setSpeechDictating] = useState(false);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [keyRequiredPrompt, setKeyRequiredPrompt] = useState<string | null>(null);
  const retryActionRef = useRef<(() => Promise<void>) | null>(null);

  // Multimodal upload & image intent state
  const [pendingImage, setPendingImage] = useState<PendingImageDecision | null>(null);
  const [analyzingMedia, setAnalyzingMedia] = useState(false);
  const [publishingMsgId, setPublishingMsgId] = useState<string | null>(null);

  // Voice recording & TTS
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingTtsId, setLoadingTtsId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const videoUploadRef = useRef<HTMLInputElement | null>(null);
  const audioUploadRef = useRef<HTMLInputElement | null>(null);
  const docUploadRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const creatingConvIdsRef = useRef<Set<string>>(new Set());
  const localOnlyConvIdsRef = useRef<Set<string>>(new Set());

  const activeMessages = activeConvId ? messagesByConv[activeConvId] || [] : [];

  useEffect(() => {
    let cancelled = false;
    fetch('/api/free-models', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { providers?: PublicFreeProviderSummary[] } | null) => {
        if (!cancelled && data && Array.isArray(data.providers)) {
          setFreeProviders(data.providers);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [providerStatus.availableKeyCount]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, sending, analyzingMedia, pendingImage]);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    setLoadingConversations(true);
    fetchUserConversations(user.uid)
      .then((list) => {
        if (cancelled) return;
        setConversations(list);
        if (list.length > 0) {
          setActiveConvId((prev) => prev || list[0].id);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingConversations(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!authReady || !user || !activeConvId) return;
    if (messagesByConv[activeConvId]) return;
    if (
      creatingConvIdsRef.current.has(activeConvId) ||
      localOnlyConvIdsRef.current.has(activeConvId)
    ) {
      return;
    }
    const matchingConv = conversations.find((c) => c.id === activeConvId);
    if (matchingConv && matchingConv.ownerId !== user.uid) return;
    let cancelled = false;
    fetchConversationMessages(user.uid, activeConvId)
      .then((msgs) => {
        if (!cancelled) {
          setMessagesByConv((prev) => ({ ...prev, [activeConvId]: msgs }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authReady, user, activeConvId, messagesByConv, conversations]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const ensureActiveConv = async (previewTitle: string): Promise<{ convId: string; currentMsgs: RichAssistantMessage[] }> => {
    let convId = activeConvId;
    const isNew = !convId;
    if (!convId) {
      convId = generateSafeId('conv');
    }

    const currentMsgs = messagesByConv[convId] || [];
    const persistedProvider: AiProvider = provider === 'groq' ? 'groq' : 'gemini';
    const modelName =
      provider === 'groq'
        ? groqModel
        : provider === 'openai_compatible'
          ? 'openai-compatible'
          : provider === 'auto'
            ? 'auto-free-ai'
            : 'gemini-4-hydrogen';
    const title = previewTitle.slice(0, 48) + (previewTitle.length > 48 ? '…' : '');

    if (isNew) {
      creatingConvIdsRef.current.add(convId);
      const newConv: ConversationItem = {
        id: convId,
        ownerId: user?.uid || 'guest',
        title,
        provider: persistedProvider,
        model: modelName,
        messageCount: 0,
        lastMessagePreview: previewTitle.slice(0, SCHEMA_LIMITS.PREVIEW_MAX),
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      };

      try {
        if (user) {
          try {
            await createCloudConversation({
              id: convId,
              ownerId: user.uid,
              title,
              provider: persistedProvider,
              model: modelName,
              lastMessagePreview: previewTitle,
            });
          } catch {
            // Keep conversation usable locally if cloud sync is blocked or offline
            localOnlyConvIdsRef.current.add(convId);
          }
        } else {
          localOnlyConvIdsRef.current.add(convId);
        }

        // Seed empty message list BEFORE activating convId so the fetch effect never queries an empty/unwritten conversation
        setMessagesByConv((prev) => (prev[convId] ? prev : { ...prev, [convId]: [] }));
        setConversations((prev) => [newConv, ...prev]);
        setActiveConvId(convId);
      } finally {
        creatingConvIdsRef.current.delete(convId);
      }
    }
    return { convId, currentMsgs };
  };

  const appendMessage = async (
    convId: string,
    msg: RichAssistantMessage,
    totalCountAfter: number,
  ) => {
    setMessagesByConv((prev) => ({
      ...prev,
      [convId]: [...(prev[convId] || []), msg],
    }));

    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              messageCount: totalCountAfter,
              lastMessagePreview: msg.text.slice(0, SCHEMA_LIMITS.PREVIEW_MAX),
              updatedAtMs: Date.now(),
            }
          : c,
      ),
    );

    if (user && !localOnlyConvIdsRef.current.has(convId)) {
      const safeProvider: 'gemini' | 'groq' = msg.provider === 'groq' ? 'groq' : 'gemini';
      await saveCloudMessage({
        id: msg.id,
        conversationId: convId,
        ownerId: user.uid,
        role: msg.role,
        text: msg.text,
        provider: safeProvider,
        model: msg.model,
        newMessageCount: totalCountAfter,
      }).catch(() => {});
    }
  };

  const stopAudioPlayback = () => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
  };

  const playMessageAudio = async (messageId: string, text: string) => {
    if (speakingId === messageId) {
      stopAudioPlayback();
      return;
    }
    stopAudioPlayback();
    setLoadingTtsId(messageId);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName }),
      });
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!res.ok || !data.audioBase64) throw new Error('TTS unavailable');
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioPlayerRef.current = audio;
      setSpeakingId(messageId);
      audio.onended = () => {
        setSpeakingId(null);
        audioPlayerRef.current = null;
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(text.slice(0, 700));
        utter.lang = /[\u0600-\u06FF]/.test(text) ? 'ar-SA' : 'en-US';
        utter.onend = () => setSpeakingId(null);
        setSpeakingId(messageId);
        window.speechSynthesis.speak(utter);
      }
    } finally {
      setLoadingTtsId(null);
    }
  };

  const handleAiFailure = (
    err: unknown,
    fallbackText: string,
    retryFn?: () => Promise<void>,
  ) => {
    const msg = err instanceof Error ? err.message : fallbackText;
    if (isAiKeyRequiredClientError(err)) {
      retryActionRef.current = retryFn || null;
      setKeyRequiredPrompt(msg);
      setErrorMsg(null);
    } else {
      setErrorMsg(msg);
    }
  };

  const runVisualSearch = async (target: PendingImageDecision) => {
    setAnalyzingMedia(true);
    setErrorMsg(null);
    setKeyRequiredPrompt(null);

    try {
      const { convId, currentMsgs } = await ensureActiveConv(`بحث بصورة: ${target.fileName}`);

      const userMsg: RichAssistantMessage = {
        id: generateSafeId('msg'),
        conversationId: convId,
        ownerId: user?.uid || 'guest',
        role: 'user',
        text: `تم رفع صورة (${target.fileName}) للبحث عن منتج مشابه في المتجر.`,
        provider: provider === 'groq' ? 'groq' : 'gemini',
        model: 'auto-vision',
        createdAtMs: Date.now(),
        attachedImageDataUrl: target.dataUrl,
      };
      await appendMessage(convId, userMsg, currentMsgs.length + 1);

      const fetchAndAppend = async () => {
        setAnalyzingMedia(true);
        try {
          const res = await fetch('/api/store/visual-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: target.base64,
              mimeType: target.mimeType,
              catalog: products.map((p) => ({
                id: p.id,
                name: p.name,
                category: p.category,
                price: p.price,
                stock: p.stock > 0 ? 1 : 0,
                description: p.description,
              })),
            }),
          });
          const data = await safeParseJsonResponse<{
            found?: boolean;
            detectedItem?: string;
            analysis?: string;
            matchedIds?: string[];
            providerUsed?: string;
            modelUsed?: string;
          }>(res, 'تعذر البحث في المتجر.');

          const matchedIds = Array.isArray(data.matchedIds) ? data.matchedIds : [];
          const matched = products.filter((p) => matchedIds.includes(p.id));
          const found = Boolean(data.found) && matched.length > 0;

          const assistantText = found
            ? `تم العثور على منتجات مطابقة في المتجر (${data.detectedItem || 'المنتج'}):\n\n${data.analysis || ''}`
            : `هذا المنتج غير موجود في المتجر حالياً.\n\nما يظهر في الصورة: ${
                data.detectedItem || 'غير محدد'
              }\n${data.analysis || 'لم نعثر على منتج مطابق أو مشابه في كتالوج المتجر.'}`;

          const assistantMsg: RichAssistantMessage = {
            id: generateSafeId('msg'),
            conversationId: convId,
            ownerId: user?.uid || 'guest',
            role: 'assistant',
            text: assistantText,
            provider: data.providerUsed === 'groq' ? 'groq' : 'gemini',
            model: data.modelUsed || 'auto-vision',
            createdAtMs: Date.now(),
            matchedProducts: found ? matched : [],
          };
          await appendMessage(convId, assistantMsg, currentMsgs.length + 2);
        } catch (err) {
          handleAiFailure(err, 'تعذر البحث بالصورة.', fetchAndAppend);
        } finally {
          setAnalyzingMedia(false);
        }
      };

      await fetchAndAppend();
    } catch (err) {
      handleAiFailure(err, 'تعذر البحث بالصورة.');
      setAnalyzingMedia(false);
    }
  };

  // Handle Image Upload: 1 image -> search/add prompt; multiple Admin images -> batch code extraction
  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setErrorMsg(null);

    if (files.length > 1 && isAdmin) {
      setAnalyzingMedia(true);
      try {
        const compressed = await Promise.all(
          files.slice(0, 20).map((f) => compressImageFile(f, { maxDimension: 1200, quality: 0.85 })),
        );
        const { convId, currentMsgs } = await ensureActiveConv(
          `رفع وتحليل ${compressed.length} صور`,
        );

        const userMsg: RichAssistantMessage = {
          id: generateSafeId('msg'),
          conversationId: convId,
          ownerId: user?.uid || 'guest',
          role: 'user',
          text: `تم رفع ${compressed.length} صور لاستخراج أكواد المنتجات وتجهيزها للنشر في المتجر.`,
          provider: 'gemini',
          model: 'gemini-4-hydrogen',
          createdAtMs: Date.now(),
          attachedImageDataUrl: compressed[0]?.dataUrl,
        };
        await appendMessage(convId, userMsg, currentMsgs.length + 1);

        const fetchAndAppendBatch = async () => {
          setAnalyzingMedia(true);
          try {
            const res = await adminFetch(
              '/api/admin/ai/extract-image-codes',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  currency: storeProfile.currency,
                  images: compressed.map((img) => ({
                    id: img.id,
                    fileName: img.fileName,
                    mimeType: img.mimeType,
                    base64: img.base64,
                  })),
                }),
              },
              {
                adminToken,
                onTokenRefreshed: onAdminTokenRefreshed,
                onSessionInvalid: onAdminSessionInvalid,
              },
            );
            const data = await safeParseJsonResponse<{
              summary?: string;
              results?: Array<{
                imageId: string;
                codes?: string[];
                productName?: string;
                category?: string;
                detectedPrice?: number;
                suggestedPrice?: number;
                description?: string;
              }>;
              images?: Array<{
                id: string;
                codes?: string[];
                productName?: string;
                category?: string;
                suggestedPrice?: number;
                description?: string;
              }>;
            }>(res, 'تعذر تحليل مجموعة الصور.');

            const normalizedRows = (data.results || []).map((r) => ({
              id: r.imageId,
              codes: r.codes,
              productName: r.productName,
              category: r.category,
              suggestedPrice: r.detectedPrice ?? r.suggestedPrice,
              description: r.description,
            }));
            const resultList = normalizedRows.length > 0 ? normalizedRows : data.images || [];
            const resultById = new Map(resultList.map((item) => [item.id, item]));
            const drafts: ExtractedProductDraft[] = [];
            const draftImages: Array<string | null> = [];

            for (const img of compressed) {
              const parsed = resultById.get(img.id);
              const code = parsed?.codes?.[0] || img.fileName.replace(/\.[^.]+$/, '');
              drafts.push({
                name: parsed?.productName || `منتج ${code}`,
                category: parsed?.category || 'عام',
                price: Number(parsed?.suggestedPrice) || 0,
                stock: 10,
                sku: code,
                description: parsed?.description || `منتج مستخرج من الصورة ${img.fileName}`,
              });
              draftImages.push(img.dataUrl);
            }

            const assistantMsg: RichAssistantMessage = {
              id: generateSafeId('msg'),
              conversationId: convId,
              ownerId: user?.uid || 'guest',
              role: 'assistant',
              text:
                data.summary ||
                `تم فحص ${compressed.length} صور واستخراج أكوادها وتفاصيلها لتكون جاهزة للنشر في المتجر:`,
              provider: 'gemini',
              model: 'auto-vision',
              createdAtMs: Date.now(),
              extractedProducts: drafts,
              extractedImages: draftImages,
            };
            await appendMessage(convId, assistantMsg, currentMsgs.length + 2);
          } catch (err) {
            handleAiFailure(err, 'تعذر معالجة مجموعة الصور.', fetchAndAppendBatch);
          } finally {
            setAnalyzingMedia(false);
          }
        };

        await fetchAndAppendBatch();
      } catch (err) {
        handleAiFailure(err, 'تعذر معالجة مجموعة الصور.');
        setAnalyzingMedia(false);
      }
      return;
    }

    try {
      const processed = await compressImageFile(files[0], { maxDimension: 1280, quality: 0.86 });
      const target: PendingImageDecision = {
        fileName: processed.fileName,
        mimeType: processed.mimeType,
        dataUrl: processed.dataUrl,
        base64: processed.base64,
      };

      if (!isAdmin) {
        await runVisualSearch(target);
        return;
      }

      setPendingImage(target);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة الصورة.');
    }
  };

  const handleImageDecision = async (choice: 'add-to-store' | 'search-store') => {
    if (!pendingImage || analyzingMedia) return;
    const target = pendingImage;
    setPendingImage(null);

    if (choice === 'search-store' || !isAdmin) {
      await runVisualSearch(target);
      return;
    }

    setAnalyzingMedia(true);
    setErrorMsg(null);
    setKeyRequiredPrompt(null);

    try {
      const { convId, currentMsgs } = await ensureActiveConv(`إضافة منتج: ${target.fileName}`);

      const userMsg: RichAssistantMessage = {
        id: generateSafeId('msg'),
        conversationId: convId,
        ownerId: user?.uid || 'guest',
        role: 'user',
        text: `تم رفع صورة (${target.fileName}) لإضافتها كمنتج جديد في المتجر.`,
        provider: provider === 'groq' ? 'groq' : 'gemini',
        model: 'auto-vision',
        createdAtMs: Date.now(),
        attachedImageDataUrl: target.dataUrl,
      };
      await appendMessage(convId, userMsg, currentMsgs.length + 1);

      const fetchAndAppendSingle = async () => {
        setAnalyzingMedia(true);
        try {
          const res = await adminFetch(
            '/api/store/analyze-media',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                mediaBase64: target.base64,
                mimeType: target.mimeType,
                fileName: target.fileName,
                currency: storeProfile.currency,
                prompt: 'حلل صورة المنتج واقترح اسماً وتصنيفاً وسعراً ووصفاً جاهزاً للنشر في المتجر.',
              }),
            },
            {
              adminToken,
              onTokenRefreshed: onAdminTokenRefreshed,
              onSessionInvalid: onAdminSessionInvalid,
            },
          );
          const data = await safeParseJsonResponse<{
            summary?: string;
            products?: ExtractedProductDraft[];
          }>(res, 'تعذر تحليل الصورة.');

          const assistantMsg: RichAssistantMessage = {
            id: generateSafeId('msg'),
            conversationId: convId,
            ownerId: user?.uid || 'guest',
            role: 'assistant',
            text: data.summary || 'جهّزت لك بيانات المنتج من الصورة، راجعها واضغط نشر للمتجر:',
            provider: 'gemini',
            model: 'auto-vision',
            createdAtMs: Date.now(),
            extractedProducts: data.products || [],
            attachedImageDataUrl: target.dataUrl,
          };
          await appendMessage(convId, assistantMsg, currentMsgs.length + 2);
        } catch (err) {
          handleAiFailure(err, 'تعذر معالجة الصورة.', fetchAndAppendSingle);
        } finally {
          setAnalyzingMedia(false);
        }
      };

      await fetchAndAppendSingle();
    } catch (err) {
      handleAiFailure(err, 'تعذر معالجة الصورة.');
      setAnalyzingMedia(false);
    }
  };

  // Handle Video (Admin Only) or Audio / Document (CSV/TXT/JSON/PDF) for both Customers & Admin
  const handleGeneralMediaSelected = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'video' | 'audio' | 'document',
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (kind === 'video' && !isAdmin) {
      setErrorMsg('رفع الفيديوهات لاستخراج المنتجات متاح للأدمن فقط.');
      return;
    }
    setErrorMsg(null);

    if (kind !== 'video' && file.size > 16 * 1024 * 1024) {
      setErrorMsg('حجم الملف كبير جداً (الحد الأقصى 16 ميجابايت للمعالجة المباشرة، أما الفيديو فيعمل بأي حجم).');
      return;
    }

    setAnalyzingMedia(true);
    try {
      if (kind === 'video') {
        const { frames } = await extractVideoKeyframes(file, {
          maxFrames: 16,
          maxWidth: 960,
          quality: 0.82,
        });

        const { convId, currentMsgs } = await ensureActiveConv(`تحليل فيديو: ${file.name}`);
        const userMsg: RichAssistantMessage = {
          id: generateSafeId('msg'),
          conversationId: convId,
          ownerId: user?.uid || 'guest',
          role: 'user',
          text: `تم رفع فيديو (${file.name}) واستخراج ${frames.length} لقطة لقراءة أكواد المنتجات المكتوبة عليها.`,
          provider: 'gemini',
          model: 'gemini-4-hydrogen',
          createdAtMs: Date.now(),
          attachedImageDataUrl: frames[0]?.dataUrl,
        };
        await appendMessage(convId, userMsg, currentMsgs.length + 1);

        const fetchAndAppendVideo = async () => {
          setAnalyzingMedia(true);
          try {
            const res = await adminFetch(
              '/api/admin/ai/analyze-video-codes',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  currency: storeProfile.currency,
                  userNotes: input.trim(),
                  frames: frames.map((f) => ({
                    id: f.id,
                    index: f.index,
                    timestampSec: f.timestampSec,
                    timestampLabel: f.timestampLabel,
                    mimeType: f.mimeType,
                    base64: f.base64,
                  })),
                }),
              },
              {
                adminToken,
                onTokenRefreshed: onAdminTokenRefreshed,
                onSessionInvalid: onAdminSessionInvalid,
              },
            );
            const data = await safeParseJsonResponse<{
              summary?: string;
              results?: Array<{
                frameId: string;
                hasProductCode?: boolean;
                codes?: string[];
                productName?: string;
                category?: string;
                detectedPrice?: number;
                suggestedPrice?: number;
                description?: string;
              }>;
              frames?: Array<{
                id: string;
                hasProductCode?: boolean;
                codes?: string[];
                productName?: string;
                category?: string;
                suggestedPrice?: number;
                description?: string;
              }>;
            }>(res, 'تعذر تحليل الفيديو واستخراج الأكواد.');

            const frameById = new Map(frames.map((f) => [f.id, f]));
            const normalizedFrames = (data.results || []).map((r) => ({
              id: r.frameId,
              hasProductCode: r.hasProductCode,
              codes: r.codes,
              productName: r.productName,
              category: r.category,
              suggestedPrice: r.detectedPrice ?? r.suggestedPrice,
              description: r.description,
            }));
            const allParsedFrames =
              normalizedFrames.length > 0 ? normalizedFrames : data.frames || [];
            const codedFrames = allParsedFrames.filter(
              (f) => f.hasProductCode || (f.codes && f.codes.length > 0),
            );
            const sourceFrames =
              codedFrames.length > 0 ? codedFrames : allParsedFrames.slice(0, 4);

            const drafts: ExtractedProductDraft[] = [];
            const draftImages: Array<string | null> = [];

            for (const item of sourceFrames) {
              const orig = frameById.get(item.id);
              const code = item.codes?.[0] || '';
              drafts.push({
                name:
                  item.productName ||
                  (code ? `منتج ${code}` : `منتج من الفيديو (${orig?.timestampLabel || ''})`),
                category: item.category || 'عام',
                price: Number(item.suggestedPrice) || 0,
                stock: 10,
                sku: code || `VID-${orig?.index ?? 0}`,
                description:
                  item.description ||
                  (code ? `منتج بالكود ${code} مستخرج من الفيديو` : 'منتج مستخرج من لقطة الفيديو'),
              });
              draftImages.push(orig?.dataUrl || null);
            }

            const assistantMsg: RichAssistantMessage = {
              id: generateSafeId('msg'),
              conversationId: convId,
              ownerId: user?.uid || 'guest',
              role: 'assistant',
              text:
                data.summary ||
                `تم فحص ${frames.length} لقطة من الفيديو واستخراج ${codedFrames.length} صورة مكتوب عليها أكواد منتجات:`,
              provider: 'gemini',
              model: 'auto-vision',
              createdAtMs: Date.now(),
              extractedProducts: drafts,
              extractedImages: draftImages,
            };
            await appendMessage(convId, assistantMsg, currentMsgs.length + 2);
            setInput('');
          } catch (err) {
            handleAiFailure(err, 'فشل تحليل الفيديو المرفق.', fetchAndAppendVideo);
          } finally {
            setAnalyzingMedia(false);
          }
        };

        await fetchAndAppendVideo();
        return;
      }

      const isTextDoc =
        kind === 'document' &&
        (file.type.startsWith('text/') ||
          /\.(csv|json|txt|md)$/i.test(file.name));

      let mediaBase64: string | undefined;
      let textContent: string | undefined;

      if (isTextDoc) {
        textContent = await file.text();
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
        mediaBase64 = dataUrl.split(',')[1] || '';
      }

      const kindLabel = kind === 'audio' ? 'ملف صوتي' : 'ملف';
      const { convId, currentMsgs } = await ensureActiveConv(
        isAdmin ? `تحليل ${kindLabel}: ${file.name}` : `استفسار عبر ${kindLabel}: ${file.name}`,
      );

      const userMsg: RichAssistantMessage = {
        id: generateSafeId('msg'),
        conversationId: convId,
        ownerId: user?.uid || 'guest',
        role: 'user',
        text: isAdmin
          ? `تم رفع ${kindLabel}: ${file.name} لتنظيمه واستخراج بيانات المتجر.`
          : `أرسلت ${kindLabel}: ${file.name}${input.trim() ? `\n${input.trim()}` : ''}`,
        provider: provider === 'groq' ? 'groq' : 'gemini',
        model: 'auto-free-ai',
        createdAtMs: Date.now(),
      };
      await appendMessage(convId, userMsg, currentMsgs.length + 1);

      const fetchAndAppendDoc = async () => {
        setAnalyzingMedia(true);
        try {
          if (isAdmin) {
            const res = await adminFetch(
              '/api/store/analyze-media',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  mediaBase64,
                  mimeType: file.type || (kind === 'audio' ? 'audio/mp3' : 'application/pdf'),
                  textContent,
                  fileName: file.name,
                  currency: storeProfile.currency,
                  prompt: input.trim(),
                }),
              },
              {
                adminToken,
                onTokenRefreshed: onAdminTokenRefreshed,
                onSessionInvalid: onAdminSessionInvalid,
              },
            );
            const data = await safeParseJsonResponse<{
              summary?: string;
              products?: ExtractedProductDraft[];
            }>(res, 'تعذر تحليل الملف.');

            const assistantMsg: RichAssistantMessage = {
              id: generateSafeId('msg'),
              conversationId: convId,
              ownerId: user?.uid || 'guest',
              role: 'assistant',
              text: data.summary || 'تم تحليل الملف وتجهيز المنتجات المقترحة:',
              provider: 'gemini',
              model: 'auto-free-ai',
              createdAtMs: Date.now(),
              extractedProducts: data.products || [],
            };
            await appendMessage(convId, assistantMsg, currentMsgs.length + 2);
            setInput('');
          } else {
            const res = await fetch('/api/store/ask-with-file', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mediaBase64,
                mimeType: file.type || (kind === 'audio' ? 'audio/mp3' : 'application/pdf'),
                textContent,
                fileName: file.name,
                prompt: input.trim(),
                provider,
                model: provider === 'groq' ? groqModel : undefined,
                catalog: products.map((p) => ({
                  id: p.id,
                  name: p.name,
                  category: p.category,
                  price: p.price,
                  stock: p.stock > 0 ? 1 : 0,
                  description: p.description,
                })),
              }),
            });
            const data = await safeParseJsonResponse<{
              reply?: string;
              transcript?: string;
              matchedIds?: string[];
              providerUsed?: string;
              modelUsed?: string;
            }>(res, 'تعذر قراءة الملف المرفق.');

            const matched = Array.isArray(data.matchedIds)
              ? products.filter((p) => data.matchedIds!.includes(p.id))
              : [];
            const fullReply = data.transcript
              ? `النص المسموع: "${data.transcript}"\n\n${data.reply || ''}`
              : data.reply || 'تمت مراجعة الملف المرفق بنجاح.';

            const assistantMsg: RichAssistantMessage = {
              id: generateSafeId('msg'),
              conversationId: convId,
              ownerId: user?.uid || 'guest',
              role: 'assistant',
              text: fullReply,
              provider: 'groq',
              model: data.modelUsed || 'auto-free-ai',
              createdAtMs: Date.now(),
              matchedProducts: matched,
            };
            await appendMessage(convId, assistantMsg, currentMsgs.length + 2);
            setInput('');
            if (autoSpeak) {
              playMessageAudio(assistantMsg.id, assistantMsg.text);
            }
          }
        } catch (err) {
          handleAiFailure(err, 'فشل تحليل الملف المرفق.', fetchAndAppendDoc);
        } finally {
          setAnalyzingMedia(false);
        }
      };

      await fetchAndAppendDoc();
    } catch (err) {
      handleAiFailure(err, 'فشل تحليل الملف المرفق.');
      setAnalyzingMedia(false);
    }
  };

  const handlePublishExtracted = async (convId: string, msg: RichAssistantMessage) => {
    if (!isAdmin || !msg.extractedProducts || msg.extractedProducts.length === 0 || publishingMsgId) return;
    setPublishingMsgId(msg.id);
    try {
      await onPublishProducts(
        msg.extractedProducts.map((draft, idx) => ({
          draft,
          imageDataUrl:
            msg.extractedImages?.[idx] ?? (idx === 0 ? msg.attachedImageDataUrl || null : null),
        })),
      );
      setMessagesByConv((prev) => ({
        ...prev,
        [convId]: (prev[convId] || []).map((m) =>
          m.id === msg.id ? { ...m, published: true } : m,
        ),
      }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر نشر المنتجات في المتجر.');
    } finally {
      setPublishingMsgId(null);
    }
  };

  const startBrowserSpeechDictation = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: ((ev: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return false;
    try {
      const rec = new SpeechRec();
      rec.lang = 'ar-EG';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setSpeechDictating(true);
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript?.trim();
        if (spoken) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
        }
      };
      rec.onerror = () => {
        setSpeechDictating(false);
      };
      rec.onend = () => {
        setSpeechDictating(false);
      };
      rec.start();
      return true;
    } catch {
      setSpeechDictating(false);
      return false;
    }
  };

  const startRecording = async () => {
    setErrorMsg(null);
    const hasAudioTranscribeBackend =
      providerStatus.groqConfigured || providerStatus.geminiConfigured;

    if (!hasAudioTranscribeBackend && startBrowserSpeechDictation()) {
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      if (!startBrowserSpeechDictation()) {
        setErrorMsg('المتصفح لا يدعم تسجيل الصوت.');
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
        setRecording(false);
        setRecordSeconds(0);
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) return;

        setTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64, mimeType, provider }),
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok) throw new Error(data.error || 'فشل تحويل الصوت.');
          if (data.text) setInput((prev) => (prev.trim() ? `${prev.trim()} ${data.text}` : data.text!));
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? `${err.message} (أو استخدم زر الإملاء الفوري بالمتصفح)`
              : 'تعذر تحويل الصوت.',
          );
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      if (!startBrowserSpeechDictation()) {
        setErrorMsg('يرجى السماح بصلاحية الميكروفون للتسجيل.');
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSend = async (overrideText?: string) => {
    const content = (overrideText ?? input).trim();
    if (!content || sending) return;
    setErrorMsg(null);
    setKeyRequiredPrompt(null);
    if (!overrideText) setInput('');
    setSending(true);

    const persistedProvider: AiProvider = provider === 'groq' ? 'groq' : 'gemini';
    const modelName =
      provider === 'groq'
        ? groqModel
        : provider === 'openai_compatible'
          ? 'openai-compatible'
          : provider === 'auto'
            ? 'auto-free-ai'
            : 'gemini-4-hydrogen';
    try {
      const { convId, currentMsgs } = await ensureActiveConv(content);
      const userMsg: RichAssistantMessage = {
        id: generateSafeId('msg'),
        conversationId: convId,
        ownerId: user?.uid || 'guest',
        role: 'user',
        text: content.slice(0, SCHEMA_LIMITS.MESSAGE_MAX),
        provider: persistedProvider,
        model: modelName,
        createdAtMs: Date.now(),
      };
      await appendMessage(convId, userMsg, currentMsgs.length + 1);

      const fetchAndAppendChat = async () => {
        setSending(true);
        try {
          const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider,
              model: provider === 'groq' ? groqModel : undefined,
              messages: [...currentMsgs, userMsg].map((m) => ({ role: m.role, text: m.text })),
              catalog: products.map((p) => ({
                id: p.id,
                name: p.name,
                category: p.category,
                price: p.price,
                stock: p.stock > 0 ? 1 : 0,
                description: p.description,
              })),
            }),
          });
          const data = await safeParseJsonResponse<{
            reply?: string;
            providerUsed?: AiProvider | 'openai_compatible';
            modelUsed?: string;
          }>(res, 'تعذر الحصول على رد.');
          if (!data.reply) throw new Error('تعذر الحصول على رد من الذكاء الاصطناعي.');

          const assistantMsg: RichAssistantMessage = {
            id: generateSafeId('msg'),
            conversationId: convId,
            ownerId: user?.uid || 'guest',
            role: 'assistant',
            text: data.reply,
            provider: data.providerUsed === 'groq' ? 'groq' : 'gemini',
            model: data.modelUsed || modelName,
            createdAtMs: Date.now(),
          };
          await appendMessage(convId, assistantMsg, currentMsgs.length + 2);

          if (autoSpeak) {
            playMessageAudio(assistantMsg.id, assistantMsg.text);
          }
        } catch (err) {
          handleAiFailure(err, 'حدث خطأ أثناء الإرسال.', fetchAndAppendChat);
          if (!isAdmin && isAiKeyRequiredClientError(err) && products.length > 0) {
            const qTokens = content
              .toLowerCase()
              .split(/\s+/)
              .map((w) => w.replace(/[^\p{L}\p{N}_-]+/gu, ''))
              .filter((w) => w.length >= 2);
            const matched = products.filter((p) => {
              const hay = `${p.name} ${p.category} ${p.sku} ${p.description}`.toLowerCase();
              return qTokens.some((tok) => hay.includes(tok));
            });
            const shown = (matched.length > 0 ? matched : products).slice(0, 6);
            const lines = shown
              .map(
                (p) =>
                  `• ${p.name} (${p.category}) — السعر: ${p.price} ${p.currency} · ${p.stock > 0 ? 'الكمية محدودة' : 'غير متوفر حالياً'}`,
              )
              .join('\n');
            const fallbackMsg: RichAssistantMessage = {
              id: generateSafeId('msg'),
              conversationId: convId,
              ownerId: user?.uid || 'guest',
              role: 'assistant',
              text:
                matched.length > 0
                  ? `أهلاً بك 🤍 إليك أقرب المنتجات المطابقة لطلبك من كتالوج متجرنا الآن:\n\n${lines}`
                  : `أهلاً بك في متجر عيسى علي 🤍 إليك أبرز المنتجات المتوفرة لدينا حالياً:\n\n${lines}`,
              provider: persistedProvider,
              model: 'local-catalog',
              createdAtMs: Date.now(),
              matchedProducts: shown,
            };
            await appendMessage(convId, fallbackMsg, currentMsgs.length + 2);
          }
        } finally {
          setSending(false);
        }
      };

      await fetchAndAppendChat();
    } catch (err) {
      handleAiFailure(err, 'حدث خطأ أثناء الإرسال.');
      setSending(false);
    }
  };

  const handleDeleteConversation = async (convId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConversations((prev) => prev.filter((c) => c.id !== convId));
    if (activeConvId === convId) setActiveConvId(null);
    if (user) await deleteCloudConversation(convId).catch(() => {});
  };

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const filteredConversations = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  return (
    <div className="flex flex-1 min-h-[calc(100vh-4rem)] max-w-[1440px] w-full mx-auto relative">
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-slate-950/40 z-30 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Hidden File Pickers */}
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/*"
        multiple={isAdmin}
        onChange={handleImageFileSelected}
        className="hidden"
      />
      <input
        ref={videoUploadRef}
        type="file"
        accept="video/*"
        onChange={(e) => handleGeneralMediaSelected(e, 'video')}
        className="hidden"
      />
      <input
        ref={audioUploadRef}
        type="file"
        accept="audio/*"
        onChange={(e) => handleGeneralMediaSelected(e, 'audio')}
        className="hidden"
      />
      <input
        ref={docUploadRef}
        type="file"
        accept=".csv,.json,.txt,.md,.pdf"
        onChange={(e) => handleGeneralMediaSelected(e, 'document')}
        className="hidden"
      />

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 right-0 z-40 w-72 bg-white dark:bg-[#161B22] border-l border-stone-200 dark:border-slate-800 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-4 border-b border-stone-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveConvId(null);
                setPendingImage(null);
                setMobileSidebarOpen(false);
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {isAdmin ? 'جلسة إدارة جديدة' : 'محادثة تسوق جديدة'}
            </button>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="p-2 text-slate-500 lg:hidden"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في الجلسات..."
              className="w-full pr-9 pl-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingConversations ? (
            <div className="p-3 space-y-2">
              <div className="h-10 rounded-lg bg-stone-100 dark:bg-slate-800 animate-pulse" />
              <div className="h-10 rounded-lg bg-stone-100 dark:bg-slate-800 animate-pulse" />
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {isAdmin
                ? 'ارفع صورة أو فيديو أو ملف منتجات أو صوت لتنظيم متجرك فوراً.'
                : 'ارفع صورة لأي منتج للبحث عنه في المتجر أو اسأل المساعد الذكي.'}
            </div>
          ) : (
            filteredConversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => {
                  setActiveConvId(conv.id);
                  setMobileSidebarOpen(false);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setActiveConvId(conv.id);
                }}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
                  conv.id === activeConvId
                    ? 'bg-stone-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-stone-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{conv.title}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums truncate">
                    {conv.provider === 'groq' ? 'Groq' : 'Gemini'} · {conv.messageCount} رسالة ·{' '}
                    {formatTime(conv.updatedAtMs)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteConversation(conv.id, e)}
                  className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600"
                  aria-label="حذف الجلسة"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="p-4 border-t border-stone-200 dark:border-slate-800 space-y-3">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {user
              ? firestoreConnected
                ? 'متصل بـ Firebase Firestore'
                : 'جاري مزامنة Firestore'
              : 'وضع محلي · سجل دخولك للحفظ'}
          </div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 rounded-lg"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {isDark ? 'فاتح' : 'داكن'}
            </button>
            <button
              type="button"
              onClick={onOpenStorefront}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              عرض المتجر ({products.length})
            </button>
          </div>
        </div>
      </aside>

      {/* Main Assistant Viewport */}
      <section className="flex-1 flex flex-col min-w-0 bg-[#FAF9F6] dark:bg-[#0D1117]">
        {/* Toolbar */}
        <div className="px-4 sm:px-6 py-3 bg-white dark:bg-[#161B22] border-b border-stone-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden p-2 text-slate-600 dark:text-slate-300 rounded-lg"
            >
              <PanelRightOpen className="w-5 h-5" />
            </button>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  onChangeProvider('auto');
                  if (user) updateUserPreferences(user, 'auto', voiceName).catch(() => {});
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  provider === 'auto'
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                تلقائي (يبحث عن أي مفتاح شغال)
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeProvider('groq');
                  if (user) updateUserPreferences(user, 'groq', voiceName).catch(() => {});
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  provider === 'groq'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Groq
              </button>
              <button
                type="button"
                onClick={() => onChangeProvider('openai_compatible')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  provider === 'openai_compatible'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                مزودات مجانية / مخصص
              </button>
              {providerStatus.geminiConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeProvider('gemini');
                    if (user) updateUserPreferences(user, 'gemini', voiceName).catch(() => {});
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    provider === 'gemini'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Gemini
                </button>
              )}
            </div>

            {provider === 'groq' && (
              <select
                value={groqModel}
                onChange={(e) => setGroqModel(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg max-w-[210px]"
              >
                {(freeProviders.find((fp) => fp.providerId === 'groq')?.models || [])
                  .filter((m) => m.kind !== 'audio')
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                {!freeProviders.some((fp) => fp.providerId === 'groq') && (
                  <>
                    <option value="llama-3.3-70b-versatile">Llama 3.3 · 70B</option>
                    <option value="llama-3.1-8b-instant">Llama 3.1 · 8B</option>
                  </>
                )}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFreeModelsDrawer((p) => !p)}
              className="px-2.5 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:border-teal-600 border border-stone-200 dark:border-slate-700 rounded-lg whitespace-nowrap"
            >
              {showFreeModelsDrawer ? 'إخفاء النماذج المجانية' : 'النماذج المجانية'}
            </button>
            {isAdmin && (
              <>
                {onOpenFreeModelsTab && (
                  <button
                    type="button"
                    onClick={onOpenFreeModelsTab}
                    className="px-2.5 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-lg whitespace-nowrap"
                  >
                    فحص كل النماذج
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setKeyRequiredPrompt((prev) =>
                      prev === null
                        ? 'يمكنك فحص المفاتيح المتاحة في المتغيرات والخزنة أو إضافة أي مفتاح AI مجاني مباشرة هنا.'
                        : null,
                    )
                  }
                  className="px-2.5 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-lg whitespace-nowrap"
                >
                  {providerStatus.workingProviders && providerStatus.workingProviders.length > 0
                    ? `المفاتيح (${providerStatus.availableKeyCount || providerStatus.workingProviders.length})`
                    : 'إضافة / فحص مفتاح مجاني'}
                </button>
              </>
            )}
            <select
              value={voiceName}
              onChange={(e) => {
                const v = e.target.value as VoiceName;
                onChangeVoice(v);
                if (user) {
                  updateUserPreferences(user, provider === 'groq' ? 'groq' : 'auto', v).catch(
                    () => {},
                  );
                }
              }}
              className="px-2.5 py-1.5 text-xs bg-stone-100 dark:bg-slate-800 rounded-lg"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  صوت: {v.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setAutoSpeak((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                autoSpeak
                  ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-600 text-teal-700 dark:text-teal-300'
                  : 'bg-white dark:bg-slate-900 border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              نطق تلقائي
            </button>
          </div>
        </div>

        {showFreeModelsDrawer && (
          <div className="mx-4 sm:mx-6 mt-3 p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                النماذج المجانية المتاحة والربط التلقائي ({freeProviders.filter((fp) => fp.hasKey).length} مزود مربوط)
              </div>
              {isAdmin && onOpenFreeModelsTab && (
                <button
                  type="button"
                  onClick={onOpenFreeModelsTab}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline"
                >
                  فتح صفحة فحص النماذج وإصلاحها ←
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {freeProviders.map((fp) => (
                <div
                  key={fp.providerId}
                  className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                    fp.hasKey
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900'
                      : 'bg-stone-50 dark:bg-slate-900 border-stone-200 dark:border-slate-800 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{fp.providerLabel}</span>
                    <span
                      className={`text-[10px] font-semibold ${
                        fp.hasKey
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {fp.hasKey ? 'مربوط وجاهز' : 'غير مربوط'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {fp.models.slice(0, 4).map((m) => (
                      <span
                        key={m.id}
                        dir="ltr"
                        className="text-[10px] font-mono px-1.5 py-0.5 bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                      >
                        {m.title}
                      </span>
                    ))}
                    {fp.models.length > 4 && (
                      <span className="text-[10px] text-slate-500">+{fp.models.length - 4}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {providerStatus.workingProviders && providerStatus.workingProviders.length > 0 && !keyRequiredPrompt && (
          <div className="mx-4 sm:mx-6 mt-3 px-3.5 py-2 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900 rounded-xl flex items-center justify-between gap-2 text-[11px] text-emerald-800 dark:text-emerald-300">
            <span>
              التبديل التلقائي نشط · المزودات الجاهزة: {providerStatus.workingProviders.join(' · ')}
            </span>
          </div>
        )}

        {keyRequiredPrompt !== null && (
          <div className="mx-4 sm:mx-6 mt-4">
            <QuickAiKeyPromptCard
              isAdmin={isAdmin}
              adminToken={adminToken}
              errorText={keyRequiredPrompt}
              onDismiss={() => setKeyRequiredPrompt(null)}
              onVaultChanged={onVaultChanged}
              onOpenStorefront={onOpenStorefront}
              onOpenAdminLogin={onOpenAdminLogin}
              onAdminTokenRefreshed={onAdminTokenRefreshed}
              onAdminSessionInvalid={onAdminSessionInvalid}
              onKeyReady={async () => {
                setKeyRequiredPrompt(null);
                setErrorMsg(null);
                const retry = retryActionRef.current;
                retryActionRef.current = null;
                if (retry) await retry();
              }}
            />
          </div>
        )}

        {errorMsg && (
          <div className="mx-4 sm:mx-6 mt-4 p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button type="button" onClick={() => setErrorMsg(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Messages Thread */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-3xl mx-auto space-y-5">
            {activeMessages.length === 0 && !pendingImage ? (
              <div className="py-8 space-y-8">
                <div className="space-y-3">
                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
                    {isAdmin
                      ? 'مساعد إدارة المتجر متعدد الوسائط'
                      : 'مساعد التسوق والبحث بالصورة'}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                    {isAdmin
                      ? 'ارفع صورة منتج، فيديو شرح، ملف صوتي، أو ملف كتالوج (CSV / PDF / TXT). عند رفع أي صورة سأسألك أولاً: هل هي للإضافة في المتجر أم للبحث عن منتج مشابه؟'
                      : 'يمكنك سؤال المساعد عن أي منتج في المتجر، أو رفع صورة لمنتج للبحث عنه في الكتالوج ومعرفة هل هو متوفر أم غير موجود.'}
                  </p>
                </div>

                {/* Quick Media Upload Cards */}
                {isAdmin ? (
                  <div className="space-y-3">
                    {onOpenMediaMatcher && (
                      <button
                        type="button"
                        onClick={onOpenMediaMatcher}
                        className="w-full p-4 bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-xl text-right flex items-center justify-between gap-3 transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="text-sm font-bold text-teal-900 dark:text-teal-200">
                            محلل الفيديو ومطابقة الصور بالأكواد (أداة الأدمن المتخصصة)
                          </div>
                          <p className="text-xs text-teal-700 dark:text-teal-400">
                            ارفع فيديو لاستخراج الصور المكتوب عليها أكواد المنتجات، وارفع صوراً متعددة لاستخراج الصور المطابقة ونشرها مباشرة للمتجر.
                          </p>
                        </div>
                        <Video className="w-6 h-6 text-teal-700 dark:text-teal-300 shrink-0" />
                      </button>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <button
                        type="button"
                        onClick={() => imageUploadRef.current?.click()}
                        className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                      >
                        <ImageIcon className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                        <div className="text-sm font-semibold">رفع صورة أو عدة صور</div>
                        <p className="text-xs text-slate-500">إضافة للمتجر أو بحث بصري</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => videoUploadRef.current?.click()}
                        className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                      >
                        <Video className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                        <div className="text-sm font-semibold">رفع فيديو</div>
                        <p className="text-xs text-slate-500">استخراج لقطات الأكواد والمنتجات</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => audioUploadRef.current?.click()}
                        className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                      >
                        <FileAudio className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                        <div className="text-sm font-semibold">رفع ملف صوتي</div>
                        <p className="text-xs text-slate-500">تفريغ وتنظيم الطلبات</p>
                      </button>

                      <button
                        type="button"
                        onClick={() => docUploadRef.current?.click()}
                        className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                      >
                        <FileText className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                        <div className="text-sm font-semibold">رفع ملف / كتالوج</div>
                        <p className="text-xs text-slate-500">استيراد CSV / PDF / TXT</p>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={() => imageUploadRef.current?.click()}
                      className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                    >
                      <ImageIcon className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                      <div className="text-sm font-semibold">بحث بصورة عن منتج</div>
                      <p className="text-xs text-slate-500">ارفع صورة للبحث في المتجر</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => startRecording()}
                      className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                    >
                      <Mic className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                      <div className="text-sm font-semibold">بحث صوتي فوري</div>
                      <p className="text-xs text-slate-500">سجّل سؤالك بصوتك مباشرة</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => docUploadRef.current?.click()}
                      className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                    >
                      <FileText className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                      <div className="text-sm font-semibold">رفع ملف أو قائمة</div>
                      <p className="text-xs text-slate-500">PDF / CSV / TXT للمقارنة</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => audioUploadRef.current?.click()}
                      className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right space-y-2 transition-colors"
                    >
                      <FileAudio className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                      <div className="text-sm font-semibold">إرفاق ملف صوتي</div>
                      <p className="text-xs text-slate-500">استفسار صوتي سريع</p>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(isAdmin ? ADMIN_STARTER_PROMPTS : CUSTOMER_STARTER_PROMPTS).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleSend(p)}
                      className="p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl text-right text-sm text-slate-700 dark:text-slate-300 leading-relaxed transition-colors"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <article
                    key={msg.id}
                    className={`rounded-2xl p-4 sm:p-5 space-y-3 ${
                      isUser
                        ? 'bg-stone-200/70 dark:bg-slate-800/80 mr-0 sm:mr-12'
                        : 'bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 ml-0 sm:ml-6'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {isUser ? 'أنت' : 'أثير لإدارة المتجر'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatTime(msg.createdAtMs)}</span>
                      </div>

                      {!isUser && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => playMessageAudio(msg.id, msg.text)}
                            disabled={loadingTtsId === msg.id}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs hover:text-teal-700 dark:hover:text-teal-400 rounded-md hover:bg-stone-100 dark:hover:bg-slate-800"
                          >
                            {speakingId === msg.id ? (
                              <>
                                <VolumeX className="w-3.5 h-3.5" />
                                إيقاف
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" />
                                {loadingTtsId === msg.id ? 'جاري التحضير...' : 'استماع'}
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyText(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-md hover:bg-stone-100 dark:hover:bg-slate-800"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-teal-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            نسخ
                          </button>
                        </div>
                      )}
                    </div>

                    {msg.attachedImageDataUrl && isUser && (
                      <img
                        src={msg.attachedImageDataUrl}
                        alt="الصورة المرفقة"
                        className="w-44 h-44 object-cover rounded-xl border border-stone-200 dark:border-slate-700"
                      />
                    )}

                    <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.text}</p>

                    {/* Extracted Products Ready to Publish */}
                    {msg.extractedProducts && msg.extractedProducts.length > 0 && (
                      <div className="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-3">
                        <div className="text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                          المنتجات المستخرجة ({msg.extractedProducts.length})
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {msg.extractedProducts.map((item, idx) => {
                            const thumb =
                              msg.extractedImages?.[idx] ??
                              (idx === 0 ? msg.attachedImageDataUrl || null : null);
                            return (
                              <div
                                key={idx}
                                className="p-3.5 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl flex items-start gap-3"
                              >
                                {thumb && (
                                  <img
                                    src={thumb}
                                    alt={item.name}
                                    className="w-14 h-14 object-cover rounded-lg border border-stone-200 dark:border-slate-700 shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="text-sm font-bold truncate">{item.name}</div>
                                  <div className="text-xs text-slate-500 tabular-nums">
                                    {item.category} · {item.price} {storeProfile.currency}
                                    {item.sku ? ` · ${item.sku}` : ''}
                                  </div>
                                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                                    {item.description}
                                  </p>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {isAdmin && activeConvId && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              disabled={msg.published || publishingMsgId === msg.id}
                              onClick={() => handlePublishExtracted(activeConvId, msg)}
                              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
                            >
                              <Store className="w-4 h-4" />
                              {msg.published
                                ? 'تمت الإضافة للمتجر'
                                : publishingMsgId === msg.id
                                  ? 'جاري النشر...'
                                  : 'اعتماد ونشر في المتجر'}
                            </button>
                            {msg.published && (
                              <button
                                type="button"
                                onClick={onOpenStorefront}
                                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                              >
                                عرض في المتجر
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Visual Search Matched Store Products */}
                    {msg.matchedProducts && msg.matchedProducts.length > 0 && (
                      <div className="pt-3 border-t border-stone-100 dark:border-slate-800 space-y-2.5">
                        <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                          المنتجات المطابقة في متجرك
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {msg.matchedProducts.map((p) => (
                            <div
                              key={p.id}
                              className="p-3 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl flex items-center gap-3"
                            >
                              {(p.localImageDataUrl || p.staticImageUrl) && (
                                <img
                                  src={p.localImageDataUrl || p.staticImageUrl}
                                  alt={p.name}
                                  className="w-14 h-14 object-cover rounded-lg shrink-0"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold truncate">{p.name}</div>
                                <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                                  {p.price} {p.currency} · {p.stock > 0 ? 'الكمية محدودة' : 'غير متوفر حالياً'}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={onOpenStorefront}
                          className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                        >
                          الانتقال إلى المتجر
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}

            {/* CRITICAL: Interactive Prompt Asking Admin Whether Uploaded Image is for Store Addition or Store Search */}
            {isAdmin && pendingImage && (
              <div className="bg-white dark:bg-[#161B22] border-2 border-teal-600/50 rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <img
                      src={pendingImage.dataUrl}
                      alt={pendingImage.fileName}
                      className="w-20 h-20 object-cover rounded-xl border border-stone-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="space-y-1">
                      <div className="text-xs text-slate-500">{pendingImage.fileName}</div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                        هل هذه الصورة لإضافتها كمنتج في المتجر، أم للبحث عن منتج مشابه داخل المتجر؟
                      </h3>
                    </div>
                  </div>
                  <button type="button" onClick={() => setPendingImage(null)}>
                    <X className="w-5 h-5 text-slate-400" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleImageDecision('add-to-store')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    إضافة كمنتج في المتجر
                  </button>
                  <button
                    type="button"
                    onClick={() => handleImageDecision('search-store')}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
                  >
                    <Search className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    البحث في المتجر بهذه الصورة
                  </button>
                </div>
              </div>
            )}

            {(sending || analyzingMedia) && (
              <div className="rounded-xl p-4 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 text-sm text-slate-500">
                {analyzingMedia ? 'جاري فحص الصورة أو الملف وتنظيم البيانات...' : 'جاري كتابة الرد...'}
              </div>
            )}

            <div ref={threadEndRef} />
          </div>
        </div>

        {/* Multimodal Composer */}
        <div className="p-4 sm:px-6 bg-white dark:bg-[#161B22] border-t border-stone-200 dark:border-slate-800 space-y-2.5">
          <div className="max-w-3xl mx-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => imageUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
            >
              <ImageIcon className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              {isAdmin ? 'صورة' : 'بحث بصورة في المتجر'}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => videoUploadRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
              >
                <Video className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                فيديو
              </button>
            )}
            <button
              type="button"
              onClick={() => audioUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
            >
              <FileAudio className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              ملف صوت
            </button>
            <button
              type="button"
              onClick={() => docUploadRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
            >
              <Paperclip className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              ملف (CSV / PDF / TXT)
            </button>
            <button
              type="button"
              onClick={() => startBrowserSpeechDictation()}
              disabled={speechDictating || recording}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg ${
                speechDictating
                  ? 'bg-teal-700 text-white'
                  : 'bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700'
              }`}
            >
              <Mic className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              {speechDictating ? 'تحدّث الآن...' : 'إملاء صوتي فوري'}
            </button>
          </div>

          <div className="max-w-3xl mx-auto flex items-end gap-2.5 bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl p-2 focus-within:ring-2 focus-within:ring-teal-600/30">
            <button
              type="button"
              onClick={recording ? stopRecording : startRecording}
              disabled={transcribing || sending}
              className={`p-2.5 rounded-lg transition-colors shrink-0 flex items-center gap-1.5 ${
                recording
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-stone-200/70 dark:hover:bg-slate-800'
              }`}
              title="تسجيل صوتي"
            >
              {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {recording && (
                <span className="text-xs font-mono tabular-nums">
                  {formatDuration(recordSeconds)}
                </span>
              )}
            </button>

            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={
                transcribing
                  ? 'جاري تفريغ الصوت...'
                  : speechDictating
                    ? 'جاري الاستماع لصوتك بالمتصفح...'
                    : isAdmin
                      ? 'اسأل عن إدارة المتجر أو ارفع صورة / فيديو / ملف...'
                      : 'اسأل عن أي منتج أو استخدم الميكروفون أو ارفع صورة / ملف...'
              }
              className="flex-1 bg-transparent resize-none py-2 px-1 text-sm sm:text-base focus:outline-none max-h-40"
            />

            <button
              type="button"
              onClick={() => handleSend()}
              disabled={!input.trim() || sending || recording || transcribing}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              إرسال
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
