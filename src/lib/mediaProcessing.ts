export interface ProcessedImagePayload {
  id: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export interface VideoKeyframe {
  id: string;
  index: number;
  timestampSec: number;
  timestampLabel: string;
  dataUrl: string;
  base64: string;
  mimeType: string;
}

export function formatVideoTimestamp(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0');
  const secs = (safe % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

export type ApiClientError = Error & {
  code?: string;
  needKey?: boolean;
  status?: number;
};

export function createApiClientError(
  message: string,
  meta?: { code?: string; needKey?: boolean; status?: number },
): ApiClientError {
  const err = new Error(message) as ApiClientError;
  if (meta?.code) err.code = meta.code;
  if (meta?.needKey) err.needKey = meta.needKey;
  if (typeof meta?.status === 'number') err.status = meta.status;
  return err;
}

export function isAiKeyRequiredClientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as Partial<ApiClientError>;
  if (e.code === 'AI_KEY_REQUIRED' || e.needKey === true) return true;
  const msg = typeof e.message === 'string' ? e.message : '';
  return (
    msg.includes('AI_KEY_REQUIRED') ||
    msg.includes('لا يوجد مفتاح') ||
    msg.includes('مفتاح ذكاء') ||
    msg.includes('أضف مفتاح') ||
    msg.includes('لم تستجب') ||
    msg.includes('غير مضبوط')
  );
}

export async function safeParseJsonResponse<T = Record<string, unknown>>(
  res: Response,
  fallbackError: string,
): Promise<T> {
  const raw = await res.text();
  let parsed: T & { error?: string; code?: string; needKey?: boolean };
  try {
    parsed = (raw ? JSON.parse(raw) : {}) as T & {
      error?: string;
      code?: string;
      needKey?: boolean;
    };
  } catch {
    if (!res.ok) {
      throw createApiClientError(
        res.status === 413
          ? 'حجم الملفات المرسلة كبير جداً. تم تقليصه تلقائياً أو يمكنك تقليل عدد الصور في الدفعة.'
          : `${fallbackError} (HTTP ${res.status})`,
        { status: res.status },
      );
    }
    throw createApiClientError(fallbackError, { status: res.status });
  }
  if (!res.ok) {
    throw createApiClientError(parsed.error || `${fallbackError} (HTTP ${res.status})`, {
      code: parsed.code,
      needKey: parsed.needKey,
      status: res.status,
    });
  }
  return parsed;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('تعذر قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number } = {},
): Promise<ProcessedImagePayload> {
  const maxDimension = options.maxDimension ?? 1280;
  const quality = options.quality ?? 0.86;
  const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`تعذر فتح الصورة: ${file.name}`));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || img.width || 800;
    const naturalH = img.naturalHeight || img.height || 800;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const targetW = Math.max(1, Math.round(naturalW * scale));
    const targetH = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const fallbackDataUrl = await readFileAsDataUrl(file);
      return {
        id,
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        dataUrl: fallbackDataUrl,
        base64: fallbackDataUrl.split(',')[1] || '',
        width: naturalW,
        height: naturalH,
        sizeBytes: file.size,
      };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const mimeType = 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, quality);
    const base64 = dataUrl.split(',')[1] || '';

    return {
      id,
      fileName: file.name,
      mimeType,
      dataUrl,
      base64,
      width: targetW,
      height: targetH,
      sizeBytes: Math.round((base64.length * 3) / 4),
    };
  } catch {
    const fallbackDataUrl = await readFileAsDataUrl(file);
    return {
      id,
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      dataUrl: fallbackDataUrl,
      base64: fallbackDataUrl.split(',')[1] || '',
      width: 0,
      height: 0,
      sizeBytes: file.size,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function extractVideoKeyframes(
  file: File,
  options: {
    maxFrames?: number;
    maxWidth?: number;
    quality?: number;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<{ durationSec: number; frames: VideoKeyframe[] }> {
  const maxFrames = Math.max(4, Math.min(40, options.maxFrames ?? 20));
  const maxWidth = options.maxWidth ?? 960;
  const quality = options.quality ?? 0.84;

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error('انتهت مهلة تحميل الفيديو. تأكد من أن صيغة الفيديو مدعومة بالمتصفح (MP4 / WebM / MOV).')),
        15000,
      );
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('تعذر قراءة ملف الفيديو. جرب صيغة MP4 أو WebM.'));
      };
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const videoW = video.videoWidth || 960;
    const videoH = video.videoHeight || 540;
    const scale = Math.min(1, maxWidth / Math.max(videoW, videoH));
    const canvasW = Math.max(1, Math.round(videoW * scale));
    const canvasH = Math.max(1, Math.round(videoH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر تهيئة أداة استخراج لقطات الفيديو في المتصفح.');
    }

    const total = durationSec < 4 ? Math.min(maxFrames, Math.max(4, Math.ceil(durationSec * 2))) : maxFrames;
    const timestamps: number[] = [];
    const safeEnd = Math.max(0.15, durationSec - 0.12);
    for (let i = 0; i < total; i++) {
      const ratio = total === 1 ? 0 : i / (total - 1);
      timestamps.push(Number((0.08 + ratio * Math.max(0.05, safeEnd - 0.08)).toFixed(2)));
    }

    const frames: VideoKeyframe[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const ts = timestamps[i];
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          video.removeEventListener('seeked', onSeeked);
          window.clearTimeout(timeoutId);
          resolve();
        };
        const onSeeked = () => finish();
        const timeoutId = window.setTimeout(finish, 3500);
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = ts;
        } catch {
          finish();
        }
      });

      ctx.drawImage(video, 0, 0, canvasW, canvasH);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      const base64 = dataUrl.split(',')[1] || '';
      frames.push({
        id: `vf_${i}_${Math.round(ts * 100)}`,
        index: i,
        timestampSec: ts,
        timestampLabel: formatVideoTimestamp(ts),
        dataUrl,
        base64,
        mimeType: 'image/jpeg',
      });
      options.onProgress?.(i + 1, timestamps.length);
    }

    return { durationSec, frames };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureCurrentVideoFrame(
  videoEl: HTMLVideoElement,
  index = 0,
  maxWidth = 1080,
): VideoKeyframe | null {
  if (!videoEl.videoWidth || !videoEl.videoHeight) return null;
  const scale = Math.min(1, maxWidth / Math.max(videoEl.videoWidth, videoEl.videoHeight));
  const w = Math.max(1, Math.round(videoEl.videoWidth * scale));
  const h = Math.max(1, Math.round(videoEl.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(videoEl, 0, 0, w, h);
  const ts = videoEl.currentTime || 0;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  return {
    id: `vf_manual_${Date.now()}_${index}`,
    index,
    timestampSec: ts,
    timestampLabel: formatVideoTimestamp(ts),
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
  };
}
