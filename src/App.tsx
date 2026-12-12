import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ChevronLeft, ChevronRight, Edit3, Lock, X } from 'lucide-react';
import {
  auth,
  testConnection,
  signInWithGoogle,
  signOutUser,
  ensureUserProfile,
  fetchOrCreateStoreProfile,
  saveCloudStoreProfile,
  fetchUserProducts,
  saveCloudProduct,
  updateCloudProduct,
  deleteCloudProduct,
  fetchUserOrders,
  createCloudOrder,
  updateCloudOrderStatus,
  fetchUserInquiries,
  saveCloudInquiry,
  deleteCloudInquiry,
  generateSafeId,
  DEFAULT_STORE_PROFILE,
  STARTER_PRODUCTS,
  type AiProvider,
  type CustomerInquiryItem,
  type OrderStatus,
  type ProductItem,
  type StoreOrderItem,
  type StoreProfileItem,
  type VoiceName,
} from './lib/firebase';
import {
  saveLocalImageBlob,
  getLocalImageBlob,
  deleteLocalImageBlob,
} from './lib/localMediaStore';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorefrontView, type CartEntry } from './components/StorefrontView';
import { StoreAssistantView } from './components/StoreAssistantView';
import { ChannelsAndOrdersView } from './components/ChannelsAndOrdersView';
import { ImageStudio } from './components/ImageStudio';
import { FreeStackGuide } from './components/FreeStackGuide';

type ActiveTab = 'store' | 'assistant' | 'channels' | 'images' | 'guide';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('store');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [firestoreConnected, setFirestoreConnected] = useState(false);

  // Admin session token kept strictly in React state memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const isAdmin = Boolean(adminToken);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminAuthLoading, setAdminAuthLoading] = useState(false);

  const [provider, setProvider] = useState<AiProvider>('gemini');
  const [voiceName, setVoiceName] = useState<VoiceName>('Kore');
  const [providerStatus, setProviderStatus] = useState({
    geminiConfigured: true,
    groqConfigured: false,
    whatsappWebhookConfigured: false,
  });

  const [storeProfile, setStoreProfile] = useState<StoreProfileItem>(DEFAULT_STORE_PROFILE);
  const [products, setProducts] = useState<ProductItem[]>(STARTER_PRODUCTS);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [orders, setOrders] = useState<StoreOrderItem[]>([]);
  const [inquiries, setInquiries] = useState<CustomerInquiryItem[]>([]);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('atheer_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [newsItems, setNewsItems] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('eissa_store_news');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [
      'أهلاً بكم في متجر عيسى علي · تشكيلة جديدة متوفرة الآن بأحدث التصاميم',
      'ابحث عن أي منتج برفع صورته مباشرة أو اسأل المساعد الذكي فوراً',
      'خدمة عملاء سريعة والرد الفوري متاح عبر واتساب وفيسبوك ماسنجر',
    ];
  });
  const [newsIndex, setNewsIndex] = useState(0);
  const [newsVisible, setNewsVisible] = useState(true);
  const [newsEditorOpen, setNewsEditorOpen] = useState(false);
  const [newsDraftText, setNewsDraftText] = useState('');

  const activeNewsItems = useMemo(() => {
    const clean = newsItems.map((n) => n.trim()).filter(Boolean);
    return clean.length > 0
      ? clean
      : ['مرحباً بكم في متجر عيسى علي · Eissa Aly'];
  }, [newsItems]);

  useEffect(() => {
    if (!newsVisible || activeNewsItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setNewsIndex((prev) => (prev + 1) % activeNewsItems.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [newsVisible, activeNewsItems.length]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('atheer_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    testConnection().then(setFirestoreConnected);

    fetch('/api/providers')
      .then((res) => res.json())
      .then((data) => {
        setProviderStatus({
          geminiConfigured: Boolean(data.geminiConfigured),
          groqConfigured: Boolean(data.groqConfigured),
          whatsappWebhookConfigured: Boolean(data.whatsappWebhookConfigured),
        });
      })
      .catch(() => {});

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const [prefs, profile, cloudProducts, cloudOrders, cloudInquiries] = await Promise.all([
            ensureUserProfile(nextUser, provider, voiceName),
            fetchOrCreateStoreProfile(nextUser.uid),
            fetchUserProducts(nextUser.uid),
            fetchUserOrders(nextUser.uid),
            fetchUserInquiries(nextUser.uid),
          ]);
          setProvider(prefs.preferredProvider);
          setVoiceName(prefs.preferredVoice);
          setStoreProfile(
            profile.storeName === 'دار أثير للتجارة الحديثة'
              ? { ...profile, storeName: DEFAULT_STORE_PROFILE.storeName }
              : profile,
          );
          setOrders(cloudOrders);
          setInquiries(cloudInquiries);

          if (cloudProducts.length > 0) {
            const hydrated = await Promise.all(
              cloudProducts.map(async (p) => ({
                ...p,
                localImageDataUrl: p.hasLocalImage ? await getLocalImageBlob(`prod_${p.id}`) : null,
              })),
            );
            setProducts(hydrated);
          }
        } catch {
          // Non-fatal sync fallback
        }
      } else {
        setStoreProfile(DEFAULT_STORE_PROFILE);
        setProducts(STARTER_PRODUCTS);
        setOrders([]);
        setInquiries([]);
      }
      setAuthReady(true);
    });

    return unsubscribe;
  }, []);

  const handleAuthAction = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      if (user) {
        await signOutUser();
      } else {
        await signInWithGoogle();
      }
    } catch {
      // Cancelled popup
    } finally {
      setAuthBusy(false);
    }
  };

  const openAdminAuthModal = async () => {
    setAdminPasswordInput('');
    setAdminAuthError(null);
    setAdminModalOpen(true);
    try {
      const res = await fetch('/api/admin/status', {
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      });
      const data = (await res.json()) as { setupRequired?: boolean };
      setAdminSetupRequired(Boolean(data.setupRequired));
    } catch {
      setAdminSetupRequired(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPasswordInput.trim() || adminAuthLoading) return;
    setAdminAuthLoading(true);
    setAdminAuthError(null);
    try {
      const endpoint = adminSetupRequired ? '/api/admin/claim' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminPasswordInput }),
      });
      const data = (await res.json()) as {
        token?: string;
        error?: string;
        setupRequired?: boolean;
      };
      if (!res.ok || !data.token) {
        if (data.setupRequired) setAdminSetupRequired(true);
        throw new Error(data.error || 'تعذر التحقق من كلمة مرور الأدمن.');
      }
      setAdminToken(data.token);
      setAdminPasswordInput('');
      setAdminModalOpen(false);
    } catch (err) {
      setAdminAuthError(err instanceof Error ? err.message : 'فشل تسجيل دخول الأدمن.');
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminLogout = () => {
    setAdminToken(null);
    if (activeTab === 'channels' || activeTab === 'images') {
      setActiveTab('store');
    }
  };

  const handleSaveProduct = async (
    draft: Omit<ProductItem, 'createdAtMs' | 'updatedAtMs'>,
    isNew: boolean,
  ) => {
    if (!isAdmin) return;
    const ownerId = user?.uid || 'guest';
    const fullItem: ProductItem = {
      ...draft,
      ownerId,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    if (draft.localImageDataUrl) {
      await saveLocalImageBlob(`prod_${draft.id}`, draft.localImageDataUrl);
    }

    setProducts((prev) => {
      const existsInList = prev.some((p) => p.id === draft.id);
      if (existsInList) {
        return prev.map((p) => (p.id === draft.id ? { ...p, ...fullItem } : p));
      }
      return [fullItem, ...prev];
    });

    if (user) {
      const cloudPayload = {
        id: fullItem.id,
        ownerId: user.uid,
        name: fullItem.name,
        category: fullItem.category,
        price: fullItem.price,
        currency: fullItem.currency,
        stock: fullItem.stock,
        sku: fullItem.sku,
        description: fullItem.description,
        hasLocalImage: Boolean(fullItem.localImageDataUrl),
        staticImageUrl: fullItem.staticImageUrl,
      };
      if (isNew || draft.ownerId === 'guest') {
        await saveCloudProduct(cloudPayload);
      } else {
        await updateCloudProduct(cloudPayload);
      }
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!isAdmin) return;
    const target = products.find((p) => p.id === productId);
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    setCart((prev) => prev.filter((c) => c.product.id !== productId));
    await deleteLocalImageBlob(`prod_${productId}`);
    if (user && target && target.ownerId === user.uid) {
      await deleteCloudProduct(productId);
    }
  };

  const handlePublishExtractedProducts = async (
    drafts: Array<{
      draft: {
        name: string;
        category: string;
        price: number;
        stock: number;
        sku: string;
        description: string;
      };
      imageDataUrl?: string | null;
    }>,
  ) => {
    if (!isAdmin) return;
    for (const entry of drafts) {
      const id = generateSafeId('prod');
      await handleSaveProduct(
        {
          id,
          ownerId: user?.uid || 'guest',
          name: entry.draft.name || 'منتج جديد',
          category: entry.draft.category || 'عام',
          price: Number(entry.draft.price) || 0,
          currency: storeProfile.currency,
          stock: Math.max(0, Math.floor(Number(entry.draft.stock) || 10)),
          sku: entry.draft.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`,
          description: entry.draft.description || entry.draft.name || 'منتج مضاف عبر الذكاء الاصطناعي',
          hasLocalImage: Boolean(entry.imageDataUrl),
          staticImageUrl: '',
          localImageDataUrl: entry.imageDataUrl || null,
        },
        true,
      );
    }
  };

  const handleAddToCart = (product: ProductItem, qty = 1) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: Math.min(product.stock || 99, item.quantity + qty) }
            : item,
        );
      }
      return [...prev, { product, quantity: qty }];
    });
  };

  const handleUpdateCartQty = (productId: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) => (item.product.id === productId ? { ...item, quantity: qty } : item)),
    );
  };

  const handlePlaceOrder = async (
    order: Omit<StoreOrderItem, 'createdAtMs' | 'updatedAtMs'>,
  ) => {
    const fullOrder: StoreOrderItem = {
      ...order,
      ownerId: user?.uid || 'guest',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    setOrders((prev) => [fullOrder, ...prev]);
    if (user) {
      await createCloudOrder({ ...order, ownerId: user.uid });
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    if (!isAdmin) return;
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status, updatedAtMs: Date.now() } : o)),
    );
    if (user) {
      await updateCloudOrderStatus(orderId, status);
    }
  };

  const handleSaveStoreProfile = async (next: StoreProfileItem) => {
    if (!isAdmin) return;
    setStoreProfile(next);
    if (user) {
      await saveCloudStoreProfile({ ...next, uid: user.uid });
    }
  };

  const handleSaveInquiry = async (
    item: Omit<CustomerInquiryItem, 'createdAtMs' | 'updatedAtMs'>,
  ) => {
    if (!isAdmin) return;
    const full: CustomerInquiryItem = {
      ...item,
      ownerId: user?.uid || 'guest',
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };
    setInquiries((prev) => [full, ...prev]);
    if (user) {
      await saveCloudInquiry({ ...item, ownerId: user.uid });
    }
  };

  const handleDeleteInquiry = async (id: string) => {
    if (!isAdmin) return;
    setInquiries((prev) => prev.filter((i) => i.id !== id));
    if (user) {
      await deleteCloudInquiry(id);
    }
  };

  return (
    <ErrorBoundary>
      <div
        dir="rtl"
        className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100"
      >
        {/* Slim Store News Bar (<= 40px) with Owner Name right beside it */}
        {newsVisible && (
          <div className="h-9 px-4 sm:px-6 bg-teal-900 dark:bg-teal-950 text-stone-100 border-b border-teal-800/70 flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="font-display font-bold text-amber-200 whitespace-nowrap shrink-0">
                عيسى علي · Eissa Aly
              </span>
              <span className="text-teal-400/70 shrink-0" aria-hidden="true">
                |
              </span>
              <span className="text-teal-200/90 font-medium whitespace-nowrap shrink-0 hidden sm:inline">
                أخبار المتجر:
              </span>
              <p className="truncate text-stone-100 transition-opacity duration-300">
                {activeNewsItems[newsIndex % activeNewsItems.length]}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setNewsIndex(
                    (prev) => (prev - 1 + activeNewsItems.length) % activeNewsItems.length,
                  )
                }
                className="p-1 text-teal-200 hover:text-white transition-colors"
                aria-label="الخبر السابق"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setNewsIndex((prev) => (prev + 1) % activeNewsItems.length)}
                className="p-1 text-teal-200 hover:text-white transition-colors"
                aria-label="الخبر التالي"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setNewsDraftText(activeNewsItems.join('\n'));
                    setNewsEditorOpen(true);
                  }}
                  className="p-1 text-teal-200 hover:text-white transition-colors"
                  aria-label="تعديل شريط الأخبار"
                  title="تعديل أخبار الشريط"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setNewsVisible(false)}
                className="p-1 text-teal-200 hover:text-white transition-colors"
                aria-label="إخفاء شريط الأخبار"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Top Bar Contract: 3 zones separated by gap-8 */}
        <header className="h-16 px-4 sm:px-6 bg-white dark:bg-[#161B22] border-b border-stone-200 dark:border-slate-800 flex items-center justify-between gap-8 sticky top-0 z-20">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#store"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('store');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            {storeProfile.storeName}
          </a>

          {/* Zone 2: Concise single-line nav links based on role */}
          <nav className="flex items-center gap-5 text-sm font-medium overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('store')}
              className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'store'
                  ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              المتجر
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('assistant')}
              className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'assistant'
                  ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {isAdmin ? 'إدارة المتجر بالذكاء' : 'مساعد التسوق'}
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('channels')}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'channels'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  العملاء والقنوات
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('images')}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'images'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  استوديو الصور
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'guide'
                  ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              دليل المجاني
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action (Admin Login / Logout) */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={isAdmin ? handleAdminLogout : openAdminAuthModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              {isAdmin ? 'خروج الأدمن' : 'دخول الأدمن'}
            </button>
          </div>
        </header>

        <main className="flex-1 flex flex-col">
          {activeTab === 'store' && (
            <StorefrontView
              isAdmin={isAdmin}
              storeProfile={storeProfile}
              products={products}
              cart={cart}
              onAddToCart={handleAddToCart}
              onUpdateCartQty={handleUpdateCartQty}
              onClearCart={() => setCart([])}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onPlaceOrder={handlePlaceOrder}
              onOpenAssistant={() => setActiveTab('assistant')}
            />
          )}

          {activeTab === 'assistant' && (
            <StoreAssistantView
              isAdmin={isAdmin}
              adminToken={adminToken}
              user={user}
              authReady={authReady}
              firestoreConnected={firestoreConnected}
              providerStatus={providerStatus}
              provider={provider}
              onChangeProvider={setProvider}
              voiceName={voiceName}
              onChangeVoice={setVoiceName}
              isDark={isDark}
              onToggleTheme={() => setIsDark((prev) => !prev)}
              storeProfile={storeProfile}
              products={products}
              onPublishProducts={handlePublishExtractedProducts}
              onOpenStorefront={() => setActiveTab('store')}
            />
          )}

          {isAdmin && activeTab === 'channels' && (
            <ChannelsAndOrdersView
              adminToken={adminToken}
              googleUserEmail={user?.email || null}
              authReady={authReady}
              authBusy={authBusy}
              onGoogleAuthAction={handleAuthAction}
              storeProfile={storeProfile}
              onSaveStoreProfile={handleSaveStoreProfile}
              products={products}
              orders={orders}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              inquiries={inquiries}
              onSaveInquiry={handleSaveInquiry}
              onDeleteInquiry={handleDeleteInquiry}
              provider={provider}
              voiceName={voiceName}
              whatsappWebhookConfigured={providerStatus.whatsappWebhookConfigured}
            />
          )}

          {isAdmin && activeTab === 'images' && (
            <ImageStudio adminToken={adminToken} user={user} authReady={authReady} />
          )}

          {activeTab === 'guide' && (
            <FreeStackGuide
              groqConfigured={providerStatus.groqConfigured}
              geminiConfigured={providerStatus.geminiConfigured}
              firestoreConnected={firestoreConnected}
            />
          )}
        </main>

        {/* Admin Password Login / Setup Modal */}
        {adminModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={handleAdminSubmit}
              className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">
                  {adminSetupRequired ? 'تعيين كلمة مرور الأدمن لأول مرة' : 'تسجيل دخول الأدمن'}
                </h2>
                <button type="button" onClick={() => setAdminModalOpen(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {adminSetupRequired
                  ? 'لم يتم ضبط كلمة مرور للأدمن بعد على الخادم. أدخل كلمة المرور التي تريد اعتمادها لإدارة المتجر ورفع المنتجات وتعديلها.'
                  : 'أدخل كلمة مرور الأدمن للوصول إلى رفع الصور والملفات وإضافة المنتجات وتعديلها وحذفها.'}
              </p>
              <input
                type="password"
                required
                autoFocus
                dir="ltr"
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                placeholder="كلمة مرور الأدمن"
                className="w-full px-3 py-2.5 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl"
              />
              {adminAuthError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">{adminAuthError}</div>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium bg-stone-100 dark:bg-slate-800 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={adminAuthLoading}
                  className="px-5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg"
                >
                  {adminAuthLoading
                    ? 'جاري التحقق...'
                    : adminSetupRequired
                      ? 'اعتماد كلمة المرور والدخول'
                      : 'دخول الأدمن'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Store News Ticker Editor Modal (Admin Only) */}
        {isAdmin && newsEditorOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const next = newsDraftText
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean);
                if (next.length > 0) {
                  setNewsItems(next);
                  setNewsIndex(0);
                  try {
                    localStorage.setItem('eissa_store_news', JSON.stringify(next));
                  } catch {
                    // Ignore storage error
                  }
                }
                setNewsEditorOpen(false);
              }}
              className="bg-white dark:bg-[#161B22] border border-stone-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">تعديل أخبار شريط المتجر</h2>
                <button type="button" onClick={() => setNewsEditorOpen(false)}>
                  <X className="w-5 h-5 text-slate-400" />
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اكتب كل خبر في سطر مستقل وسيظهر بجانب اسمك في الشريط العلوي.
              </p>
              <textarea
                rows={5}
                value={newsDraftText}
                onChange={(e) => setNewsDraftText(e.target.value)}
                className="w-full p-3 text-sm bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNewsEditorOpen(false)}
                  className="px-4 py-2 text-xs font-medium bg-stone-100 dark:bg-slate-800 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  حفظ الأخبار
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
