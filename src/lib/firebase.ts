import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
] as const;

const googleProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({
  prompt: 'select_account',
  include_granted_scopes: 'true',
});

const googleDriveProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  googleDriveProvider.addScope(scope);
}
googleDriveProvider.setCustomParameters({
  prompt: 'consent select_account',
  include_granted_scopes: 'true',
});

// Keep Google OAuth access token strictly in JS memory (never localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

async function verifyDriveAccessTokenScope(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
    );
    if (!res.ok) return false;
    const data = (await res.json()) as { scope?: string };
    const scopes = String(data.scope || '').split(/\s+/);
    return (
      scopes.includes('https://www.googleapis.com/auth/drive.file') ||
      scopes.includes('https://www.googleapis.com/auth/drive')
    );
  } catch {
    return true;
  }
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'permission-denied'
    ) {
      return true;
    }
    return false;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validation constants synchronized with firebase-blueprint.json
export const SCHEMA_LIMITS = {
  ID_MAX: 128,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DISPLAY_NAME_MAX: 120,
  TITLE_MAX: 160,
  PREVIEW_MAX: 240,
  MESSAGE_MAX: 20000,
  MODEL_MAX: 80,
  PROMPT_MAX: 1000,
  REFINED_PROMPT_MAX: 1500,
  STYLE_MAX: 80,
  STORE_NAME_MAX: 120,
  STORE_TAGLINE_MAX: 240,
  WHATSAPP_MAX: 32,
  URL_MAX: 240,
  HANDLE_MAX: 120,
  PRODUCT_NAME_MAX: 160,
  CATEGORY_MAX: 80,
  SKU_MAX: 60,
  DESCRIPTION_MAX: 2000,
  STATIC_URL_MAX: 300,
  CUSTOMER_NAME_MAX: 120,
  PHONE_MAX: 40,
  ADDRESS_MAX: 300,
  ITEMS_SUMMARY_MAX: 1000,
  INQUIRY_MSG_MAX: 2000,
  INQUIRY_REPLY_MAX: 4000,
  INVOICE_NUMBER_MAX: 60,
  INVOICE_ITEMS_JSON_MAX: 15000,
  INVOICE_NOTES_MAX: 1000,
} as const;

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.slice(0, SCHEMA_LIMITS.ID_MAX);
}

export type AiProvider = 'auto' | 'gemini' | 'groq';
export type VoiceName = 'Kore' | 'Puck' | 'Zephyr' | 'Fenrir' | 'Charon';
export type StoreCurrency = 'EGP' | 'SAR' | 'USD';
export type SocialChannel = 'whatsapp' | 'facebook' | 'storefront';
export type OrderStatus = 'new' | 'confirmed' | 'shipped';

export interface StoreProfileItem {
  uid: string;
  storeName: string;
  storeTagline: string;
  currency: StoreCurrency;
  whatsappNumber: string;
  facebookPageUrl: string;
  messengerHandle: string;
}

export interface ProductItem {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  price: number;
  currency: StoreCurrency;
  stock: number;
  sku: string;
  description: string;
  hasLocalImage: boolean;
  staticImageUrl: string;
  localImageDataUrl?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface StoreOrderItem {
  id: string;
  ownerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  channel: SocialChannel;
  status: OrderStatus;
  totalAmount: number;
  currency: StoreCurrency;
  itemCount: number;
  itemsSummary: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CustomerInquiryItem {
  id: string;
  ownerId: string;
  channel: SocialChannel;
  customerName: string;
  customerMessage: string;
  aiReply: string;
  status: 'draft' | 'replied';
  createdAtMs: number;
  updatedAtMs: number;
}

export type InvoicePaymentMethod = 'cash' | 'transfer' | 'card';
export type InvoiceStatus = 'draft' | 'paid' | 'unpaid';

export interface InvoiceLineItem {
  id: string;
  productId?: string;
  name: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
}

export interface StoreInvoiceItem {
  id: string;
  ownerId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMethod: InvoicePaymentMethod;
  status: InvoiceStatus;
  currency: StoreCurrency;
  subtotal: number;
  discount: number;
  shipping: number;
  taxPercent: number;
  totalAmount: number;
  items: InvoiceLineItem[];
  notes: string;
  issuedAtMs: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ConversationItem {
  id: string;
  ownerId: string;
  title: string;
  provider: AiProvider;
  model: string;
  messageCount: number;
  lastMessagePreview: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ChatMessageItem {
  id: string;
  conversationId: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  provider: AiProvider;
  model: string;
  createdAtMs: number;
}

export interface ImageRecordItem {
  id: string;
  ownerId: string;
  prompt: string;
  refinedPrompt: string;
  engine: 'flux-free' | 'gemini-svg-free';
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3';
  style: string;
  createdAtMs: number;
}

export const DEFAULT_STORE_PROFILE: StoreProfileItem = {
  uid: 'guest',
  storeName: 'عيسى علي · Eissa Aly',
  storeTagline: 'متجر عيسى علي الحديث — تشكيلة مختارة بأحدث التصاميم مع بحث بصري فوري وخدمة عملاء عبر واتساب وفيسبوك.',
  currency: 'EGP',
  whatsappNumber: '',
  facebookPageUrl: '',
  messengerHandle: '',
};

export const STARTER_PRODUCTS: ProductItem[] = [
  {
    id: 'starter_watch_01',
    ownerId: 'guest',
    name: 'ساعة أثير تيتانيوم الذكية',
    category: 'إلكترونيات',
    price: 3450,
    currency: 'EGP',
    stock: 14,
    sku: 'ATH-WT-01',
    description:
      'ساعة ذكية بهيكل من التيتانيوم المصقول وسوار قماشي مريح، تدعم تتبع النشاط والمكالمات ببطارية تدوم 10 أيام ومقاومة للماء.',
    hasLocalImage: false,
    staticImageUrl: '/src/assets/images/product_smart_watch_1797042310642.jpg',
    createdAtMs: Date.now() - 3600_000,
    updatedAtMs: Date.now() - 3600_000,
  },
  {
    id: 'starter_headphones_02',
    ownerId: 'guest',
    name: 'سماعة استوديو لاسلكية عازلة للضوضاء',
    category: 'إلكترونيات',
    price: 2890,
    currency: 'EGP',
    stock: 9,
    sku: 'ATH-AU-02',
    description:
      'سماعة رأس لاسلكية بلون أخضر زيتوني مطفي مع ألمنيوم مصقول، عزل ضوضاء نشط وصوت عالي الدقة حتى 40 ساعة تشغيل.',
    hasLocalImage: false,
    staticImageUrl: '/src/assets/images/product_audio_headphones_1797042311454.jpg',
    createdAtMs: Date.now() - 7200_000,
    updatedAtMs: Date.now() - 7200_000,
  },
  {
    id: 'starter_bag_03',
    ownerId: 'guest',
    name: 'حقيبة يد جلد طبيعي كلاسيكية',
    category: 'أزياء وإكسسوارات',
    price: 2150,
    currency: 'EGP',
    stock: 7,
    sku: 'ATH-BG-03',
    description:
      'حقيبة عملية مصنوعة يدوياً من الجلد الطبيعي الحبيبي بلون الإسبريسو الداكن مع جيب داخلي للحاسوب المحمول وإغلاق مغناطيسي متين.',
    hasLocalImage: false,
    staticImageUrl: '/src/assets/images/product_leather_tote_1797042311765.jpg',
    createdAtMs: Date.now() - 10800_000,
    updatedAtMs: Date.now() - 10800_000,
  },
];

function timestampToMs(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return Date.now();
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    const hasDriveScope = await verifyDriveAccessTokenScope(credential.accessToken);
    cachedDriveAccessToken = hasDriveScope ? credential.accessToken : null;
  }
  return result.user;
}

export async function signInWithGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  const result = await signInWithPopup(auth, googleDriveProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('تعذر الحصول على تصريح الوصول لـ Google Drive من نافذة تسجيل الدخول.');
  }
  const hasDriveScope = await verifyDriveAccessTokenScope(credential.accessToken);
  if (!hasDriveScope) {
    cachedDriveAccessToken = null;
    throw new Error(
      'لم يتم تحديد صلاحية Google Drive في نافذة جوجل. يرجى إعادة المحاولة وتحديد مربع الموافقة على الوصول لملفات Google Drive.',
    );
  }
  cachedDriveAccessToken = credential.accessToken;
  return { user: result.user, accessToken: credential.accessToken };
}

export async function signOutUser(): Promise<void> {
  cachedDriveAccessToken = null;
  await signOut(auth);
}

export async function ensureUserProfile(
  user: User,
  preferredProvider: AiProvider = 'auto',
  preferredVoice: VoiceName = 'Kore',
): Promise<{ preferredProvider: AiProvider; preferredVoice: VoiceName }> {
  const path = `users/${user.uid}`;
  const firestoreProvider: 'gemini' | 'groq' = preferredProvider === 'groq' ? 'groq' : 'gemini';
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDocFromServer(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        preferredProvider: data.preferredProvider === 'groq' ? 'groq' : 'auto',
        preferredVoice: ['Kore', 'Puck', 'Zephyr', 'Fenrir', 'Charon'].includes(data.preferredVoice)
          ? (data.preferredVoice as VoiceName)
          : 'Kore',
      };
    }

    const displayName =
      (user.displayName || 'مستخدم أثير').trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) ||
      'مستخدم أثير';
    await setDoc(ref, {
      uid: user.uid,
      displayName,
      preferredProvider: firestoreProvider,
      preferredVoice,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { preferredProvider, preferredVoice };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  user: User,
  preferredProvider: AiProvider,
  preferredVoice: VoiceName,
): Promise<void> {
  const path = `users/${user.uid}`;
  const firestoreProvider: 'gemini' | 'groq' = preferredProvider === 'groq' ? 'groq' : 'gemini';
  try {
    const ref = doc(db, 'users', user.uid);
    await updateDoc(ref, {
      displayName:
        (user.displayName || 'مستخدم أثير').trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) ||
        'مستخدم أثير',
      preferredProvider: firestoreProvider,
      preferredVoice,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Store Profile CRUD
export async function fetchOrCreateStoreProfile(uid: string): Promise<StoreProfileItem> {
  const path = `storeProfiles/${uid}`;
  try {
    const ref = doc(db, 'storeProfiles', uid);
    const snap = await getDocFromServer(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        storeName: String(data.storeName || DEFAULT_STORE_PROFILE.storeName),
        storeTagline: String(data.storeTagline || DEFAULT_STORE_PROFILE.storeTagline),
        currency: ['EGP', 'SAR', 'USD'].includes(data.currency)
          ? (data.currency as StoreCurrency)
          : 'EGP',
        whatsappNumber: String(data.whatsappNumber || ''),
        facebookPageUrl: String(data.facebookPageUrl || ''),
        messengerHandle: String(data.messengerHandle || ''),
      };
    }

    const initial: StoreProfileItem = { ...DEFAULT_STORE_PROFILE, uid };
    await setDoc(ref, {
      ...initial,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return initial;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudStoreProfile(profile: StoreProfileItem): Promise<void> {
  const path = `storeProfiles/${profile.uid}`;
  try {
    await updateDoc(doc(db, 'storeProfiles', profile.uid), {
      storeName: profile.storeName.trim().slice(0, SCHEMA_LIMITS.STORE_NAME_MAX) || 'متجر أثير',
      storeTagline: profile.storeTagline.trim().slice(0, SCHEMA_LIMITS.STORE_TAGLINE_MAX),
      currency: profile.currency,
      whatsappNumber: profile.whatsappNumber.trim().slice(0, SCHEMA_LIMITS.WHATSAPP_MAX),
      facebookPageUrl: profile.facebookPageUrl.trim().slice(0, SCHEMA_LIMITS.URL_MAX),
      messengerHandle: profile.messengerHandle.trim().slice(0, SCHEMA_LIMITS.HANDLE_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Products CRUD
export async function fetchUserProducts(uid: string): Promise<ProductItem[]> {
  const path = 'products';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        name: String(data.name || ''),
        category: String(data.category || 'عام'),
        price: Number(data.price || 0),
        currency: ['EGP', 'SAR', 'USD'].includes(data.currency)
          ? (data.currency as StoreCurrency)
          : 'EGP',
        stock: Math.max(0, Math.floor(Number(data.stock || 0))),
        sku: String(data.sku || ''),
        description: String(data.description || ''),
        hasLocalImage: Boolean(data.hasLocalImage),
        staticImageUrl: String(data.staticImageUrl || ''),
        createdAtMs: timestampToMs(data.createdAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudProduct(
  item: Omit<ProductItem, 'createdAtMs' | 'updatedAtMs' | 'localImageDataUrl'>,
): Promise<void> {
  const path = `products/${item.id}`;
  try {
    await setDoc(doc(db, 'products', item.id), {
      id: item.id,
      ownerId: item.ownerId,
      name: item.name.trim().slice(0, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'منتج جديد',
      category: item.category.trim().slice(0, SCHEMA_LIMITS.CATEGORY_MAX) || 'عام',
      price: Math.max(0, Number(item.price) || 0),
      currency: item.currency,
      stock: Math.max(0, Math.floor(Number(item.stock) || 0)),
      sku: item.sku.trim().slice(0, SCHEMA_LIMITS.SKU_MAX),
      description: item.description.trim().slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX) || 'وصف المنتج',
      hasLocalImage: Boolean(item.hasLocalImage),
      staticImageUrl: item.staticImageUrl.trim().slice(0, SCHEMA_LIMITS.STATIC_URL_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudProduct(
  item: Omit<ProductItem, 'createdAtMs' | 'updatedAtMs' | 'localImageDataUrl'>,
): Promise<void> {
  const path = `products/${item.id}`;
  try {
    await updateDoc(doc(db, 'products', item.id), {
      name: item.name.trim().slice(0, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'منتج',
      category: item.category.trim().slice(0, SCHEMA_LIMITS.CATEGORY_MAX) || 'عام',
      price: Math.max(0, Number(item.price) || 0),
      currency: item.currency,
      stock: Math.max(0, Math.floor(Number(item.stock) || 0)),
      sku: item.sku.trim().slice(0, SCHEMA_LIMITS.SKU_MAX),
      description: item.description.trim().slice(0, SCHEMA_LIMITS.DESCRIPTION_MAX) || 'وصف المنتج',
      hasLocalImage: Boolean(item.hasLocalImage),
      staticImageUrl: item.staticImageUrl.trim().slice(0, SCHEMA_LIMITS.STATIC_URL_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudProduct(productId: string): Promise<void> {
  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Orders CRUD
export async function fetchUserOrders(uid: string): Promise<StoreOrderItem[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        customerName: String(data.customerName || ''),
        customerPhone: String(data.customerPhone || ''),
        customerAddress: String(data.customerAddress || ''),
        channel: ['storefront', 'whatsapp', 'facebook'].includes(data.channel)
          ? (data.channel as SocialChannel)
          : 'storefront',
        status: ['new', 'confirmed', 'shipped'].includes(data.status)
          ? (data.status as OrderStatus)
          : 'new',
        totalAmount: Number(data.totalAmount || 0),
        currency: ['EGP', 'SAR', 'USD'].includes(data.currency)
          ? (data.currency as StoreCurrency)
          : 'EGP',
        itemCount: Math.max(1, Math.floor(Number(data.itemCount || 1))),
        itemsSummary: String(data.itemsSummary || ''),
        createdAtMs: timestampToMs(data.createdAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCloudOrder(
  order: Omit<StoreOrderItem, 'createdAtMs' | 'updatedAtMs'>,
): Promise<void> {
  const path = `orders/${order.id}`;
  try {
    await setDoc(doc(db, 'orders', order.id), {
      id: order.id,
      ownerId: order.ownerId,
      customerName: order.customerName.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX) || 'عميل',
      customerPhone: order.customerPhone.trim().slice(0, SCHEMA_LIMITS.PHONE_MAX) || '-',
      customerAddress: order.customerAddress.trim().slice(0, SCHEMA_LIMITS.ADDRESS_MAX) || '-',
      channel: order.channel,
      status: 'new',
      totalAmount: Math.max(0, Number(order.totalAmount) || 0),
      currency: order.currency,
      itemCount: Math.max(1, Math.floor(Number(order.itemCount) || 1)),
      itemsSummary: order.itemsSummary.trim().slice(0, SCHEMA_LIMITS.ITEMS_SUMMARY_MAX) || 'طلب',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Customer Inquiries CRUD
export async function fetchUserInquiries(uid: string): Promise<CustomerInquiryItem[]> {
  const path = 'customerInquiries';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        channel: ['whatsapp', 'facebook', 'storefront'].includes(data.channel)
          ? (data.channel as SocialChannel)
          : 'whatsapp',
        customerName: String(data.customerName || 'عميل'),
        customerMessage: String(data.customerMessage || ''),
        aiReply: String(data.aiReply || ''),
        status: data.status === 'replied' ? 'replied' : 'draft',
        createdAtMs: timestampToMs(data.createdAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudInquiry(
  inquiry: Omit<CustomerInquiryItem, 'createdAtMs' | 'updatedAtMs'>,
): Promise<void> {
  const path = `customerInquiries/${inquiry.id}`;
  try {
    await setDoc(doc(db, 'customerInquiries', inquiry.id), {
      id: inquiry.id,
      ownerId: inquiry.ownerId,
      channel: inquiry.channel,
      customerName: inquiry.customerName.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX) || 'عميل',
      customerMessage: inquiry.customerMessage.trim().slice(0, SCHEMA_LIMITS.INQUIRY_MSG_MAX) || '-',
      aiReply: inquiry.aiReply.trim().slice(0, SCHEMA_LIMITS.INQUIRY_REPLY_MAX) || '-',
      status: inquiry.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudInquiry(
  inquiryId: string,
  aiReply: string,
  status: 'draft' | 'replied',
): Promise<void> {
  const path = `customerInquiries/${inquiryId}`;
  try {
    await updateDoc(doc(db, 'customerInquiries', inquiryId), {
      aiReply: aiReply.trim().slice(0, SCHEMA_LIMITS.INQUIRY_REPLY_MAX) || '-',
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudInquiry(inquiryId: string): Promise<void> {
  const path = `customerInquiries/${inquiryId}`;
  try {
    await deleteDoc(doc(db, 'customerInquiries', inquiryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Conversations & Messages CRUD
export async function fetchUserConversations(uid: string): Promise<ConversationItem[]> {
  const path = 'conversations';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(40),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        title: String(data.title || 'محادثة جديدة'),
        provider: data.provider === 'groq' ? 'groq' : 'gemini',
        model: String(data.model || 'gemini-4-hydrogen'),
        messageCount: Number(data.messageCount || 0),
        lastMessagePreview: String(data.lastMessagePreview || ''),
        createdAtMs: timestampToMs(data.createdAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchConversationMessages(
  uid: string,
  conversationId: string,
): Promise<ChatMessageItem[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        conversationId,
        ownerId: String(data.ownerId || uid),
        role: data.role === 'assistant' ? 'assistant' : 'user',
        text: String(data.text || ''),
        provider: data.provider === 'groq' ? 'groq' : 'gemini',
        model: String(data.model || 'gemini-4-hydrogen'),
        createdAtMs: timestampToMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCloudConversation(params: {
  id: string;
  ownerId: string;
  title: string;
  provider: AiProvider | 'openai_compatible';
  model: string;
  lastMessagePreview: string;
}): Promise<void> {
  const path = `conversations/${params.id}`;
  const firestoreProvider: 'gemini' | 'groq' = params.provider === 'groq' ? 'groq' : 'gemini';
  const safeModel =
    (params.model || '').trim().slice(0, SCHEMA_LIMITS.MODEL_MAX) || 'gemini-4-hydrogen';
  try {
    await setDoc(doc(db, 'conversations', params.id), {
      id: params.id,
      ownerId: params.ownerId,
      title: params.title.trim().slice(0, SCHEMA_LIMITS.TITLE_MAX) || 'محادثة جديدة',
      provider: firestoreProvider,
      model: safeModel,
      messageCount: 0,
      lastMessagePreview: params.lastMessagePreview.trim().slice(0, SCHEMA_LIMITS.PREVIEW_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveCloudMessage(params: {
  id: string;
  conversationId: string;
  ownerId: string;
  role: 'user' | 'assistant';
  text: string;
  provider: AiProvider | 'openai_compatible';
  model: string;
  newMessageCount: number;
}): Promise<void> {
  const msgPath = `conversations/${params.conversationId}/messages/${params.id}`;
  const firestoreProvider: 'gemini' | 'groq' = params.provider === 'groq' ? 'groq' : 'gemini';
  const safeModel =
    (params.model || '').trim().slice(0, SCHEMA_LIMITS.MODEL_MAX) || 'gemini-4-hydrogen';
  const safeCount = Math.max(0, Math.min(Math.floor(Number(params.newMessageCount) || 0), 5000));
  try {
    await setDoc(doc(db, 'conversations', params.conversationId, 'messages', params.id), {
      id: params.id,
      conversationId: params.conversationId,
      ownerId: params.ownerId,
      role: params.role,
      text: params.text.trim().slice(0, SCHEMA_LIMITS.MESSAGE_MAX) || '...',
      provider: firestoreProvider,
      model: safeModel,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'conversations', params.conversationId), {
      provider: firestoreProvider,
      model: safeModel,
      messageCount: safeCount,
      lastMessagePreview: params.text.trim().slice(0, SCHEMA_LIMITS.PREVIEW_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, msgPath);
  }
}

export async function deleteCloudConversation(conversationId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await deleteDoc(doc(db, 'conversations', conversationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Image History CRUD
export async function fetchUserImageHistory(uid: string): Promise<ImageRecordItem[]> {
  const path = 'imageHistory';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        prompt: String(data.prompt || ''),
        refinedPrompt: String(data.refinedPrompt || ''),
        engine: data.engine === 'gemini-svg-free' ? 'gemini-svg-free' : 'flux-free',
        aspectRatio: ['1:1', '16:9', '9:16', '4:3'].includes(data.aspectRatio)
          ? (data.aspectRatio as '1:1' | '16:9' | '9:16' | '4:3')
          : '1:1',
        style: String(data.style || 'واقعي'),
        createdAtMs: timestampToMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudImageRecord(record: Omit<ImageRecordItem, 'createdAtMs'>): Promise<void> {
  const path = `imageHistory/${record.id}`;
  try {
    await setDoc(doc(db, 'imageHistory', record.id), {
      id: record.id,
      ownerId: record.ownerId,
      prompt: record.prompt.trim().slice(0, SCHEMA_LIMITS.PROMPT_MAX) || 'image',
      refinedPrompt: record.refinedPrompt.trim().slice(0, SCHEMA_LIMITS.REFINED_PROMPT_MAX) || 'image',
      engine: record.engine,
      aspectRatio: record.aspectRatio,
      style: record.style.trim().slice(0, SCHEMA_LIMITS.STYLE_MAX) || 'واقعي',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudImageRecord(imageId: string): Promise<void> {
  const path = `imageHistory/${imageId}`;
  try {
    await deleteDoc(doc(db, 'imageHistory', imageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchEncryptedAdminVault(uid: string): Promise<string | null> {
  const path = `adminVaults/${uid}`;
  try {
    const snap = await getDocFromServer(doc(db, 'adminVaults', uid));
    if (!snap.exists()) return null;
    const blob = snap.data()?.encryptedBlob;
    return typeof blob === 'string' && blob.startsWith('v1:') ? blob : null;
  } catch {
    return null;
  }
}

export async function saveEncryptedAdminVault(uid: string, encryptedBlob: string): Promise<void> {
  const path = `adminVaults/${uid}`;
  try {
    await setDoc(doc(db, 'adminVaults', uid), {
      uid,
      encryptedBlob: encryptedBlob.slice(0, 64000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// Invoices CRUD
export async function fetchUserInvoices(uid: string): Promise<StoreInvoiceItem[]> {
  const path = 'invoices';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      let parsedItems: InvoiceLineItem[] = [];
      try {
        const raw = JSON.parse(String(data.itemsJson || '[]'));
        if (Array.isArray(raw)) {
          parsedItems = raw.map((it, idx) => ({
            id: String(it.id || `line_${idx}`),
            productId: it.productId ? String(it.productId) : undefined,
            name: String(it.name || 'صنف'),
            sku: it.sku ? String(it.sku) : '',
            quantity: Math.max(1, Number(it.quantity) || 1),
            unitPrice: Math.max(0, Number(it.unitPrice) || 0),
          }));
        }
      } catch {
        parsedItems = [];
      }
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        invoiceNumber: String(data.invoiceNumber || d.id),
        customerName: String(data.customerName || 'عميل'),
        customerPhone: String(data.customerPhone || ''),
        customerAddress: String(data.customerAddress || ''),
        paymentMethod: ['cash', 'transfer', 'card'].includes(data.paymentMethod)
          ? (data.paymentMethod as InvoicePaymentMethod)
          : 'cash',
        status: ['draft', 'paid', 'unpaid'].includes(data.status)
          ? (data.status as InvoiceStatus)
          : 'paid',
        currency: ['EGP', 'SAR', 'USD'].includes(data.currency)
          ? (data.currency as StoreCurrency)
          : 'EGP',
        subtotal: Math.max(0, Number(data.subtotal) || 0),
        discount: Math.max(0, Number(data.discount) || 0),
        shipping: Math.max(0, Number(data.shipping) || 0),
        taxPercent: Math.max(0, Math.min(100, Number(data.taxPercent) || 0)),
        totalAmount: Math.max(0, Number(data.totalAmount) || 0),
        items: parsedItems,
        notes: String(data.notes || ''),
        issuedAtMs: Number(data.issuedAtMs) || timestampToMs(data.createdAt),
        createdAtMs: timestampToMs(data.createdAt),
        updatedAtMs: timestampToMs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudInvoice(
  invoice: Omit<StoreInvoiceItem, 'createdAtMs' | 'updatedAtMs'>,
  isNew: boolean,
): Promise<void> {
  const path = `invoices/${invoice.id}`;
  const cleanItems = invoice.items.slice(0, 80).map((it) => ({
    id: it.id,
    ...(it.productId ? { productId: it.productId } : {}),
    name: it.name.trim().slice(0, SCHEMA_LIMITS.PRODUCT_NAME_MAX) || 'صنف',
    ...(it.sku ? { sku: it.sku.trim().slice(0, SCHEMA_LIMITS.SKU_MAX) } : {}),
    quantity: Math.max(1, Number(it.quantity) || 1),
    unitPrice: Math.max(0, Number(it.unitPrice) || 0),
  }));
  const serializedItems = JSON.stringify(cleanItems).slice(0, SCHEMA_LIMITS.INVOICE_ITEMS_JSON_MAX);
  const payload = {
    invoiceNumber: invoice.invoiceNumber.trim().slice(0, SCHEMA_LIMITS.INVOICE_NUMBER_MAX) || 'INV-1',
    customerName: invoice.customerName.trim().slice(0, SCHEMA_LIMITS.CUSTOMER_NAME_MAX) || 'عميل نقدي',
    customerPhone: invoice.customerPhone.trim().slice(0, SCHEMA_LIMITS.PHONE_MAX),
    customerAddress: invoice.customerAddress.trim().slice(0, SCHEMA_LIMITS.ADDRESS_MAX),
    paymentMethod: invoice.paymentMethod,
    status: invoice.status,
    currency: invoice.currency,
    subtotal: Math.max(0, Number(invoice.subtotal) || 0),
    discount: Math.max(0, Number(invoice.discount) || 0),
    shipping: Math.max(0, Number(invoice.shipping) || 0),
    taxPercent: Math.max(0, Math.min(100, Number(invoice.taxPercent) || 0)),
    totalAmount: Math.max(0, Number(invoice.totalAmount) || 0),
    itemsJson: serializedItems.length >= 2 ? serializedItems : '[]',
    notes: invoice.notes.trim().slice(0, SCHEMA_LIMITS.INVOICE_NOTES_MAX),
    issuedAtMs: Math.max(0, Math.floor(Number(invoice.issuedAtMs) || Date.now())),
    updatedAt: serverTimestamp(),
  };
  try {
    if (isNew) {
      await setDoc(doc(db, 'invoices', invoice.id), {
        id: invoice.id,
        ownerId: invoice.ownerId,
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'invoices', invoice.id), payload);
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCloudInvoice(invoiceId: string): Promise<void> {
  const path = `invoices/${invoiceId}`;
  try {
    await deleteDoc(doc(db, 'invoices', invoiceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
