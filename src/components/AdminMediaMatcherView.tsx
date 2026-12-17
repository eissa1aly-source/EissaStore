import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Link2,
  Plus,
  Search,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type { StoreCurrency } from '../lib/firebase';
import {
  type ProcessedImagePayload,
  type VideoKeyframe,
  captureCurrentVideoFrame,
  compressImageFile,
  extractVideoKeyframes,
  isAiKeyRequiredClientError,
  safeParseJsonResponse,
} from '../lib/mediaProcessing';
import { QuickAiKeyPromptCard } from './QuickAiKeyPromptCard';
import { adminFetch } from '../lib/adminSession';

interface DraftPublishEntry {
  draft: {
    name: string;
    category: string;
    price: number;
    stock: number;
    sku: string;
    description: string;
  };
  imageDataUrl?: string | null;
}

interface AdminMediaMatcherViewProps {
  adminToken: string | null;
  currency: StoreCurrency;
  onPublishProducts: (drafts: DraftPublishEntry[]) => Promise<void>;
  onOpenStorefront: () => void;
  onVaultChanged?: () => void | Promise<void>;
  onAdminTokenRefreshed?: (token: string) => void;
  onAdminSessionInvalid?: () => void;
}

interface AnalyzedFrameState extends VideoKeyframe {
  analyzed: boolean;
  hasProductCode: boolean;
  codesText: string;
  productName: string;
  category: string;
  price: number;
  stock: number;
  description: string;
  codeLocation: string;
  confidence: 'high' | 'medium' | 'low';
  selected: boolean;
  published: boolean;
}

interface UploadedPhotoState extends ProcessedImagePayload {
  analyzed: boolean;
  codesText: string;
  productName: string;
  category: string;
  price: number;
  stock: number;
  visualSignature: string;
  description: string;
  confidence: 'high' | 'medium' | 'low';
  published: boolean;
}

interface MatchPairState {
  id: string;
  videoFrameId: string;
  imageId: string;
  matchedCode: string;
  matchType: 'code_and_visual' | 'code_exact' | 'visual_similarity';
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  description: string;
  useUploadedPhoto: boolean;
  published: boolean;
}

function splitCodesText(text: string): string[] {
  return text
    .split(/[,،\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function AdminMediaMatcherView({
  adminToken,
  currency,
  onPublishProducts,
  onOpenStorefront,
  onVaultChanged,
  onAdminTokenRefreshed,
  onAdminSessionInvalid,
}: AdminMediaMatcherViewProps) {
  // Video states
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [frameCountTarget, setFrameCountTarget] = useState<number>(20);
  const [videoNotes, setVideoNotes] = useState('');
  const [extractingVideo, setExtractingVideo] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{ done: number; total: number } | null>(null);
  const [analyzingVideo, setAnalyzingVideo] = useState(false);
  const [videoFrames, setVideoFrames] = useState<AnalyzedFrameState[]>([]);
  const [showOnlyCodedFrames, setShowOnlyCodedFrames] = useState(true);

  // Multi-Image states
  const [uploadedPhotos, setUploadedPhotos] = useState<UploadedPhotoState[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [analyzingPhotos, setAnalyzingPhotos] = useState(false);
  const [photoNotes, setPhotoNotes] = useState('');

  // Matching states
  const [matchingBusy, setMatchingBusy] = useState(false);
  const [matchSummary, setMatchSummary] = useState<string | null>(null);
  const [matches, setMatches] = useState<MatchPairState[]>([]);
  const [unmatchedImageIds, setUnmatchedImageIds] = useState<string[]>([]);
  const [unmatchedVideoFrameIds, setUnmatchedVideoFrameIds] = useState<string[]>([]);

  // Feedback / publishing
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [keyRequiredPrompt, setKeyRequiredPrompt] = useState<string | null>(null);
  const retryActionRef = useRef<(() => Promise<void>) | null>(null);

  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const videoPlayerRef = useRef<HTMLVideoElement | null>(null);
  const multiPhotoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  const codedFrames = useMemo(
    () => videoFrames.filter((f) => f.hasProductCode || splitCodesText(f.codesText).length > 0),
    [videoFrames],
  );

  const visibleVideoFrames = useMemo(() => {
    if (!showOnlyCodedFrames) return videoFrames;
    const anyAnalyzed = videoFrames.some((f) => f.analyzed);
    if (!anyAnalyzed) return videoFrames;
    return codedFrames.length > 0 ? codedFrames : videoFrames;
  }, [videoFrames, codedFrames, showOnlyCodedFrames]);

  const handleVideoSelected = (file: File | undefined) => {
    if (!file) return;
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    const nextUrl = URL.createObjectURL(file);
    setVideoFile(file);
    setVideoPreviewUrl(nextUrl);
    setVideoFrames([]);
    setMatches([]);
    setMatchSummary(null);
    setNotice(null);
  };

  const handleExtractAndAnalyzeVideo = async () => {
    if (!videoFile) return;
    setNotice(null);
    setExtractingVideo(true);
    setExtractProgress({ done: 0, total: frameCountTarget });
    try {
      const { frames } = await extractVideoKeyframes(videoFile, {
        maxFrames: frameCountTarget,
        maxWidth: 960,
        quality: 0.84,
        onProgress: (done, total) => setExtractProgress({ done, total }),
      });

      const initialStates: AnalyzedFrameState[] = frames.map((f) => ({
        ...f,
        analyzed: false,
        hasProductCode: false,
        codesText: '',
        productName: `لقطة ${f.timestampLabel}`,
        category: 'عام',
        price: 0,
        stock: 10,
        description: '',
        codeLocation: '',
        confidence: 'medium',
        selected: false,
        published: false,
      }));
      setVideoFrames(initialStates);
      setExtractingVideo(false);
      setExtractProgress(null);

      await analyzeVideoFrameList(initialStates);
    } catch (err) {
      setExtractingVideo(false);
      setExtractProgress(null);
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر استخراج لقطات الفيديو.',
      });
    }
  };

  const analyzeVideoFrameList = async (targetFrames: AnalyzedFrameState[]) => {
    if (targetFrames.length === 0) return;
    setAnalyzingVideo(true);
    setNotice(null);
    setKeyRequiredPrompt(null);
    try {
      const chunkSize = 4;
      const mergedMap = new Map<string, AnalyzedFrameState>(targetFrames.map((f) => [f.id, f]));

      for (let start = 0; start < targetFrames.length; start += chunkSize) {
        const chunk = targetFrames.slice(start, start + chunkSize);
        const res = await adminFetch(
          '/api/admin/ai/analyze-video-codes',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              frames: chunk.map((f) => ({
                id: f.id,
                index: f.index,
                timestampSec: f.timestampSec,
                timestampLabel: f.timestampLabel,
                base64: f.base64,
                mimeType: f.mimeType,
              })),
              userNotes: videoNotes.trim(),
              currency,
            }),
          },
          {
            adminToken,
            onTokenRefreshed: onAdminTokenRefreshed,
            onSessionInvalid: onAdminSessionInvalid,
          },
        );

        const data = await safeParseJsonResponse<{
          results?: Array<{
            frameId: string;
            hasProductCode: boolean;
            codes: string[];
            productName: string;
            category: string;
            detectedPrice: number;
            description: string;
            codeLocation: string;
            confidence: 'high' | 'medium' | 'low';
          }>;
        }>(res, 'تعذر تحليل لقطات الفيديو.');

        for (const r of data.results || []) {
          const prev = mergedMap.get(r.frameId);
          if (!prev) continue;
          const codes = Array.isArray(r.codes) ? r.codes.map((c) => String(c).trim()).filter(Boolean) : [];
          const hasCode = Boolean(r.hasProductCode) || codes.length > 0;
          mergedMap.set(r.frameId, {
            ...prev,
            analyzed: true,
            hasProductCode: hasCode,
            codesText: codes.join(', '),
            productName: r.productName || prev.productName,
            category: r.category || 'عام',
            price: Number(r.detectedPrice) || 0,
            description: r.description || r.productName || '',
            codeLocation: r.codeLocation || '',
            confidence: r.confidence || 'medium',
            selected: hasCode,
          });
        }
      }

      const finalList = Array.from(mergedMap.values()).sort((a, b) => a.index - b.index);
      setVideoFrames(finalList);
      const foundCount = finalList.filter(
        (f) => f.hasProductCode || splitCodesText(f.codesText).length > 0,
      ).length;
      setNotice({
        type: 'ok',
        text: `تم فحص ${finalList.length} لقطة من الفيديو واستخراج ${foundCount} لقطة مكتوب عليها كود منتج.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل تحليل الفيديو بالذكاء الاصطناعي.';
      if (isAiKeyRequiredClientError(err)) {
        retryActionRef.current = () => analyzeVideoFrameList(targetFrames);
        setKeyRequiredPrompt(msg);
      } else {
        setNotice({ type: 'err', text: msg });
      }
    } finally {
      setAnalyzingVideo(false);
    }
  };

  const handleCaptureManualFrame = () => {
    const el = videoPlayerRef.current;
    if (!el) return;
    const snap = captureCurrentVideoFrame(el, videoFrames.length);
    if (!snap) {
      setNotice({ type: 'err', text: 'شغّل الفيديو أولاً أو حرك المؤشر لالتقاط اللقطة.' });
      return;
    }
    const nextFrame: AnalyzedFrameState = {
      ...snap,
      analyzed: false,
      hasProductCode: true,
      codesText: '',
      productName: `لقطة يدوية ${snap.timestampLabel}`,
      category: 'عام',
      price: 0,
      stock: 10,
      description: '',
      codeLocation: 'التقاط يدوي',
      confidence: 'high',
      selected: true,
      published: false,
    };
    setVideoFrames((prev) => [...prev, nextFrame]);
    setNotice({
      type: 'ok',
      text: `تم التقاط اللقطة عند ${snap.timestampLabel}. يمكنك تحليلها أو تعديل كودها مباشرة.`,
    });
  };

  const handleMultiPhotosSelected = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    setLoadingPhotos(true);
    setNotice(null);
    try {
      const processed: UploadedPhotoState[] = [];
      for (const file of list) {
        const img = await compressImageFile(file, { maxDimension: 1200, quality: 0.86 });
        processed.push({
          ...img,
          analyzed: false,
          codesText: '',
          productName: file.name.replace(/\.[^.]+$/, ''),
          category: 'عام',
          price: 0,
          stock: 10,
          visualSignature: '',
          description: '',
          confidence: 'medium',
          published: false,
        });
      }
      setUploadedPhotos((prev) => [...prev, ...processed]);
      setNotice({
        type: 'ok',
        text: `تم تجهيز ورفع ${processed.length} صورة بنجاح. اضغط "قراءة أكواد الصور بالذكاء" لاستخراج الأرقام والأكواد.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر تحميل الصور المرفوعة.',
      });
    } finally {
      setLoadingPhotos(false);
    }
  };

  const handleExtractPhotoCodes = async () => {
    if (uploadedPhotos.length === 0) return;
    setAnalyzingPhotos(true);
    setNotice(null);
    setKeyRequiredPrompt(null);
    try {
      const chunkSize = 4;
      const mergedMap = new Map<string, UploadedPhotoState>(
        uploadedPhotos.map((p) => [p.id, p]),
      );

      for (let start = 0; start < uploadedPhotos.length; start += chunkSize) {
        const chunk = uploadedPhotos.slice(start, start + chunkSize);
        const res = await adminFetch(
          '/api/admin/ai/extract-image-codes',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              images: chunk.map((p) => ({
                id: p.id,
                fileName: p.fileName,
                base64: p.base64,
                mimeType: p.mimeType,
              })),
              userNotes: photoNotes.trim(),
              currency,
            }),
          },
          {
            adminToken,
            onTokenRefreshed: onAdminTokenRefreshed,
            onSessionInvalid: onAdminSessionInvalid,
          },
        );

        const data = await safeParseJsonResponse<{
          results?: Array<{
            imageId: string;
            codes: string[];
            productName: string;
            category: string;
            detectedPrice: number;
            visualSignature: string;
            description: string;
            confidence: 'high' | 'medium' | 'low';
          }>;
        }>(res, 'تعذر قراءة أكواد الصور.');

        for (const r of data.results || []) {
          const prev = mergedMap.get(r.imageId);
          if (!prev) continue;
          const codes = Array.isArray(r.codes) ? r.codes.map((c) => String(c).trim()).filter(Boolean) : [];
          mergedMap.set(r.imageId, {
            ...prev,
            analyzed: true,
            codesText: codes.join(', '),
            productName: r.productName || prev.productName,
            category: r.category || 'عام',
            price: Number(r.detectedPrice) || 0,
            visualSignature: r.visualSignature || '',
            description: r.description || r.productName || '',
            confidence: r.confidence || 'medium',
          });
        }
      }

      const nextList = Array.from(mergedMap.values());
      setUploadedPhotos(nextList);
      setNotice({
        type: 'ok',
        text: `تم فحص ${nextList.length} صورة واستخراج أرقام/أكواد المنتجات المكتوبة عليها بنجاح.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل قراءة أكواد الصور.';
      if (isAiKeyRequiredClientError(err)) {
        retryActionRef.current = handleExtractPhotoCodes;
        setKeyRequiredPrompt(msg);
      } else {
        setNotice({ type: 'err', text: msg });
      }
    } finally {
      setAnalyzingPhotos(false);
    }
  };

  const handleMatchImagesWithVideo = async () => {
    if (videoFrames.length === 0 || uploadedPhotos.length === 0) return;
    setMatchingBusy(true);
    setNotice(null);
    setKeyRequiredPrompt(null);
    try {
      const targetFrames = codedFrames.length > 0 ? codedFrames : videoFrames;
      const res = await adminFetch(
        '/api/admin/ai/match-images-with-video',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            videoFrames: targetFrames.map((f) => ({
              id: f.id,
              timestampLabel: f.timestampLabel,
              codes: splitCodesText(f.codesText),
              productName: f.productName,
              category: f.category,
              detectedPrice: f.price,
              description: f.description,
              base64: f.base64,
              mimeType: f.mimeType,
            })),
            uploadedImages: uploadedPhotos.map((p) => ({
              id: p.id,
              fileName: p.fileName,
              codes: splitCodesText(p.codesText),
              productName: p.productName,
              category: p.category,
              detectedPrice: p.price,
              visualSignature: p.visualSignature,
              description: p.description,
              base64: p.base64,
              mimeType: p.mimeType,
            })),
            userNotes: `${videoNotes} ${photoNotes}`.trim(),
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
        matches?: Array<{
          videoFrameId: string;
          imageId: string;
          matchedCode: string;
          matchType: 'code_and_visual' | 'code_exact' | 'visual_similarity';
          confidence: 'high' | 'medium' | 'low';
          reason: string;
          suggestedName: string;
          suggestedCategory: string;
          suggestedPrice: number;
          suggestedDescription: string;
        }>;
        unmatchedImageIds?: string[];
        unmatchedVideoFrameIds?: string[];
      }>(res, 'تعذر مطابقة الصور مع الفيديو.');

      const nextMatches: MatchPairState[] = (data.matches || []).map((m, idx) => ({
        id: `match_${idx}_${m.videoFrameId}_${m.imageId}`,
        videoFrameId: m.videoFrameId,
        imageId: m.imageId,
        matchedCode: m.matchedCode || '',
        matchType: m.matchType || 'code_exact',
        confidence: m.confidence || 'medium',
        reason: m.reason || 'تطابق الكود ومواصفات المنتج',
        name: m.suggestedName || 'منتج متطابق',
        category: m.suggestedCategory || 'عام',
        price: Number(m.suggestedPrice) || 0,
        stock: 10,
        description: m.suggestedDescription || m.suggestedName || '',
        useUploadedPhoto: true,
        published: false,
      }));

      setMatches(nextMatches);
      setMatchSummary(data.summary || null);
      setUnmatchedImageIds(Array.isArray(data.unmatchedImageIds) ? data.unmatchedImageIds : []);
      setUnmatchedVideoFrameIds(
        Array.isArray(data.unmatchedVideoFrameIds) ? data.unmatchedVideoFrameIds : [],
      );
      setNotice({
        type: 'ok',
        text: `اكتملت المطابقة: تم العثور على ${nextMatches.length} تطابق بين الصور المرفوعة ولقطات الفيديو.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشلت مطابقة الصور مع الفيديو.';
      if (isAiKeyRequiredClientError(err)) {
        retryActionRef.current = handleMatchImagesWithVideo;
        setKeyRequiredPrompt(msg);
      } else {
        setNotice({ type: 'err', text: msg });
      }
    } finally {
      setMatchingBusy(false);
    }
  };

  const publishEntries = async (entries: DraftPublishEntry[], successMsg: string) => {
    if (entries.length === 0 || publishing) return;
    setPublishing(true);
    setNotice(null);
    try {
      await onPublishProducts(entries);
      setNotice({ type: 'ok', text: successMsg });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر نشر المنتجات للمتجر.',
      });
    } finally {
      setPublishing(false);
    }
  };

  const handlePublishSingleFrame = async (f: AnalyzedFrameState) => {
    const sku = splitCodesText(f.codesText)[0] || `VID-${f.index + 1}`;
    await publishEntries(
      [
        {
          draft: {
            name: f.productName || `منتج ${sku}`,
            category: f.category || 'عام',
            price: f.price || 0,
            stock: f.stock || 10,
            sku,
            description: f.description || f.productName || `منتج مستخرج من الفيديو (${f.timestampLabel})`,
          },
          imageDataUrl: f.dataUrl,
        },
      ],
      `تم نشر المنتج (${sku}) بصورته إلى المتجر بنجاح.`,
    );
    setVideoFrames((prev) => prev.map((x) => (x.id === f.id ? { ...x, published: true } : x)));
  };

  const handlePublishSelectedFrames = async () => {
    const targets = videoFrames.filter((f) => f.selected && !f.published);
    if (targets.length === 0) return;
    await publishEntries(
      targets.map((f) => {
        const sku = splitCodesText(f.codesText)[0] || `VID-${f.index + 1}`;
        return {
          draft: {
            name: f.productName || `منتج ${sku}`,
            category: f.category || 'عام',
            price: f.price || 0,
            stock: f.stock || 10,
            sku,
            description: f.description || f.productName || `منتج مستخرج من الفيديو (${f.timestampLabel})`,
          },
          imageDataUrl: f.dataUrl,
        };
      }),
      `تم نشر ${targets.length} منتج من لقطات الفيديو إلى المتجر بنجاح.`,
    );
    const doneIds = new Set(targets.map((t) => t.id));
    setVideoFrames((prev) => prev.map((x) => (doneIds.has(x.id) ? { ...x, published: true } : x)));
  };

  const handlePublishAllUploadedPhotos = async () => {
    const targets = uploadedPhotos.filter((p) => !p.published);
    if (targets.length === 0) return;
    await publishEntries(
      targets.map((p, idx) => {
        const sku = splitCodesText(p.codesText)[0] || `IMG-${idx + 1}`;
        return {
          draft: {
            name: p.productName || `منتج ${sku}`,
            category: p.category || 'عام',
            price: p.price || 0,
            stock: p.stock || 10,
            sku,
            description: p.description || p.productName || `منتج مضاف من الصورة (${p.fileName})`,
          },
          imageDataUrl: p.dataUrl,
        };
      }),
      `تم رفع ونشر ${targets.length} منتج بالصور إلى المتجر بنجاح.`,
    );
    const doneIds = new Set(targets.map((t) => t.id));
    setUploadedPhotos((prev) => prev.map((x) => (doneIds.has(x.id) ? { ...x, published: true } : x)));
  };

  const handlePublishMatchPair = async (m: MatchPairState) => {
    const vf = videoFrames.find((f) => f.id === m.videoFrameId);
    const img = uploadedPhotos.find((p) => p.id === m.imageId);
    const imageUrl = m.useUploadedPhoto ? img?.dataUrl || vf?.dataUrl : vf?.dataUrl || img?.dataUrl;
    await publishEntries(
      [
        {
          draft: {
            name: m.name || `منتج ${m.matchedCode}`,
            category: m.category || 'عام',
            price: m.price || 0,
            stock: m.stock || 10,
            sku: m.matchedCode || 'MATCHED',
            description: m.description || m.reason || m.name,
          },
          imageDataUrl: imageUrl || null,
        },
      ],
      `تم نشر المنتج المطابق (${m.matchedCode || m.name}) إلى المتجر بنجاح.`,
    );
    setMatches((prev) => prev.map((x) => (x.id === m.id ? { ...x, published: true } : x)));
  };

  const handlePublishAllMatches = async () => {
    const pending = matches.filter((m) => !m.published);
    if (pending.length === 0) return;
    await publishEntries(
      pending.map((m) => {
        const vf = videoFrames.find((f) => f.id === m.videoFrameId);
        const img = uploadedPhotos.find((p) => p.id === m.imageId);
        const imageUrl = m.useUploadedPhoto
          ? img?.dataUrl || vf?.dataUrl
          : vf?.dataUrl || img?.dataUrl;
        return {
          draft: {
            name: m.name || `منتج ${m.matchedCode}`,
            category: m.category || 'عام',
            price: m.price || 0,
            stock: m.stock || 10,
            sku: m.matchedCode || 'MATCHED',
            description: m.description || m.reason || m.name,
          },
          imageDataUrl: imageUrl || null,
        };
      }),
      `تم نشر جميع المنتجات المطابقة (${pending.length}) إلى المتجر بنجاح.`,
    );
    const doneIds = new Set(pending.map((p) => p.id));
    setMatches((prev) => prev.map((x) => (doneIds.has(x.id) ? { ...x, published: true } : x)));
  };

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
            رفع المنتجات وتحليل الفيديو ومطابقة الأكواد بالذكاء
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            ارفع فيديو لاستخراج اللقطات المكتوب عليها كود المنتج، ثم ارفع صوراً متعددة فيها أرقام/أكواد ليطابقها الذكاء تلقائياً وينشرها للمتجر.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenStorefront}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl"
        >
          <Store className="w-4 h-4" />
          عرض المتجر الآن
        </button>
      </div>

      {keyRequiredPrompt !== null && (
        <QuickAiKeyPromptCard
          isAdmin={true}
          adminToken={adminToken}
          errorText={keyRequiredPrompt}
          onDismiss={() => setKeyRequiredPrompt(null)}
          onVaultChanged={onVaultChanged}
          onOpenStorefront={onOpenStorefront}
          onAdminTokenRefreshed={onAdminTokenRefreshed}
          onAdminSessionInvalid={onAdminSessionInvalid}
          onKeyReady={async () => {
            setKeyRequiredPrompt(null);
            setNotice(null);
            const retry = retryActionRef.current;
            retryActionRef.current = null;
            if (retry) await retry();
          }}
        />
      )}

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Step 1: Video Upload & AI Code Frame Extraction */}
      <section className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Film className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-bold">
              1. تحليل الفيديو واستخراج الصور المكتوب عليها كود المنتج
            </h2>
          </div>
          {videoFrames.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2.5 py-1 bg-stone-100 dark:bg-slate-800 rounded-lg tabular-nums">
                اللقطات: {videoFrames.length}
              </span>
              <span className="px-2.5 py-1 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 rounded-lg tabular-nums">
                بها كود: {codedFrames.length}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-3">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                handleVideoSelected(e.dataTransfer.files?.[0]);
              }}
              onClick={() => videoInputRef.current?.click()}
              className="p-5 border-2 border-dashed border-stone-300 dark:border-slate-700 hover:border-teal-600 rounded-xl bg-stone-50 dark:bg-slate-900 text-center cursor-pointer space-y-2 transition-colors"
            >
              <Video className="w-7 h-7 text-teal-700 dark:text-teal-400 mx-auto" />
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {videoFile
                  ? `${videoFile.name} (${(videoFile.size / (1024 * 1024)).toFixed(1)} MB)`
                  : 'اضغط لاختيار فيديو أو اسحبه هنا (MP4 / WebM / MOV بأي حجم)'}
              </div>
              <p className="text-[11px] text-slate-500">
                يتم تقطيع اللقطات محلياً في متصفحك بدون حد لحجم الفيديو ثم يقرأ الذكاء الأكواد المكتوبة على المنتجات
              </p>
            </div>
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              onChange={(e) => {
                handleVideoSelected(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="hidden"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  عدد لقطات الفحص
                </label>
                <select
                  value={frameCountTarget}
                  onChange={(e) => setFrameCountTarget(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                >
                  <option value={12}>12 لقطة (سريع)</option>
                  <option value={20}>20 لقطة (متوازن)</option>
                  <option value={32}>32 لقطة (دقيق للفيديو الطويل)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  ملاحظة للذكاء (اختياري)
                </label>
                <input
                  type="text"
                  value={videoNotes}
                  onChange={(e) => setVideoNotes(e.target.value)}
                  placeholder="مثال: الكود مكتوب على ورقة بيضاء"
                  className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!videoFile || extractingVideo || analyzingVideo}
                onClick={handleExtractAndAnalyzeVideo}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl"
              >
                <Sparkles className="w-4 h-4" />
                {extractingVideo && extractProgress
                  ? `جاري استخراج اللقطات (${extractProgress.done}/${extractProgress.total})...`
                  : analyzingVideo
                    ? 'جاري قراءة أكواد الفيديو بالذكاء...'
                    : 'استخراج الصور وتحليل الأكواد بالذكاء'}
              </button>
              {videoPreviewUrl && (
                <button
                  type="button"
                  onClick={handleCaptureManualFrame}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl"
                >
                  <Plus className="w-3.5 h-3.5" />
                  التقاط اللقطة الحالية
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            {videoPreviewUrl ? (
              <video
                ref={videoPlayerRef}
                src={videoPreviewUrl}
                controls
                className="w-full max-h-72 rounded-xl bg-black border border-stone-200 dark:border-slate-800"
              />
            ) : (
              <div className="h-56 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-900 flex items-center justify-center text-xs text-slate-400">
                سيظهر الفيديو هنا لمعاينته أو التقاط لقطات دقيقة يدوياً
              </div>
            )}
          </div>
        </div>

        {/* Extracted Video Frames Gallery */}
        {videoFrames.length > 0 && (
          <div className="pt-4 border-t border-stone-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowOnlyCodedFrames(true)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                    showOnlyCodedFrames
                      ? 'bg-teal-700 text-white'
                      : 'bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  اللقطات المكتوب عليها كود ({codedFrames.length})
                </button>
                <button
                  type="button"
                  onClick={() => setShowOnlyCodedFrames(false)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                    !showOnlyCodedFrames
                      ? 'bg-teal-700 text-white'
                      : 'bg-stone-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  كل لقطات الفيديو ({videoFrames.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={analyzingVideo}
                  onClick={() => analyzeVideoFrameList(videoFrames)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg"
                >
                  <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                  إعادة تحليل كل اللقطات
                </button>
                <button
                  type="button"
                  disabled={publishing || videoFrames.filter((f) => f.selected && !f.published).length === 0}
                  onClick={handlePublishSelectedFrames}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                >
                  <Store className="w-3.5 h-3.5" />
                  نشر المحدد للمتجر ({videoFrames.filter((f) => f.selected && !f.published).length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleVideoFrames.map((frame) => (
                <div
                  key={frame.id}
                  className={`border rounded-xl p-3 space-y-2.5 bg-stone-50 dark:bg-slate-900 ${
                    frame.hasProductCode
                      ? 'border-teal-500/60 dark:border-teal-600/60'
                      : 'border-stone-200 dark:border-slate-800'
                  }`}
                >
                  <div className="relative">
                    <img
                      src={frame.dataUrl}
                      alt={frame.productName}
                      className="w-full h-40 object-cover rounded-lg bg-black"
                    />
                    <span className="absolute top-2 right-2 px-2 py-0.5 text-[11px] font-mono bg-slate-950/80 text-white rounded">
                      {frame.timestampLabel}
                    </span>
                    <label className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 bg-white/95 dark:bg-slate-900/95 rounded text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={frame.selected}
                        onChange={(e) =>
                          setVideoFrames((prev) =>
                            prev.map((x) =>
                              x.id === frame.id ? { ...x, selected: e.target.checked } : x,
                            ),
                          )
                        }
                      />
                      تحديد
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">كود المنتج</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={frame.codesText}
                        onChange={(e) =>
                          setVideoFrames((prev) =>
                            prev.map((x) =>
                              x.id === frame.id
                                ? {
                                    ...x,
                                    codesText: e.target.value,
                                    hasProductCode: e.target.value.trim().length > 0,
                                  }
                                : x,
                            ),
                          )
                        }
                        placeholder="مثال: 104"
                        className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">
                        السعر ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={frame.price}
                        onChange={(e) =>
                          setVideoFrames((prev) =>
                            prev.map((x) =>
                              x.id === frame.id ? { ...x, price: Number(e.target.value) || 0 } : x,
                            ),
                          )
                        }
                        className="w-full px-2 py-1 text-xs tabular-nums bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    value={frame.productName}
                    onChange={(e) =>
                      setVideoFrames((prev) =>
                        prev.map((x) =>
                          x.id === frame.id ? { ...x, productName: e.target.value } : x,
                        ),
                      )
                    }
                    className="w-full px-2 py-1 text-xs font-semibold bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                  />

                  {frame.codeLocation && (
                    <div className="text-[11px] text-slate-500 truncate">{frame.codeLocation}</div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={frame.published || publishing}
                      onClick={() => handlePublishSingleFrame(frame)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 text-[11px] font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                    >
                      {frame.published ? <Check className="w-3 h-3" /> : <Store className="w-3 h-3" />}
                      {frame.published ? 'تم النشر' : 'نشر للمتجر'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadDataUrl(
                          frame.dataUrl,
                          `video-code-${splitCodesText(frame.codesText)[0] || frame.timestampLabel}.jpg`,
                        )
                      }
                      title="تنزيل اللقطة"
                      className="p-1.5 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoFrames((prev) => prev.filter((x) => x.id !== frame.id))}
                      title="حذف اللقطة"
                      className="p-1.5 text-slate-400 hover:text-rose-600 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Multiple Images Upload with Numbers/Codes */}
      <section className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-bold">
              2. رفع صور متعددة بها أرقام/أكواد ومطابقتها مع الفيديو أو نشرها للمتجر
            </h2>
          </div>
          {uploadedPhotos.length > 0 && (
            <span className="text-xs px-2.5 py-1 bg-stone-100 dark:bg-slate-800 rounded-lg tabular-nums">
              الصور المرفوعة: {uploadedPhotos.length}
            </span>
          )}
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (e.dataTransfer.files?.length) {
              handleMultiPhotosSelected(e.dataTransfer.files);
            }
          }}
          onClick={() => multiPhotoInputRef.current?.click()}
          className="p-5 border-2 border-dashed border-stone-300 dark:border-slate-700 hover:border-teal-600 rounded-xl bg-stone-50 dark:bg-slate-900 text-center cursor-pointer space-y-2 transition-colors"
        >
          <Upload className="w-7 h-7 text-teal-700 dark:text-teal-400 mx-auto" />
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            {loadingPhotos
              ? 'جاري ضغط وتجهيز الصور...'
              : 'اضغط لاختيار عدة صور معاً أو اسحبها هنا (يدعم تحديد 2 إلى 50 صورة دفعة واحدة)'}
          </div>
          <p className="text-[11px] text-slate-500">
            يتم ضغط الصور تلقائياً لسرعة الرفع، ثم يقرأ الذكاء رقم/كود كل صورة ويطابقها مع لقطات الفيديو
          </p>
        </div>
        <input
          ref={multiPhotoInputRef}
          type="file"
          multiple
          accept="image/*"
          onChange={(e) => {
            if (e.target.files?.length) handleMultiPhotosSelected(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />

        {uploadedPhotos.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={photoNotes}
                onChange={(e) => setPhotoNotes(e.target.value)}
                placeholder="ملاحظة عن أرقام الصور (مثال: الرقم مكتوب أعلى الصورة أو على التيكت)..."
                className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
              />
              <button
                type="button"
                disabled={analyzingPhotos}
                onClick={handleExtractPhotoCodes}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:opacity-90 disabled:opacity-50 rounded-xl"
              >
                <Search className="w-3.5 h-3.5" />
                {analyzingPhotos ? 'جاري قراءة أكواد الصور...' : 'قراءة أكواد الصور بالذكاء'}
              </button>
              <button
                type="button"
                disabled={matchingBusy || videoFrames.length === 0}
                onClick={handleMatchImagesWithVideo}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl"
              >
                <Link2 className="w-3.5 h-3.5" />
                {matchingBusy ? 'جاري المطابقة مع الفيديو...' : 'استخراج المطابق مع الفيديو'}
              </button>
              <button
                type="button"
                disabled={publishing || uploadedPhotos.every((p) => p.published)}
                onClick={handlePublishAllUploadedPhotos}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:border-teal-600 border border-stone-200 dark:border-slate-700 rounded-xl"
              >
                <Store className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                رفع كل الصور للمتجر
              </button>
              <button
                type="button"
                onClick={() => {
                  setUploadedPhotos([]);
                  setMatches([]);
                  setMatchSummary(null);
                }}
                className="px-3 py-2 text-xs text-rose-600 hover:underline"
              >
                مسح الصور
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {uploadedPhotos.map((p) => (
                <div
                  key={p.id}
                  className="p-2.5 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-2"
                >
                  <img
                    src={p.dataUrl}
                    alt={p.fileName}
                    className="w-full h-28 object-cover rounded-lg bg-white dark:bg-slate-950"
                  />
                  <div className="text-[10px] text-slate-500 truncate">{p.fileName}</div>
                  <input
                    type="text"
                    dir="ltr"
                    value={p.codesText}
                    onChange={(e) =>
                      setUploadedPhotos((prev) =>
                        prev.map((x) => (x.id === p.id ? { ...x, codesText: e.target.value } : x)),
                      )
                    }
                    placeholder="كود/رقم الصورة"
                    className="w-full px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                  />
                  <input
                    type="text"
                    value={p.productName}
                    onChange={(e) =>
                      setUploadedPhotos((prev) =>
                        prev.map((x) =>
                          x.id === p.id ? { ...x, productName: e.target.value } : x,
                        ),
                      )
                    }
                    className="w-full px-2 py-1 text-[11px] bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded"
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      {/* Step 3: AI Match Results */}
      {(matches.length > 0 || matchSummary) && (
        <section className="bg-white dark:bg-[#161B22] border border-teal-500/40 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-teal-700 dark:text-teal-400" />
              <h2 className="text-base font-bold">
                3. نتائج المطابقة بين لقطات الفيديو والصور المرفوعة ({matches.length})
              </h2>
            </div>
            {matches.some((m) => !m.published) && (
              <button
                type="button"
                disabled={publishing}
                onClick={handlePublishAllMatches}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl"
              >
                <Store className="w-4 h-4" />
                اعتماد ونشر كل المطابقات للمتجر ({matches.filter((m) => !m.published).length})
              </button>
            )}
          </div>

          {matchSummary && (
            <p className="text-xs text-slate-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-900 p-3.5 rounded-xl border border-stone-200 dark:border-slate-800 leading-relaxed">
              {matchSummary}
            </p>
          )}

          {matches.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-stone-300 dark:border-slate-700 rounded-xl">
              لم يتم العثور على تطابق مؤكد بين الأكواد في الفيديو والصور الحالية. تأكد من تشغيل "استخراج الصور وتحليل الأكواد" للفيديو و"قراءة أكواد الصور" أو تعديل الأكواد يدوياً.
            </div>
          ) : (
            <div className="space-y-4">
              {matches.map((m) => {
                const vf = videoFrames.find((f) => f.id === m.videoFrameId);
                const img = uploadedPhotos.find((p) => p.id === m.imageId);
                return (
                  <div
                    key={m.id}
                    className="p-4 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
                  >
                    <div className="lg:col-span-5 grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500">
                          لقطة الفيديو ({vf?.timestampLabel || '—'})
                        </div>
                        {vf?.dataUrl && (
                          <img
                            src={vf.dataUrl}
                            alt="لقطة الفيديو"
                            className="w-full h-32 object-cover rounded-lg border border-stone-200 dark:border-slate-700"
                          />
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 truncate">
                          الصورة المطابقة ({img?.fileName || '—'})
                        </div>
                        {img?.dataUrl && (
                          <img
                            src={img.dataUrl}
                            alt="الصورة المطابقة"
                            className="w-full h-32 object-cover rounded-lg border border-teal-500/60"
                          />
                        )}
                      </div>
                    </div>

                    <div className="lg:col-span-7 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-2.5 py-0.5 font-mono font-bold bg-teal-700 text-white rounded">
                          كود: {m.matchedCode || '—'}
                        </span>
                        <span className="px-2 py-0.5 bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded text-[11px]">
                          {m.matchType === 'code_and_visual'
                            ? 'تطابق كود + شكل'
                            : m.matchType === 'code_exact'
                              ? 'تطابق كود'
                              : 'تشابه بصري'}
                        </span>
                        <span className="text-[11px] text-slate-500">{m.reason}</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={m.name}
                          onChange={(e) =>
                            setMatches((prev) =>
                              prev.map((x) => (x.id === m.id ? { ...x, name: e.target.value } : x)),
                            )
                          }
                          placeholder="اسم المنتج"
                          className="sm:col-span-2 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                        />
                        <input
                          type="number"
                          min="0"
                          value={m.price}
                          onChange={(e) =>
                            setMatches((prev) =>
                              prev.map((x) =>
                                x.id === m.id ? { ...x, price: Number(e.target.value) || 0 } : x,
                              ),
                            )
                          }
                          placeholder={`السعر (${currency})`}
                          className="px-2.5 py-1.5 text-xs tabular-nums bg-white dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={m.useUploadedPhoto}
                            onChange={(e) =>
                              setMatches((prev) =>
                                prev.map((x) =>
                                  x.id === m.id ? { ...x, useUploadedPhoto: e.target.checked } : x,
                                ),
                              )
                            }
                          />
                          اعتماد الصورة المرفوعة عالية الدقة كصورة للمنتج (بدلاً من لقطة الفيديو)
                        </label>

                        <button
                          type="button"
                          disabled={m.published || publishing}
                          onClick={() => handlePublishMatchPair(m)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                        >
                          {m.published ? <Check className="w-3.5 h-3.5" /> : <Store className="w-3.5 h-3.5" />}
                          {m.published ? 'تم النشر في المتجر' : 'نشر المنتج للمتجر'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(unmatchedImageIds.length > 0 || unmatchedVideoFrameIds.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
              {unmatchedImageIds.length > 0 && (
                <div className="p-3 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-1">
                  <div className="font-semibold text-slate-700 dark:text-slate-200">
                    صور لم تطابق الفيديو ({unmatchedImageIds.length})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {unmatchedImageIds
                      .map((id) => uploadedPhotos.find((p) => p.id === id)?.fileName || id)
                      .join(' · ')}
                  </div>
                </div>
              )}
              {unmatchedVideoFrameIds.length > 0 && (
                <div className="p-3 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl space-y-1">
                  <div className="font-semibold text-slate-700 dark:text-slate-200">
                    أكواد من الفيديو لم تُرفع صورها بعد ({unmatchedVideoFrameIds.length})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {unmatchedVideoFrameIds
                      .map((id) => {
                        const vf = videoFrames.find((f) => f.id === id);
                        return vf ? `${vf.codesText || vf.timestampLabel}` : id;
                      })
                      .join(' · ')}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
