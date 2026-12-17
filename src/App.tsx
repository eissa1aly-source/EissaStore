import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Edit3, Eye, EyeOff, Lock, X } from 'lucide-react';
import {
  auth,
  clearDriveAccessToken,
  getDriveAccessToken,
  testConnection,
  signInWithGoogle,
  signInWithGoogleDrive,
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
  fetchUserInvoices,
  saveCloudInvoice,
  deleteCloudInvoice,
  fetchEncryptedAdminVault,
  saveEncryptedAdminVault,
  generateSafeId,
  DEFAULT_STORE_PROFILE,
  STARTER_PRODUCTS,
  type AiProvider,
  type CustomerInquiryItem,
  type OrderStatus,
  type ProductItem,
  type StoreInvoiceItem,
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
import { AdminVaultPanel } from './components/AdminVaultPanel';
import { FreeCloudStorageTab } from './components/FreeCloudStorageTab';
import { AdminMediaMatcherView } from './components/AdminMediaMatcherView';
import {
  AdminCommerceStudio,
  type InvoicePrefillOrder,
} from './components/AdminCommerceStudio';
import { SCHEMA_LIMITS } from './lib/firebase';
import { adminFetch, recoverAdminSession } from './lib/adminSession';

type ActiveTab =
  | 'store'
  | 'mediaMatcher'
  | 'assistant'
  | 'channels'
  | 'commerceStudio'
  | 'images'
  | 'vault'
  | 'storage'
  | 'guide';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('store');
  const [vaultInitialTab, setVaultInitialTab] = useState<
    'variables' | 'reveal' | 'ai' | 'models' | 'databases' | 'diagnose' | 'backup'
  >('variables');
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
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminAuthLoading, setAdminAuthLoading] = useState(false);

  const [provider, setProvider] = useState<AiProvider | 'openai_compatible'>('auto');
  const [voiceName, setVoiceName] = useState<VoiceName>('Kore');
  const [providerStatus, setProviderStatus] = useState<{
    geminiConfigured: boolean;
    groqConfigured: boolean;
    openaiCompatibleConfigured: boolean;
    anyAiConfigured: boolean;
    availableKeyCount: number;
    workingProviders: string[];
    supabaseConfigured: boolean;
    whatsappWebhookConfigured: boolean;
  }>({
    geminiConfigured: false,
    groqConfigured: false,
    openaiCompatibleConfigured: false,
    anyAiConfigured: false,
    availableKeyCount: 0,
    workingProviders: [],
    supabaseConfigured: false,
    whatsappWebhookConfigured: false,
  });
  const [dbFailoverNotice, setDbFailoverNotice] = useState<string | null>(null);

  const [storeProfile, setStoreProfile] = useState<StoreProfileItem>(DEFAULT_STORE_PROFILE);
  const [products, setProducts] = useState<ProductItem[]>(STARTER_PRODUCTS);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [orders, setOrders] = useState<StoreOrderItem[]>([]);
  const [inquiries, setInquiries] = useState<CustomerInquiryItem[]>([]);
  const [invoices, setInvoices] = useState<StoreInvoiceItem[]>(() => {
    try {
      const saved = localStorage.getItem('eissa_admin_invoices');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage error
    }
    return [];
  });
  const [commerceSubTab, setCommerceSubTab] = useState<'excel' | 'catalog' | 'invoices'>('excel');
  const [invoicePrefillOrder, setInvoicePrefillOrder] = useState<InvoicePrefillOrder | null>(null);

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
  const [newsEditorOpen, setNewsEditorOpen] = useState(false);
  const [newsDraftText, setNewsDraftText] = useState('');

  const activeNewsItems = useMemo(() => {
    const clean = newsItems.map((n) => n.trim()).filter(Boolean);
    return clean.length > 0
      ? clean
      : ['مرحباً بكم في متجر عيسى علي · Eissa Aly'];
  }, [newsItems]);

  const tickerDurationSec = useMemo(() => {
    const totalChars = activeNewsItems.join(' ').length;
    return Math.max(20, Math.min(60, Math.round(totalChars * 0.22)));
  }, [activeNewsItems]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('atheer_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    if (!isAdmin && activeTab !== 'store' && activeTab !== 'assistant') {
      setActiveTab('store');
    }
  }, [isAdmin, activeTab]);

  const refreshProviderStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/providers', { cache: 'no-store' });
      const data = await res.json();
      setProviderStatus({
        geminiConfigured: Boolean(data.geminiConfigured),
        groqConfigured: Boolean(data.groqConfigured),
        openaiCompatibleConfigured: Boolean(data.openaiCompatibleConfigured),
        anyAiConfigured: Boolean(
          data.anyAiConfigured ||
            data.groqConfigured ||
            data.openaiCompatibleConfigured ||
            data.geminiConfigured,
        ),
        availableKeyCount: Number(data.availableKeyCount) || 0,
        workingProviders: Array.isArray(data.workingProviders) ? data.workingProviders : [],
        supabaseConfigured: Boolean(data.supabaseConfigured),
        whatsappWebhookConfigured: Boolean(data.whatsappWebhookConfigured),
      });
    } catch {
      // Non-fatal
    }
  }, []);

  const syncEncryptedVaultBackup = useCallback(async () => {
    await refreshProviderStatus();
    if (!adminToken || !user) return;
    try {
      const res = await adminFetch(
        '/api/admin/vault/export-encrypted',
        { method: 'GET' },
        { adminToken, onTokenRefreshed: setAdminToken },
      );
      const data = (await res.json()) as { encryptedBlob?: string };
      if (res.ok && data.encryptedBlob) {
        await saveEncryptedAdminVault(user.uid, data.encryptedBlob);
      }
    } catch {
      // Non-fatal backup
    }
  }, [adminToken, user, refreshProviderStatus]);

  const hydrateSupabaseCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/store/catalog-sync');
      const data = (await res.json()) as { products?: ProductItem[] };
      if (Array.isArray(data.products) && data.products.length > 0) {
        const hydrated = await Promise.all(
          data.products.map(async (p) => ({
            ...p,
            currency: (p.currency || 'EGP') as ProductItem['currency'],
            localImageDataUrl: p.hasLocalImage ? await getLocalImageBlob(`prod_${p.id}`) : null,
            createdAtMs: p.createdAtMs || Date.now(),
            updatedAtMs: p.updatedAtMs || Date.now(),
          })),
        );
        setProducts((prev) => {
          const existingIds = new Set(hydrated.map((x) => x.id));
          const remaining = prev.filter(
            (x) => !existingIds.has(x.id) && x.id.startsWith('starter_'),
          );
          return [...hydrated, ...remaining];
        });
      }
    } catch {
      // Non-fatal Supabase read
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    recoverAdminSession()
      .then((snap) => {
        if (cancelled) return;
        setAdminSetupRequired(snap.setupRequired);
        if (snap.authenticated && snap.token) {
          setAdminToken(snap.token);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!adminToken || !user) return;
    let cancelled = false;
    fetchEncryptedAdminVault(user.uid)
      .then(async (blob) => {
        if (!blob || cancelled) return;
        await adminFetch(
          '/api/admin/vault/import-encrypted',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ encryptedBlob: blob }),
          },
          { adminToken, onTokenRefreshed: setAdminToken },
        );
        if (!cancelled) {
          await refreshProviderStatus();
          await hydrateSupabaseCatalog();
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [adminToken, user, refreshProviderStatus, hydrateSupabaseCatalog]);

  useEffect(() => {
    testConnection().then(setFirestoreConnected);
    refreshProviderStatus();
    hydrateSupabaseCatalog();

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const [prefs, profile, cloudProducts, cloudOrders, cloudInquiries, cloudInvoices] =
            await Promise.all([
              ensureUserProfile(nextUser, 'auto', voiceName),
              fetchOrCreateStoreProfile(nextUser.uid),
              fetchUserProducts(nextUser.uid),
              fetchUserOrders(nextUser.uid),
              fetchUserInquiries(nextUser.uid),
              fetchUserInvoices(nextUser.uid).catch(() => []),
            ]);
          setProvider(prefs.preferredProvider === 'groq' ? 'groq' : 'auto');
          setVoiceName(prefs.preferredVoice);
          setStoreProfile(
            profile.storeName === 'دار أثير للتجارة الحديثة'
              ? { ...profile, storeName: DEFAULT_STORE_PROFILE.storeName }
              : profile,
          );
          setOrders(cloudOrders);
          setInquiries(cloudInquiries);
          if (cloudInvoices.length > 0) {
            setInvoices(cloudInvoices);
            try {
              localStorage.setItem('eissa_admin_invoices', JSON.stringify(cloudInvoices));
            } catch {
              // Ignore
            }
          }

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
        clearDriveAccessToken();
        setStoreProfile(DEFAULT_STORE_PROFILE);
        setProducts((prev) => {
          const nonStarter = prev.filter((p) => !p.id.startsWith('starter_'));
          return nonStarter.length > 0 ? prev : STARTER_PRODUCTS;
        });
        setOrders([]);
        setInquiries([]);
      }
      setAuthReady(true);
    });

    return unsubscribe;
  }, [refreshProviderStatus, hydrateSupabaseCatalog]);

  const firebaseMetrics = useMemo(() => {
    const cloudCatalog = products.map(({ localImageDataUrl: _omit, ...rest }) => rest);
    const bytes = new TextEncoder().encode(
      JSON.stringify({ cloudCatalog, orders, inquiries, storeProfile }),
    ).length;
    return {
      connected: firestoreConnected,
      usedBytes: bytes,
      recordCount: products.length + orders.length + inquiries.length,
    };
  }, [firestoreConnected, products, orders, inquiries, storeProfile]);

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

  const handleConnectGoogleDrive = useCallback(async (): Promise<string | null> => {
    const existing = getDriveAccessToken();
    if (existing) return existing;
    const res = await signInWithGoogleDrive();
    setUser(res.user);
    return res.accessToken;
  }, []);

  const openAdminAuthModal = async () => {
    setAdminPasswordInput('');
    setShowAdminPassword(false);
    setAdminAuthError(null);
    try {
      const snap = await recoverAdminSession(adminToken);
      setAdminSetupRequired(snap.setupRequired);
      if (snap.authenticated && snap.token) {
        setAdminToken(snap.token);
        setAdminModalOpen(false);
        return;
      }
    } catch {
      setAdminSetupRequired(false);
    }
    setAdminModalOpen(true);
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPasswordInput.trim() || adminAuthLoading) return;
    setAdminAuthLoading(true);
    setAdminAuthError(null);
    try {
      const endpoint = adminSetupRequired ? '/api/admin/claim' : '/api/admin/login';
      let res = await fetch(endpoint, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ password: adminPasswordInput }),
      });

      if (adminSetupRequired && res.status === 409) {
        setAdminSetupRequired(false);
        res = await fetch('/api/admin/login', {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ password: adminPasswordInput }),
        });
      }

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
      setShowAdminPassword(false);
      setAdminModalOpen(false);
    } catch (err) {
      setAdminAuthError(err instanceof Error ? err.message : 'فشل تسجيل دخول الأدمن.');
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminLogout = async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
        },
      });
    } catch {
      // Ignore logout network error
    }
    setAdminToken(null);
    setActiveTab('store');
  };

  const handleAdminSessionInvalid = useCallback(async () => {
    try {
      const snap = await recoverAdminSession(adminToken);
      setAdminSetupRequired(snap.setupRequired);
      if (snap.authenticated && snap.token) {
        setAdminToken(snap.token);
        return;
      }
    } catch {
      setAdminSetupRequired(false);
    }
    setAdminToken(null);
    setAdminPasswordInput('');
    setShowAdminPassword(false);
    setAdminAuthError(
      'انتهت صلاحية الجلسة أو أُعيد تشغيل الخادم. أدخل كلمة مرور الأدمن للمتابعة.',
    );
    setAdminModalOpen(true);
  }, [adminToken]);

  const handleSaveProduct = async (
    draft: Omit<ProductItem, 'createdAtMs' | 'updatedAtMs'>,
    isNew: boolean,
  ) => {
    if (!isAdmin) return;
    const ownerId = user?.uid || 'guest';
    const cleanName = (draft.name || 'منتج جديد').trim().slice(0, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
    const cleanCategory = (draft.category || 'عام').trim().slice(0, SCHEMA_LIMITS.CATEGORY_MAX);
    const cleanSku = (draft.sku || '').trim().slice(0, SCHEMA_LIMITS.SKU_MAX);
    const cleanDescription = (draft.description || cleanName)
      .trim()
      .slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX);
    const cleanStaticUrl = (draft.staticImageUrl || '')
      .trim()
      .slice(0, SCHEMA_LIMITS.STATIC_URL_MAX);

    const fullItem: ProductItem = {
      ...draft,
      name: cleanName,
      category: cleanCategory,
      sku: cleanSku,
      description: cleanDescription,
      staticImageUrl: cleanStaticUrl,
      ownerId,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    if (draft.localImageDataUrl) {
      try {
        await saveLocalImageBlob(`prod_${draft.id}`, draft.localImageDataUrl);
      } catch {
        // Non-fatal IndexedDB cache error; keep in-memory image
      }
    }

    setProducts((prev) => {
      const existsInList = prev.some((p) => p.id === draft.id);
      if (existsInList) {
        return prev.map((p) => (p.id === draft.id ? { ...p, ...fullItem } : p));
      }
      return [fullItem, ...prev];
    });

    const cloudPayload = {
      id: fullItem.id,
      ownerId: user?.uid || 'store',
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

    if (user) {
      try {
        if (isNew || draft.ownerId === 'guest') {
          await saveCloudProduct({ ...cloudPayload, ownerId: user.uid });
        } else {
          await updateCloudProduct({ ...cloudPayload, ownerId: user.uid });
        }
      } catch {
        setDbFailoverNotice(
          'تم حفظ المنتج محلياً وفي المتجر بنجاح، وتعذرت المزامنة السحابية مع Firestore مؤقتاً.',
        );
        window.setTimeout(() => setDbFailoverNotice(null), 5000);
      }
    }

    if (adminToken) {
      try {
        const res = await adminFetch(
          '/api/admin/store/sync-product',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cloudPayload),
          },
          { adminToken, onTokenRefreshed: setAdminToken, onSessionInvalid: handleAdminSessionInvalid },
        );
        const syncRes = (await res.json()) as {
          failoverUsed?: boolean;
          targetDbId?: string | null;
        };
        if (syncRes.failoverUsed && syncRes.targetDbId) {
          setDbFailoverNotice(
            'تم التحويل تلقائياً إلى قاعدة Supabase الاحتياطية بعد امتلاء القاعدة الأساسية.',
          );
          window.setTimeout(() => setDbFailoverNotice(null), 5000);
        }
      } catch {
        // Non-fatal Supabase mirror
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
    if (adminToken) {
      adminFetch(
        `/api/admin/store/sync-product/${encodeURIComponent(productId)}`,
        { method: 'DELETE' },
        { adminToken, onTokenRefreshed: setAdminToken, onSessionInvalid: handleAdminSessionInvalid },
      ).catch(() => {});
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
      const cleanName = (entry.draft.name || 'منتج جديد')
        .trim()
        .slice(0, SCHEMA_LIMITS.PRODUCT_NAME_MAX);
      const cleanSku = (
        entry.draft.sku || `SKU-${Math.floor(1000 + Math.random() * 9000)}`
      )
        .trim()
        .slice(0, SCHEMA_LIMITS.SKU_MAX);
      await handleSaveProduct(
        {
          id,
          ownerId: user?.uid || 'guest',
          name: cleanName,
          category: (entry.draft.category || 'عام')
            .trim()
            .slice(0, SCHEMA_LIMITS.CATEGORY_MAX),
          price: Number(entry.draft.price) || 0,
          currency: storeProfile.currency,
          stock: Math.max(0, Math.floor(Number(entry.draft.stock) || 10)),
          sku: cleanSku,
          description: (entry.draft.description || cleanName)
            .trim()
            .slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX),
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
    fetch('/api/store/sync-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...order, ownerId: user?.uid || 'guest' }),
    }).catch(() => {});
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
    if (adminToken) {
      adminFetch(
        '/api/admin/store/sync-inquiry',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...item, ownerId: user?.uid || 'guest' }),
        },
        { adminToken, onTokenRefreshed: setAdminToken, onSessionInvalid: handleAdminSessionInvalid },
      ).catch(() => {});
    }
  };

  const handleDeleteInquiry = async (id: string) => {
    if (!isAdmin) return;
    setInquiries((prev) => prev.filter((i) => i.id !== id));
    if (user) {
      await deleteCloudInquiry(id);
    }
  };

  const handleSaveInvoice = async (
    invoice: Omit<StoreInvoiceItem, 'createdAtMs' | 'updatedAtMs'>,
    isNew: boolean,
  ) => {
    if (!isAdmin) return;
    const now = Date.now();
    const ownerId = user?.uid || 'guest';
    const existing = invoices.find((inv) => inv.id === invoice.id);
    const fullInvoice: StoreInvoiceItem = {
      ...invoice,
      ownerId,
      createdAtMs: existing?.createdAtMs || now,
      updatedAtMs: now,
    };
    const nextList = existing
      ? invoices.map((inv) => (inv.id === invoice.id ? fullInvoice : inv))
      : [fullInvoice, ...invoices];
    setInvoices(nextList);
    try {
      localStorage.setItem('eissa_admin_invoices', JSON.stringify(nextList));
    } catch {
      // Ignore storage error
    }
    if (user) {
      try {
        await saveCloudInvoice({ ...invoice, ownerId: user.uid }, isNew || !existing);
      } catch {
        setDbFailoverNotice(
          'تم حفظ الفاتورة محلياً بنجاح، وتعذرت المزامنة مع Firestore مؤقتاً.',
        );
        window.setTimeout(() => setDbFailoverNotice(null), 5000);
      }
    }
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    if (!isAdmin) return;
    const target = invoices.find((inv) => inv.id === invoiceId);
    const nextList = invoices.filter((inv) => inv.id !== invoiceId);
    setInvoices(nextList);
    try {
      localStorage.setItem('eissa_admin_invoices', JSON.stringify(nextList));
    } catch {
      // Ignore
    }
    if (user && target && target.ownerId === user.uid) {
      await deleteCloudInvoice(invoiceId).catch(() => {});
    }
  };

  return (
    <ErrorBoundary>
      <div
        dir="rtl"
        className="min-h-screen flex flex-col bg-[#FAF9F6] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100"
      >
        {/* Slim Smooth Store News Bar (<= 40px) with Owner Name right beside it */}
        <div className="h-9 px-4 sm:px-6 bg-teal-900 dark:bg-teal-950 text-stone-100 border-b border-teal-800/70 flex items-center justify-between gap-3 text-xs overflow-hidden">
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
            <div
              dir="ltr"
              className="store-ticker-viewport flex-1 min-w-0 overflow-hidden"
            >
              <div
                className="store-ticker-track items-center"
                style={{ '--ticker-duration': `${tickerDurationSec}s` } as React.CSSProperties}
              >
                {[0, 1].map((dupIdx) => (
                  <div
                    key={dupIdx}
                    aria-hidden={dupIdx === 1}
                    className="flex items-center shrink-0"
                  >
                    {activeNewsItems.map((item, idx) => (
                      <span
                        key={`${dupIdx}_${idx}`}
                        dir="rtl"
                        className="inline-flex items-center gap-4 px-5 text-stone-100 whitespace-nowrap"
                      >
                        <span>{item}</span>
                        <span className="text-amber-300/80 text-[10px]" aria-hidden="true">
                          ◆
                        </span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setNewsDraftText(activeNewsItems.join('\n'));
                setNewsEditorOpen(true);
              }}
              className="p-1 text-teal-200 hover:text-white transition-colors shrink-0"
              aria-label="تعديل شريط الأخبار"
              title="تعديل أخبار الشريط"
            >
              <Edit3 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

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
            {!isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('assistant')}
                className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'assistant'
                    ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                المساعد الذكي
              </button>
            )}
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('assistant')}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'assistant'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  إدارة المتجر بالذكاء
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('mediaMatcher')}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'mediaMatcher'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  رفع وتحليل الفيديو
                </button>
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
                  onClick={() => {
                    setCommerceSubTab('excel');
                    setActiveTab('commerceStudio');
                  }}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'commerceStudio'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  الإكسل والكتالوج والفواتير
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
                <button
                  type="button"
                  onClick={() => {
                    setVaultInitialTab('variables');
                    setActiveTab('vault');
                  }}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'vault' &&
                    vaultInitialTab !== 'reveal' &&
                    vaultInitialTab !== 'models'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  المتغيرات والتوكينات
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVaultInitialTab('models');
                    setActiveTab('vault');
                  }}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'vault' && vaultInitialTab === 'models'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  النماذج المجانية
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVaultInitialTab('reveal');
                    setActiveTab('vault');
                  }}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'vault' && vaultInitialTab === 'reveal'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  التوكينات والأسرار
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('storage')}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'storage'
                      ? 'border-teal-700 text-slate-900 dark:text-slate-50'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  مواقع الحفظ المجانية
                </button>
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
              </>
            )}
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
          {dbFailoverNotice && (
            <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-4 sm:px-6 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
              <span>{dbFailoverNotice}</span>
              <button type="button" onClick={() => setDbFailoverNotice(null)}>
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'store' && (
            <StorefrontView
              isAdmin={isAdmin}
              adminToken={adminToken}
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
              onOpenMediaMatcher={isAdmin ? () => setActiveTab('mediaMatcher') : undefined}
              onVaultChanged={syncEncryptedVaultBackup}
              onAdminTokenRefreshed={setAdminToken}
              onAdminSessionInvalid={handleAdminSessionInvalid}
            />
          )}

          {isAdmin && activeTab === 'mediaMatcher' && (
            <AdminMediaMatcherView
              adminToken={adminToken}
              currency={storeProfile.currency}
              onPublishProducts={handlePublishExtractedProducts}
              onOpenStorefront={() => setActiveTab('store')}
              onVaultChanged={syncEncryptedVaultBackup}
              onAdminTokenRefreshed={setAdminToken}
              onAdminSessionInvalid={handleAdminSessionInvalid}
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
              onOpenMediaMatcher={isAdmin ? () => setActiveTab('mediaMatcher') : undefined}
              onOpenFreeModelsTab={
                isAdmin
                  ? () => {
                      setVaultInitialTab('models');
                      setActiveTab('vault');
                    }
                  : undefined
              }
              onOpenAdminLogin={openAdminAuthModal}
              onVaultChanged={syncEncryptedVaultBackup}
              onAdminTokenRefreshed={setAdminToken}
              onAdminSessionInvalid={handleAdminSessionInvalid}
            />
          )}

          {isAdmin && activeTab === 'channels' && (
            <ChannelsAndOrdersView
              adminToken={adminToken}
              googleUser={user}
              googleUserEmail={user?.email || null}
              authReady={authReady}
              authBusy={authBusy}
              onGoogleAuthAction={handleAuthAction}
              onConnectGoogleDrive={handleConnectGoogleDrive}
              onOpenFreeCloudTab={() => setActiveTab('storage')}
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
              firebaseMetrics={firebaseMetrics}
              onVaultChanged={syncEncryptedVaultBackup}
              onAdminTokenRefreshed={setAdminToken}
              onAdminSessionInvalid={handleAdminSessionInvalid}
              onIssueInvoiceFromOrder={(order) => {
                setInvoicePrefillOrder({
                  orderId: order.id,
                  customerName: order.customerName,
                  customerPhone: order.customerPhone,
                  customerAddress: order.customerAddress,
                  currency: order.currency,
                  itemsSummary: order.itemsSummary,
                  totalAmount: order.totalAmount,
                });
                setCommerceSubTab('invoices');
                setActiveTab('commerceStudio');
              }}
            />
          )}

          {isAdmin && activeTab === 'commerceStudio' && (
            <AdminCommerceStudio
              storeProfile={storeProfile}
              products={products}
              orders={orders}
              invoices={invoices}
              onSaveInvoice={handleSaveInvoice}
              onDeleteInvoice={handleDeleteInvoice}
              initialSubTab={commerceSubTab}
              prefillOrder={invoicePrefillOrder}
              onClearPrefillOrder={() => setInvoicePrefillOrder(null)}
            />
          )}

          {isAdmin && activeTab === 'images' && (
            <ImageStudio
              adminToken={adminToken}
              user={user}
              authReady={authReady}
              onAdminTokenRefreshed={setAdminToken}
              onAdminSessionInvalid={handleAdminSessionInvalid}
            />
          )}

          {isAdmin && activeTab === 'vault' && (
            <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
              <div className="space-y-1">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
                  صفحة المتغيرات والتوكينات ومفاتيح الـ API
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  سجّل جميع المتغيرات، التوكينات، مفاتيح الذكاء وقواعد البيانات وحفظها مشفرة في قاعدة البيانات، واستعرضها أو انسخها في أي وقت.
                </p>
              </div>
              <AdminVaultPanel
                adminToken={adminToken}
                firebaseMetrics={firebaseMetrics}
                onVaultChanged={syncEncryptedVaultBackup}
                initialSectionTab={vaultInitialTab}
                googleUser={user}
                onConnectGoogleDrive={handleConnectGoogleDrive}
                products={products}
                orders={orders}
                inquiries={inquiries}
                storeProfile={storeProfile}
                onOpenFreeCloudTab={() => setActiveTab('storage')}
                onAdminTokenRefreshed={setAdminToken}
                onAdminSessionInvalid={handleAdminSessionInvalid}
              />
            </div>
          )}

          {isAdmin && activeTab === 'storage' && (
            <FreeCloudStorageTab
              isAdmin={isAdmin}
              onOpenDriveHub={() => {
                setVaultInitialTab('backup');
                setActiveTab('vault');
              }}
            />
          )}

          {isAdmin && activeTab === 'guide' && (
            <FreeStackGuide
              groqConfigured={providerStatus.groqConfigured}
              geminiConfigured={providerStatus.geminiConfigured}
              anyAiConfigured={providerStatus.anyAiConfigured}
              availableKeyCount={providerStatus.availableKeyCount}
              workingProviders={providerStatus.workingProviders}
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
              <div className="relative">
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  dir="ltr"
                  value={adminPasswordInput}
                  onChange={(e) => setAdminPasswordInput(e.target.value)}
                  placeholder="كلمة مرور الأدمن"
                  className="w-full pl-10 pr-3 py-2.5 text-sm font-mono bg-stone-50 dark:bg-slate-950 border border-stone-200 dark:border-slate-800 rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((p) => !p)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                  aria-label={showAdminPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  title={showAdminPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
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
