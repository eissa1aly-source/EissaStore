export interface VideoCodeFrameInput {
  id: string;
  index: number;
  timestampSec: number;
  timestampLabel: string;
  base64: string;
  mimeType?: string;
}

export interface AnalyzedVideoFrameResult {
  frameId: string;
  index: number;
  timestampLabel: string;
  hasProductCode: boolean;
  codes: string[];
  productName: string;
  category: string;
  detectedPrice: number;
  description: string;
  codeLocation: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface ImageCodeInput {
  id: string;
  fileName: string;
  base64: string;
  mimeType?: string;
}

export interface AnalyzedImageCodeResult {
  imageId: string;
  fileName: string;
  codes: string[];
  productName: string;
  category: string;
  detectedPrice: number;
  visualSignature: string;
  description: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface VideoMatchCandidate {
  id: string;
  timestampLabel: string;
  codes: string[];
  productName: string;
  category?: string;
  detectedPrice?: number;
  description?: string;
}

export interface ImageMatchCandidate {
  id: string;
  fileName: string;
  codes: string[];
  productName: string;
  category?: string;
  detectedPrice?: number;
  visualSignature?: string;
  description?: string;
}

export interface VideoImageMatchItem {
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
}

export function stripDataUrlPrefix(b64: string): string {
  const idx = b64.indexOf(',');
  return b64.startsWith('data:') && idx !== -1 ? b64.slice(idx + 1).trim() : b64.trim();
}

export function normalizeProductCode(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^(sku|code|no|num|id|كود|رقم|#)[:\s\-_]*/i, '')
    .replace(/[\s\-_./#]+/g, '')
    .toUpperCase();
  if (/^\d+$/.test(cleaned)) {
    return cleaned.replace(/^0+(?=\d)/, '');
  }
  return cleaned;
}

export function extractDigitsFromFilename(fileName: string): string[] {
  const stem = fileName.replace(/\.[^.]+$/, '');
  const matches = stem.match(/[A-Za-z]*\d+[A-Za-z0-9]*/g) || [];
  return Array.from(new Set(matches.map((m) => m.trim()).filter((m) => m.length >= 2)));
}

export function buildVideoCodesPrompt(
  frames: VideoCodeFrameInput[],
  userNotes = '',
  currency = 'EGP',
): string {
  const frameIndexList = frames
    .map((f) => `- frameId="${f.id}" | index=${f.index} | time="${f.timestampLabel}"`)
    .join('\n');

  return `أنت خبير تحليل فيديو المنتجات واستخراج الأكواد التجارية (OCR + Product Vision).
تم إرسال ${frames.length} لقطات مستخرجة من فيديو متجر بترتيب زمني:
${frameIndexList}

${userNotes ? `ملاحظات التاجر: ${userNotes}\n` : ''}العملة الافتراضية للمتجر: ${currency}.

المطلوب بدقة لكل لقطة:
1. افحص اللقطة جيداً بحثاً عن أي كود منتج، رقم موديل، SKU، رقم تسلسلي، أو رقم مكتوب بخط اليد أو مطبوع على ملصق أو كرت أو شاشة داخل الفيديو.
2. لا تخترع أي كود غير ظاهر فعلياً في اللقطة. إذا لم يوجد كود مكتوب اجعل hasProductCode=false و codes=[].
3. إذا ظهر كود واحد أو أكثر، ضع hasProductCode=true وضع الأكواد في مصفوفة codes كما هي مكتوبة بوضوح (مثل "104" أو "A-25" أو "SKU-90").
4. حدد اسم المنتج بالعربية، والتصنيف العربي المناسب، والسعر إذا كان ظاهراً (وإلا 0)، ووصفاً مختصراً للمنتج، ومكان كتابة الكود (codeLocation).

أعد JSON فقط مطابقاً للمخطط يحتوي على مصفوفة results لكل اللقطات المرسلة بنفس قيم frameId و index و timestampLabel.`;
}

export function buildImageCodesPrompt(
  images: ImageCodeInput[],
  userNotes = '',
  currency = 'EGP',
): string {
  const list = images
    .map((img) => `- imageId="${img.id}" | fileName="${img.fileName}"`)
    .join('\n');

  return `أنت خبير قراءة أكواد المنتجات والأرقام المكتوبة على الصور المتعددة.
تم رفع ${images.length} صورة تحتوي على منتجات و/أو أرقام أو أكواد مكتوبة عليها:
${list}

${userNotes ? `ملاحظات التاجر: ${userNotes}\n` : ''}العملة الافتراضية: ${currency}.

المطلوب بدقة لكل صورة:
1. اقرأ أي رقم أو كود منتج مكتوب أو مطبوع على الصورة أو على الملصق/الكرت المرفق بالمنتج (أو رقم واضح في اسم الملف إذا كان يطابق ترقيم الصور).
2. ضع جميع الأكواد/الأرقام الواضحة في مصفوفة codes (بدون اختراع أكواد غير موجودة).
3. اكتب اسم المنتج بالعربية (productName)، والتصنيف (category)، والسعر الرقمي إذا كان مكتوباً (وإلا 0)، وبصمة بصرية مختصرة (visualSignature: اللون، الشكل، الخامة، النوع) للمساعدة في مطابقة الصورة مع لقطات الفيديو، ووصفاً تسويقياً موجزاً (description).

أعد JSON فقط مطابقاً للمخطط يحتوي على مصفوفة results بنفس imageId و fileName.`;
}

export function buildCodePreMatches(
  videoFrames: VideoMatchCandidate[],
  uploadedImages: ImageMatchCandidate[],
): Array<{
  videoFrameId: string;
  imageId: string;
  matchedCode: string;
}> {
  const preMatches: Array<{ videoFrameId: string; imageId: string; matchedCode: string }> = [];
  const usedPairs = new Set<string>();

  for (const img of uploadedImages) {
    const imgCodes = [
      ...(img.codes || []),
      ...extractDigitsFromFilename(img.fileName || ''),
    ]
      .map((c) => ({ raw: c, norm: normalizeProductCode(c) }))
      .filter((x) => x.norm.length >= 1);

    for (const vf of videoFrames) {
      const vfCodes = (vf.codes || [])
        .map((c) => ({ raw: c, norm: normalizeProductCode(c) }))
        .filter((x) => x.norm.length >= 1);

      const hit = imgCodes.find((ic) => vfCodes.some((vc) => vc.norm === ic.norm));
      if (hit) {
        const pairKey = `${vf.id}::${img.id}`;
        if (!usedPairs.has(pairKey)) {
          usedPairs.add(pairKey);
          preMatches.push({
            videoFrameId: vf.id,
            imageId: img.id,
            matchedCode: hit.raw,
          });
        }
      }
    }
  }
  return preMatches;
}

export function buildMatchPrompt(
  videoFrames: VideoMatchCandidate[],
  uploadedImages: ImageMatchCandidate[],
  preMatches: Array<{ videoFrameId: string; imageId: string; matchedCode: string }>,
  userNotes = '',
): string {
  const vfSummary = videoFrames
    .map(
      (v) =>
        `videoFrameId="${v.id}" | التوقيت: ${v.timestampLabel} | الأكواد: [${(v.codes || []).join(', ')}] | المنتج: ${v.productName} | السعر: ${v.detectedPrice || 0} | الوصف: ${v.description || ''}`,
    )
    .join('\n');

  const imgSummary = uploadedImages
    .map(
      (i) =>
        `imageId="${i.id}" | الملف: ${i.fileName} | الأكواد: [${(i.codes || []).join(', ')}] | المنتج: ${i.productName} | الشكل: ${i.visualSignature || ''} | السعر: ${i.detectedPrice || 0} | الوصف: ${i.description || ''}`,
    )
    .join('\n');

  const preHitSummary =
    preMatches.length > 0
      ? preMatches
          .map((p) => `videoFrameId=${p.videoFrameId} <-> imageId=${p.imageId} (كود: ${p.matchedCode})`)
          .join('\n')
      : 'لا توجد تطابقات نصية أولية بعد.';

  return `أنت خبير مطابقة منتجات المتاجر بين لقطات الفيديو والصور المرفوعة بالأكواد والأرقام.
${userNotes ? `ملاحظات التاجر: ${userNotes}\n` : ''}
لقطات الفيديو المستخرجة (${videoFrames.length}):
${vfSummary}

الصور المتعددة المرفوعة (${uploadedImages.length}):
${imgSummary}

ترشيحات التطابق الأولي بالأكواد:
${preHitSummary}

قواعد المطابقة:
1. اربط كل صورة مرفوعة باللقطة المطابقة لها في الفيديو بناءً على تطابق كود/رقم المنتج أولاً (بما في ذلك تجاهل الأصفار البادئة مثل 045 و 45 أو الشرطات A-12 و A12)، وبناءً على تطابق شكل المنتج عند تشابه الأكواد.
2. لا تخترع تطابقاً إذا كانت الأكواد متعارضة بوضوح أو المنتجان مختلفين تماماً.
3. أعد قائمة matches مع matchedCode و matchType ("code_and_visual" | "code_exact" | "visual_similarity") و confidence ("high" | "medium" | "low") و reason بالعربية، بالإضافة إلى بيانات المنتج الجاهزة للنشر (suggestedName, suggestedCategory, suggestedPrice, suggestedDescription).
4. أعد أيضاً unmatchedImageIds للصور التي لم تطابق أياً من لقطات الفيديو، وunmatchedVideoFrameIds للقطات الفيديو ذات الأكواد التي لم تُرفع لها صورة مطابقة، وsummary بالعربية يوضح النتائج.`;
}
