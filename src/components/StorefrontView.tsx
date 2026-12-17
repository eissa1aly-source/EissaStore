import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingBag,
  Search,
  Camera,
  Plus,
  X,
  Check,
  MessageCircle,
  Share2,
  Package,
  Trash2,
  Edit3,
  AlertCircle,
  Video,
  Copy,
  ExternalLink,
} from 'lucide-react';
import {
  type ProductItem,
  type StoreProfileItem,
  type StoreOrderItem,
  type SocialChannel,
  generateSafeId,
} from '../lib/firebase';
import {
  compressImageFile,
  isAiKeyRequiredClientError,
  safeParseJsonResponse,
  type ProcessedImagePayload,
} from '../lib/mediaProcessing';
import { QuickAiKeyPromptCard } from './QuickAiKeyPromptCard';

export interface CartEntry {
  product: ProductItem;
  quantity: number;
}

interface StorefrontViewProps {
  isAdmin: boolean;
  adminToken?: string | null;
  storeProfile: StoreProfileItem;
  products: ProductItem[];
  cart: CartEntry[];
  onAddToCart: (product: ProductItem, qty?: number) => void;
  onUpdateCartQty: (productId: string, qty: number) => void;
  onClearCart: () => void;
  onSaveProduct: (
    draft: Omit<ProductItem, 'createdAtMs' | 'updatedAtMs'>,
    isNew: boolean,
  ) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onPlaceOrder: (order: Omit<StoreOrderItem, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onOpenAssistant: () => void;
  onOpenMediaMatcher?: () => void;
  onVaultChanged?: () => void | Promise<void>;
  onAdminTokenRefreshed?: (token: string) => void;
  onAdminSessionInvalid?: () => void;
}

const CURRENCY_LABELS: Record<string, string> = {
  EGP: 'ج.م',
  SAR: 'ر.س',
  USD: '$',
};

function formatPrice(price: number, currency: string): string {
  const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(price);
  return `${num} ${CURRENCY_LABELS[currency] || currency}`;
}

export function StorefrontView({
  isAdmin,
  adminToken = null,
  storeProfile,
  products,
  cart,
  onAddToCart,
  onUpdateCartQty,
  onClearCart,
  onSaveProduct,
  onDeleteProduct,
  onPlaceOrder,
  onOpenAssistant,
  onOpenMediaMatcher,
  onVaultChanged,
  onAdminTokenRefreshed,
  onAdminSessionInvalid,
}: StorefrontViewProps) {
  const [selectedCategory, setSelectedCategory] = useState('الكل');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeProduct, setActiveProduct] = useState<ProductItem | null>(null);
  const [detailQty, setDetailQty] = useState(1);

  // Visual Search state
  const [visualSearching, setVisualSearching] = useState(false);
  const [visualResult, setVisualResult] = useState<{
    found: boolean;
    detectedItem: string;
    analysis: string;
    matchedIds: string[];
  } | null>(null);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [visualKeyRequired, setVisualKeyRequired] = useState(false);
  const [lastVisualPayload, setLastVisualPayload] = useState<ProcessedImagePayload | null>(null);
  const visualInputRef = useRef<HTMLInputElement | null>(null);

  // Cart & Checkout Drawer
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutName, setCheckoutName] = useState('');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutAddress, setCheckoutAddress] = useState('');
  const [checkoutChannel, setCheckoutChannel] = useState<SocialChannel>('storefront');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [confirmedOrderId, setConfirmedOrderId] = useState<string | null>(null);

  // Add / Edit Product Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('إلكترونيات');
  const [formPrice, setFormPrice] = useState('');
  const [formStock, setFormStock] = useState('10');
  const [formSku, setFormSku] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formImageDataUrl, setFormImageDataUrl] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  // Store & Product Sharing Modal State
  const [shareTarget, setShareTarget] = useState<
    { kind: 'store' } | { kind: 'product'; product: ProductItem } | null
  >(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [nativeShareNote, setNativeShareNote] = useState<string | null>(null);
  const urlProductHandledRef = useRef(false);

  useEffect(() => {
    if (urlProductHandledRef.current || products.length === 0) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const pid = params.get('product');
      if (pid) {
        const match = products.find((p) => p.id === pid);
        if (match) {
          urlProductHandledRef.current = true;
          setDetailQty(1);
          setActiveProduct(match);
        }
      }
    } catch {
      // ignore invalid URL search
    }
  }, [products]);

  const categories = useMemo(() => {
    const set = new Set<string>(['الكل']);
    products.forEach((p) => {
      if (p.category.trim()) set.add(p.category.trim());
    });
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (visualResult !== null) {
        if (!visualResult.found || visualResult.matchedIds.length === 0) return false;
        if (!visualResult.matchedIds.includes(p.id)) return false;
      }
      if (selectedCategory !== 'الكل' && p.category !== selectedCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [products, selectedCategory, searchQuery, visualResult]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  const getProductImageSrc = (p: ProductItem): string => {
    return p.localImageDataUrl || p.staticImageUrl || '';
  };

  const buildWhatsappProductLink = (p: ProductItem): string => {
    const cleanNum = storeProfile.whatsappNumber.replace(/[^\d]/g, '');
    const msg = `مرحباً ${storeProfile.storeName}، أستفسر عن المنتج: ${p.name} (السعر: ${formatPrice(
      p.price,
      p.currency,
    )})`;
    return cleanNum
      ? `https://wa.me/${cleanNum}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const buildFacebookLink = (): string => {
    if (storeProfile.messengerHandle.trim()) {
      const handle = storeProfile.messengerHandle.trim().replace(/^@/, '');
      return `https://m.me/${handle}`;
    }
    if (storeProfile.facebookPageUrl.trim()) {
      return storeProfile.facebookPageUrl.trim();
    }
    return 'https://www.facebook.com';
  };

  const openShareModal = (target: { kind: 'store' } | { kind: 'product'; product: ProductItem }) => {
    setShareCopied(false);
    setNativeShareNote(null);
    setShareTarget(target);
  };

  const getShareInfo = (
    target: { kind: 'store' } | { kind: 'product'; product: ProductItem },
  ) => {
    const baseUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : '';
    if (target.kind === 'store') {
      const url = baseUrl;
      const title = storeProfile.storeName;
      const text = `تصفح منتجات ${storeProfile.storeName} — ${storeProfile.storeTagline}`;
      return { url, title, text };
    }
    const p = target.product;
    const url = baseUrl ? `${baseUrl}?product=${encodeURIComponent(p.id)}` : '';
    const title = `${p.name} | ${storeProfile.storeName}`;
    const text = `${p.name} بسعر ${formatPrice(p.price, p.currency)}${
      p.sku ? ` (كود: ${p.sku})` : ''
    } — متوفر الآن في ${storeProfile.storeName}`;
    return { url, title, text };
  };

  const executeVisualSearch = async (processed: ProcessedImagePayload) => {
    setVisualSearching(true);
    setVisualError(null);
    setVisualKeyRequired(false);
    setLastVisualPayload(processed);
    try {
      const res = await fetch('/api/store/visual-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: processed.base64,
          mimeType: processed.mimeType,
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
      const data = await safeParseJsonResponse<{
        found?: boolean;
        detectedItem?: string;
        analysis?: string;
        matchedIds?: string[];
      }>(res, 'تعذر البحث بالصورة.');

      const matchedIds = Array.isArray(data.matchedIds) ? data.matchedIds : [];
      const found = Boolean(data.found) && matchedIds.length > 0;
      setVisualResult({
        found,
        detectedItem: data.detectedItem || '',
        analysis:
          data.analysis ||
          (found ? 'تم العثور على منتجات مطابقة في المتجر.' : 'هذا المنتج غير موجود في المتجر حالياً.'),
        matchedIds,
      });
      setSelectedCategory('الكل');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل البحث البصري.';
      setVisualError(msg);
      if (isAiKeyRequiredClientError(err)) {
        setVisualKeyRequired(true);
      }
    } finally {
      setVisualSearching(false);
    }
  };

  const handleVisualSearchFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const processed = await compressImageFile(file, { maxDimension: 1280, quality: 0.85 });
      await executeVisualSearch(processed);
    } catch (err) {
      setVisualError(err instanceof Error ? err.message : 'تعذر ضغط الصورة للبحث.');
    }
  };

  const openAddModal = () => {
    if (!isAdmin) return;
    setEditingProduct(null);
    setFormName('');
    setFormCategory('إلكترونيات');
    setFormPrice('');
    setFormStock('10');
    setFormSku(`SKU-${Math.floor(1000 + Math.random() * 9000)}`);
    setFormDesc('');
    setFormImageDataUrl(null);
    setEditorError(null);
    setEditorOpen(true);
  };

  const openEditModal = (p: ProductItem) => {
    if (!isAdmin) return;
    setEditingProduct(p);
    setFormName(p.name);
    setFormCategory(p.category);
    setFormPrice(String(p.price));
    setFormStock(String(p.stock));
    setFormSku(p.sku);
    setFormDesc(p.description);
    setFormImageDataUrl(p.localImageDataUrl || null);
    setEditorError(null);
    setEditorOpen(true);
  };

  const handleEditorImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setEditorError(null);
    try {
      const processed = await compressImageFile(file, { maxDimension: 1280, quality: 0.86 });
      setFormImageDataUrl(processed.dataUrl);
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'تعذر قراءة أو ضغط صورة المنتج.');
    }
  };

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !formName.trim() || savingProduct) return;
    setSavingProduct(true);
    setEditorError(null);
    try {
      const id = editingProduct?.id || generateSafeId('prod');
      await onSaveProduct(
        {
          id,
          ownerId: editingProduct?.ownerId || 'guest',
          name: formName.trim(),
          category: formCategory.trim() || 'عام',
          price: Math.max(0, Number(formPrice) || 0),
          currency: storeProfile.currency,
          stock: Math.max(0, Math.floor(Number(formStock) || 0)),
          sku: formSku.trim(),
          description: formDesc.trim() || formName.trim(),
          hasLocalImage: Boolean(formImageDataUrl),
          staticImageUrl: formImageDataUrl ? '' : editingProduct?.staticImageUrl || '',
          localImageDataUrl: formImageDataUrl,
        },
        !editingProduct,
      );
      setEditorOpen(false);
      setActiveProduct(null);
    } catch (err) {
      setEditorError(err instanceof Error ? err.message : 'تعذر حفظ المنتج في المتجر.');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleQuickAdd = (p: ProductItem, qty = 1) => {
    onAddToCart(p, qty);
    setJustAddedId(p.id);
    window.setTimeout(() => setJustAddedId((prev) => (prev === p.id ? null : prev)), 1200);
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutName.trim() || !checkoutPhone.trim() || !checkoutAddress.trim() || cart.length === 0) {
      return;
    }
    setSubmittingOrder(true);
    try {
      const orderId = generateSafeId('ord');
      const summary = cart
        .map((entry) => `${entry.product.name} × ${entry.quantity}`)
        .join(' | ');
      await onPlaceOrder({
        id: orderId,
        ownerId: 'guest',
        customerName: checkoutName.trim(),
        customerPhone: checkoutPhone.trim(),
        customerAddress: checkoutAddress.trim(),
        channel: checkoutChannel,
        status: 'new',
        totalAmount: cartSubtotal,
        currency: storeProfile.currency,
        itemCount: cartCount,
        itemsSummary: summary,
      });
      setConfirmedOrderId(orderId);
      onClearCart();
      setCheckoutName('');
      setCheckoutPhone('');
      setCheckoutAddress('');
    } finally {
      setSubmittingOrder(false);
    }
  };

  return (
    <div className="bg-[#FAF9F6] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 flex-1">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 space-y-10">
        {/* Storefront Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-5 bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
                متجر ذكي متكامل · واتساب وفيسبوك · بحث بصري
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold leading-tight text-slate-900 dark:text-slate-50">
                {storeProfile.storeName}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                {storeProfile.storeTagline}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <a
                href="#catalog-grid"
                className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap"
              >
                تصفح المنتجات
              </a>
              <button
                type="button"
                onClick={() => visualInputRef.current?.click()}
                disabled={visualSearching}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 bg-[#F3F1EC] dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
              >
                <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                {visualSearching ? 'جاري البحث بالصورة...' : 'ابحث بصورة داخل المتجر'}
              </button>
              <button
                type="button"
                onClick={() => openShareModal({ kind: 'store' })}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
              >
                <Share2 className="w-4 h-4" />
                مشاركة المتجر
              </button>
              <button
                type="button"
                onClick={onOpenAssistant}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-teal-800 dark:text-teal-200 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
              >
                {isAdmin ? 'رفع ملفات للمساعد الذكي' : 'اسأل مساعد التسوق (صوت / ملف / صورة)'}
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-2xl overflow-hidden border border-stone-200 dark:border-slate-800 bg-[#F3F1EC] dark:bg-slate-900 min-h-[280px]">
            <img
              src="/src/assets/images/store_hero_showcase_1797042310645.jpg"
              alt={storeProfile.storeName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </section>

        {/* Hidden input for direct Visual Search */}
        <input
          ref={visualInputRef}
          type="file"
          accept="image/*"
          onChange={handleVisualSearchFile}
          className="hidden"
        />

        {/* Storefront Toolbar: Categories, Search, Visual Search, Add Product & Bag */}
        <section id="catalog-grid" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-stone-200 dark:border-slate-800">
            <div className="flex items-center gap-1 p-1 bg-stone-200/70 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategory === cat
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 flex-1 justify-end">
              <div className="relative min-w-[210px] flex-1 sm:flex-initial">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ابحث بالاسم أو التصنيف..."
                  className="w-full pr-9 pl-3 py-2 text-xs sm:text-sm bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </div>

              <button
                type="button"
                onClick={() => visualInputRef.current?.click()}
                disabled={visualSearching}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
              >
                <Camera className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                بحث بصورة
              </button>

              <button
                type="button"
                onClick={onOpenAssistant}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
              >
                المساعد الذكي
              </button>

              <button
                type="button"
                onClick={() => openShareModal({ kind: 'store' })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
              >
                <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                مشاركة
              </button>

              {isAdmin && (
                <>
                  {onOpenMediaMatcher && (
                    <button
                      type="button"
                      onClick={onOpenMediaMatcher}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <Video className="w-4 h-4" />
                      رفع صور/فيديو للمتجر
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openAddModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 hover:border-teal-600 rounded-xl transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    منتج جديد
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  setConfirmedOrderId(null);
                  setCartOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors whitespace-nowrap tabular-nums"
              >
                <ShoppingBag className="w-4 h-4" />
                السلة ({cartCount})
              </button>
            </div>
          </div>

          {/* Visual Search Result Banner */}
          {visualKeyRequired && (
            <QuickAiKeyPromptCard
              isAdmin={isAdmin}
              adminToken={adminToken}
              errorText={visualError}
              onDismiss={() => {
                setVisualKeyRequired(false);
                setVisualError(null);
              }}
              onVaultChanged={onVaultChanged}
              onAdminTokenRefreshed={onAdminTokenRefreshed}
              onAdminSessionInvalid={onAdminSessionInvalid}
              onKeyReady={async () => {
                setVisualKeyRequired(false);
                setVisualError(null);
                if (lastVisualPayload) {
                  await executeVisualSearch(lastVisualPayload);
                }
              }}
            />
          )}

          {visualError && !visualKeyRequired && (
            <div className="p-4 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center justify-between gap-3 text-xs text-rose-800 dark:text-rose-200">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{visualError}</span>
              </div>
              <button type="button" onClick={() => setVisualError(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {visualResult && (
            <div
              className={`p-4 bg-white dark:bg-[#161B22] border rounded-xl flex flex-wrap items-center justify-between gap-4 ${
                visualResult.found
                  ? 'border-teal-600/40'
                  : 'border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20'
              }`}
            >
              <div className="space-y-1">
                <div
                  className={`text-xs font-semibold ${
                    visualResult.found
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {visualResult.found
                    ? `نتيجة البحث البصري: ${visualResult.detectedItem}`
                    : `المنتج غير موجود في المتجر${
                        visualResult.detectedItem ? ` (${visualResult.detectedItem})` : ''
                      }`}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300">{visualResult.analysis}</p>
              </div>
              <button
                type="button"
                onClick={() => setVisualResult(null)}
                className="px-3 py-1.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
              >
                عرض جميع المنتجات
              </button>
            </div>
          )}

          {/* Product Grid */}
          {filteredProducts.length === 0 ? (
            <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <Package className="w-8 h-8 text-slate-400 mx-auto" />
              {visualResult && !visualResult.found ? (
                <>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    هذا المنتج غير موجود في المتجر حالياً
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {visualResult.detectedItem
                      ? `الصورة المرفوعة (${visualResult.detectedItem}) لا تطابق أي منتج متوفر حالياً في المتجر.`
                      : 'لم نجد منتجاً مشابهاً لهذه الصورة في المتجر.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setVisualResult(null)}
                    className="inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                  >
                    العودة لجميع المنتجات
                  </button>
                </>
              ) : (
                <>
                  <h2 className="text-base font-bold">لا توجد منتجات مطابقة للبحث</h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {isAdmin
                      ? 'يمكنك مسح فلاتر البحث أو إضافة منتج جديد يدوياً أو عبر رفع صورة/ملف للمساعد الذكي.'
                      : 'يمكنك مسح فلاتر البحث أو تجربة البحث بصورة لمنتج آخر.'}
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredProducts.map((product) => {
                const imgSrc = getProductImageSrc(product);
                return (
                  <article
                    key={product.id}
                    className="group bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDetailQty(1);
                        setActiveProduct(product);
                      }}
                      className="aspect-[4/3] bg-[#F3F1EC] dark:bg-slate-950 overflow-hidden w-full text-right"
                    >
                      {imgSrc ? (
                        <img
                          src={imgSrc}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-6 text-slate-400 gap-2">
                          <Package className="w-8 h-8" />
                          <span className="text-xs">{product.category}</span>
                        </div>
                      )}
                    </button>

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>{product.category}</span>
                          <span>
                            {product.stock > 0
                              ? isAdmin
                                ? `متوفر (${product.stock})`
                                : 'الكمية محدودة'
                              : 'نفد المخزون'}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                          {product.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {product.description}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-stone-100 dark:border-slate-800 flex items-center justify-between gap-3">
                        <span className="text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                          {formatPrice(product.price, product.currency)}
                        </span>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openShareModal({ kind: 'product', product })}
                            className="p-2 text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 bg-stone-100 dark:bg-slate-800 rounded-lg transition-colors"
                            title="مشاركة المنتج"
                            aria-label="مشاركة المنتج"
                          >
                            <Share2 className="w-4 h-4" />
                          </button>
                          <a
                            href={buildWhatsappProductLink(product)}
                            target="_blank"
                            rel="noreferrer"
                            className="p-2 text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-400 bg-stone-100 dark:bg-slate-800 rounded-lg transition-colors"
                            title="استفسار واتساب"
                            aria-label="استفسار واتساب"
                          >
                            <MessageCircle className="w-4 h-4" />
                          </a>
                          <button
                            type="button"
                            disabled={product.stock === 0}
                            onClick={() => handleQuickAdd(product, 1)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                          >
                            {justAddedId === product.id ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                أضيف
                              </>
                            ) : (
                              'أضف للسلة'
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Product Detail Modal */}
      {activeProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full overflow-hidden grid grid-cols-1 md:grid-cols-2">
            <div className="bg-[#F3F1EC] dark:bg-slate-950 aspect-[4/3] md:aspect-auto flex items-center justify-center">
              {getProductImageSrc(activeProduct) ? (
                <img
                  src={getProductImageSrc(activeProduct)}
                  alt={activeProduct.name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package className="w-12 h-12 text-slate-400" />
              )}
            </div>

            <div className="p-6 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {activeProduct.category}
                    {activeProduct.sku ? ` · ${activeProduct.sku}` : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveProduct(null)}
                    className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    aria-label="إغلاق"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">
                  {activeProduct.name}
                </h2>
                <div className="text-2xl font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                  {formatPrice(activeProduct.price, activeProduct.currency)}
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeProduct.description}
                </p>
                <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {activeProduct.stock > 0
                    ? isAdmin
                      ? `المخزون المتاح: ${activeProduct.stock} قطعة`
                      : 'الحالة: متوفر (الكمية محدودة)'
                    : 'الحالة: نفد المخزون حالياً'}
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-stone-100 dark:border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="flex items-center border border-stone-200 dark:border-slate-700 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                      className="px-3 py-2 text-sm hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      -
                    </button>
                    <span className="px-3 text-sm font-medium tabular-nums">{detailQty}</span>
                    <button
                      type="button"
                      onClick={() => setDetailQty((q) => Math.min(Math.max(1, activeProduct.stock), q + 1))}
                      className="px-3 py-2 text-sm hover:bg-stone-100 dark:hover:bg-slate-800"
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={activeProduct.stock === 0}
                    onClick={() => {
                      handleQuickAdd(activeProduct, detailQty);
                      setActiveProduct(null);
                      setCartOpen(true);
                    }}
                    className="flex-1 py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-xl transition-colors"
                  >
                    إضافة للسلة
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <a
                    href={buildWhatsappProductLink(activeProduct)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                    واتساب
                  </a>
                  <a
                    href={buildFacebookLink()}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-medium bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                    فيسبوك
                  </a>
                  <button
                    type="button"
                    onClick={() => openShareModal({ kind: 'product', product: activeProduct })}
                    className="inline-flex items-center justify-center gap-1.5 py-2 px-2.5 text-xs font-medium bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 hover:border-teal-600 rounded-lg transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    مشاركة
                  </button>
                </div>

                {isAdmin && (
                  <div className="flex items-center justify-between pt-2 text-xs">
                    <button
                      type="button"
                      onClick={() => openEditModal(activeProduct)}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      تعديل المنتج
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteProduct(activeProduct.id);
                        setActiveProduct(null);
                      }}
                      className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      حذف من المتجر
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal (Admin Only) */}
      {isAdmin && editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSubmitProduct}
            className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {editingProduct ? 'تعديل بيانات المنتج' : 'إضافة منتج جديد للمتجر'}
              </h2>
              <button type="button" onClick={() => setEditorOpen(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">اسم المنتج</label>
                <input
                  required
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">التصنيف</label>
                  <input
                    required
                    type="text"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">رمز المنتج (SKU)</label>
                  <input
                    type="text"
                    value={formSku}
                    onChange={(e) => setFormSku(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    السعر ({CURRENCY_LABELS[storeProfile.currency]})
                  </label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">المخزون</label>
                  <input
                    required
                    type="number"
                    min="0"
                    value={formStock}
                    onChange={(e) => setFormStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">الوصف</label>
                <textarea
                  rows={3}
                  required
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">صورة المنتج</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleEditorImageUpload}
                  className="w-full text-xs text-slate-600 dark:text-slate-300"
                />
                {formImageDataUrl && (
                  <div className="mt-2.5 flex items-center gap-3 p-2 bg-stone-50 dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-xl">
                    <img
                      src={formImageDataUrl}
                      alt="معاينة صورة المنتج"
                      className="w-16 h-16 object-cover rounded-lg border border-stone-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="flex-1 text-xs text-slate-500">
                      تم تجهيز الصورة وضغطها للحفظ في المتجر.
                    </div>
                    <button
                      type="button"
                      onClick={() => setFormImageDataUrl(null)}
                      className="px-2.5 py-1 text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg"
                    >
                      إزالة
                    </button>
                  </div>
                )}
              </div>

              {editorError && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{editorError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-stone-100 dark:bg-slate-800 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="px-5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {savingProduct ? 'جاري الحفظ...' : 'حفظ المنتج'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Slide-Over Cart & COD Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex justify-end">
          <div className="bg-white dark:bg-[#161B22] w-full max-w-md h-full flex flex-col border-r border-stone-200 dark:border-slate-800">
            <div className="p-5 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-lg font-bold tabular-nums">سلة التسوق ({cartCount})</h2>
              <button type="button" onClick={() => setCartOpen(false)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {confirmedOrderId ? (
                <div className="p-6 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl space-y-3 text-center">
                  <Check className="w-8 h-8 text-emerald-600 mx-auto" />
                  <h3 className="text-base font-bold">تم تأكيد الطلب بنجاح</h3>
                  <p className="text-xs font-mono text-slate-600 dark:text-slate-300">
                    رقم الطلب: {confirmedOrderId}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    تم حفظ الطلب في سجل المتجر بنجاح وجارٍ تجهيزه للشحن.
                  </p>
                </div>
              ) : cart.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                  سلة التسوق فارغة حالياً.
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {cart.map(({ product, quantity }) => (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-3 p-3 bg-stone-50 dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate">{product.name}</p>
                          <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                            {formatPrice(product.price, product.currency)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onUpdateCartQty(product.id, quantity - 1)}
                            className="w-7 h-7 rounded-md bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-sm"
                          >
                            -
                          </button>
                          <span className="text-xs font-medium tabular-nums w-5 text-center">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateCartQty(product.id, quantity + 1)}
                            className="w-7 h-7 rounded-md bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-sm"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleCheckoutSubmit} className="space-y-3 pt-4 border-t border-stone-200 dark:border-slate-800">
                    <h3 className="text-sm font-bold">بيانات التوصيل (الدفع عند الاستلام)</h3>
                    <input
                      required
                      type="text"
                      value={checkoutName}
                      onChange={(e) => setCheckoutName(e.target.value)}
                      placeholder="الاسم الكامل"
                      className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                    />
                    <input
                      required
                      type="tel"
                      value={checkoutPhone}
                      onChange={(e) => setCheckoutPhone(e.target.value)}
                      placeholder="رقم الهاتف / الواتساب"
                      className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                    />
                    <input
                      required
                      type="text"
                      value={checkoutAddress}
                      onChange={(e) => setCheckoutAddress(e.target.value)}
                      placeholder="العنوان بالتفصيل"
                      className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                    />
                    <select
                      value={checkoutChannel}
                      onChange={(e) => setCheckoutChannel(e.target.value as SocialChannel)}
                      className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="storefront">طلب من المتجر الإلكتروني</option>
                      <option value="whatsapp">متابعة التأكيد عبر واتساب</option>
                      <option value="facebook">متابعة التأكيد عبر فيسبوك</option>
                    </select>

                    <div className="flex items-center justify-between pt-2 text-sm font-bold tabular-nums">
                      <span>الإجمالي</span>
                      <span>{formatPrice(cartSubtotal, storeProfile.currency)}</span>
                    </div>

                    <button
                      type="submit"
                      disabled={submittingOrder}
                      className="w-full py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
                    >
                      {submittingOrder ? 'جاري تسجيل الطلب...' : 'تأكيد الطلب الآن'}
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Share Store / Product Modal */}
      {shareTarget && (() => {
        const info = getShareInfo(shareTarget);
        const whatsappShareHref = `https://wa.me/?text=${encodeURIComponent(`${info.text}\n${info.url}`)}`;
        const facebookShareHref = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
          info.url,
        )}&quote=${encodeURIComponent(info.text)}`;
        const telegramShareHref = `https://t.me/share/url?url=${encodeURIComponent(
          info.url,
        )}&text=${encodeURIComponent(info.text)}`;
        const xShareHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
          info.text,
        )}&url=${encodeURIComponent(info.url)}`;

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  {shareTarget.kind === 'store'
                    ? `مشاركة متجر ${storeProfile.storeName}`
                    : `مشاركة: ${shareTarget.product.name}`}
                </h2>
                <button
                  type="button"
                  onClick={() => setShareTarget(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {info.text}
              </p>

              <div className="flex items-center gap-2 p-2.5 bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl">
                <span
                  dir="ltr"
                  className="flex-1 text-xs font-mono text-slate-700 dark:text-slate-300 truncate select-all text-left"
                >
                  {info.url}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(info.url);
                      setShareCopied(true);
                      window.setTimeout(() => setShareCopied(false), 1800);
                    } catch {
                      // ignore clipboard block
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg shrink-0"
                >
                  {shareCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {shareCopied ? 'تم النسخ' : 'نسخ الرابط'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={facebookShareHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold text-white bg-[#1877F2] hover:bg-[#166FE5] rounded-xl transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  مشاركة على فيسبوك
                </a>
                <a
                  href={whatsappShareHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  مشاركة على واتساب
                </a>
                <a
                  href={telegramShareHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-200 border border-sky-200 dark:border-sky-800 hover:border-sky-500 rounded-xl transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  تيليجرام
                </a>
                <a
                  href={xShareHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium bg-stone-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  منصة X
                </a>
              </div>

              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.share({
                        title: info.title,
                        text: info.text,
                        url: info.url,
                      });
                      setNativeShareNote('تم فتح قائمة المشاركة بنجاح.');
                    } catch {
                      // user dismissed native share sheet
                    }
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 rounded-xl transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  مشاركة إلى أي تطبيق آخر على جهازك
                </button>
              )}

              {nativeShareNote && (
                <div className="text-center text-[11px] text-emerald-700 dark:text-emerald-400">
                  {nativeShareNote}
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
