# عيسى علي · Eissa Aly — Smart AI Commerce & Media Storefront

An Arabic-first (`RTL`) full-stack smart e-commerce storefront and AI store management platform built with React, Vite, Express, Cloudflare Workers parity, Firebase (Auth + Firestore), Supabase multi-database failover, Google Drive backup, and multimodal Gemini / Groq / OpenAI-compatible AI workflows.

---

## Key Features

### Storefront & Customer Experience
- **Interactive Catalog & Cart**: Category filtering, text search, product detail modals, local IndexedDB image hydration, and Cash-on-Delivery (COD) checkout.
- **Visual Product Search**: Customers can upload any product photo to match items in the store catalog via multimodal AI analysis.
- **AI Shopping & Management Assistant**: Multilingual / Egyptian Arabic AI assistant supporting Gemini, Groq (`llama-3.3-70b-versatile` / `llama-3.1-8b-instant`), and custom OpenAI-compatible providers, plus voice recording transcription and text-to-speech playback.
- **Direct Social Checkout Links**: One-click WhatsApp and Facebook Messenger product inquiries.

### Admin Capabilities
- **Video & Multi-Image Code Matcher (`رفع وتحليل الفيديو`)**:
  - Client-side video frame extraction (supports any video file size) with manual frame capture and adjustable density.
  - AI detection of written/printed product codes on video keyframes, generating editable product drafts.
  - Batch multi-image upload (`2–50` compressed images) with code extraction and automated video-frame-to-photo matching.
  - Direct single or bulk publishing of matched products to the storefront.
- **Multimodal Media Ingestion**: Upload product images, catalogs (`CSV`, `TXT`, `JSON`, `PDF`), audio notes, or videos directly inside the Admin Assistant to extract structured product listings.
- **AI Image Studio (`استوديو الصور`)**: Generate and refine product showcase visuals and store artwork.
- **Channels & Orders (`العملاء والقنوات`)**:
  - Manage store profile, orders, and customer inquiries.
  - Configure and test WhatsApp Cloud API & Facebook Messenger Page webhooks and generate friendly Egyptian Arabic AI replies.
- **Admin Vault & Credentials (`المتغيرات والتوكينات`)**:
  - Manage API keys, custom tokens/variables, Supabase database connections with automated capacity failover, and encrypted vault export/import.
  - AI-assisted SQL schema & diagnostics helper.
  - Password visibility toggle and quick clipboard paste helpers.
- **Cloud Backup & Free Storage Hub (`مواقع الحفظ المجانية`)**:
  - Google Drive OAuth integration (`drive.file` scope) to upload, browse, and download backups, store snapshots, spreadsheets, PDFs, images, and videos.
  - Directory of free cloud storage providers.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion
- **Build Tool**: Vite 8
- **Backend (Node.js)**: Express (`server.ts` serving API routes + Vite middleware in dev / `dist/` in production)
- **Edge Parity**: Cloudflare Workers (`worker/index.ts` + `wrangler.jsonc`)
- **AI SDK**: `@google/genai` (server-side proxy routes) + optional Groq & OpenAI-compatible endpoints
- **Persistence & Sync**:
  - Firebase Authentication & Cloud Firestore (`firestore.rules`, `firebase-blueprint.json`)
  - Optional Supabase REST multi-DB failover
  - Browser IndexedDB (`localMediaStore.ts`) for local product image blobs

---

## Project Structure

```text
.
├── server.ts                        # Express server & API routes
├── worker/index.ts                  # Cloudflare Worker API parity handler
├── lib/
│   ├── mediaCodeMatching.ts         # Code normalization, pre-matching & AI prompt builders
│   └── vaultRuntime.ts              # Vault encryption, AI/DB failover & channel test helpers
├── src/
│   ├── App.tsx                      # Main shell, role-based navigation & state sync
│   ├── lib/
│   │   ├── firebase.ts              # Firebase Auth, Firestore & Drive OAuth helpers
│   │   ├── googleDrive.ts           # Google Drive API client & scope validation
│   │   ├── localMediaStore.ts       # IndexedDB blob cache for product images
│   │   └── mediaProcessing.ts       # Client image compression & video frame extraction
│   └── components/
│       ├── StorefrontView.tsx       # Customer catalog, visual search & checkout drawer
│       ├── AdminMediaMatcherView.tsx# Video keyframe & multi-image product code matcher
│       ├── StoreAssistantView.tsx   # AI chat, voice input/TTS & media extraction
│       ├── ChannelsAndOrdersView.tsx# Orders, inquiries, WhatsApp & Facebook setup
│       ├── ImageStudio.tsx          # AI product image generator
│       ├── AdminVaultPanel.tsx      # Encrypted variables, API keys & DB failover manager
│       ├── BackupAndDriveHub.tsx    # Google Drive backup & file manager
│       ├── FreeCloudStorageTab.tsx  # Curated free cloud storage directory
│       ├── FreeStackGuide.tsx       # Setup & free tier reference guide
│       ├── TokenInputWithPaste.tsx  # Masked secret input with paste & eye toggle
│       └── ErrorBoundary.tsx        # React error boundary
├── firestore.rules                  # Firestore security & schema validation rules
├── firebase-blueprint.json          # Firestore schema specification
└── .env.example                     # Environment variable template
```

---

## Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (or configure secrets in your hosting environment) and fill in the required keys:
- `GEMINI_API_KEY` — Required for Gemini multimodal analysis, chat, TTS, and image generation.
- `ADMIN_PASSWORD` — Admin passcode (or claim it on first login via the Admin modal).
- `GROQ_API_KEY` *(optional)* — Enables Groq Llama 3.3 / Whisper audio transcription.
- `VAULT_MASTER_KEY` *(optional)* — AES-256-GCM master key for encrypting exported Admin Vault payloads.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` *(optional)* — Primary Supabase sync database.
- `META_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`, `FACEBOOK_PAGE_ID` *(optional)* — Meta WhatsApp & Facebook Messenger integration.
- `APP_URL` — Public base URL for OAuth/webhook references.

> Do **not** commit `.env` or real secrets to version control.

### 3. Run in Development
Starts Express with Vite middlewares on port `3000`:
```bash
npm run dev
```

### 4. Type-Check & Build
```bash
npm run lint
npm run build
```

### 5. Run in Production
```bash
npm start
```

### 6. Deploy to Cloudflare Workers *(optional)*
```bash
npm run deploy:cloudflare
```
