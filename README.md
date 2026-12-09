# JEE Mock — Cloudflare Pages + Neon + Cloudinary (Live at `jc-lib.github.io/jee`)

A 100% credit-card-free JEE Main Mock Test & Question Bank platform built with **React + Vite + Tailwind + KaTeX + jsPDF**, **Cloudflare Pages Functions**, **Neon PostgreSQL** (no 7-day pausing), **Cloudinary Free** (option diagrams), and **Google Sign-In**.

## Key Features
- **Public Landing & Chapter Builder → Login on Test Start**: Students browse chapters freely and sign in with **Google** (or email/password + security question) right when they click **Start Mock Test** or **Login / Sign Up**.
- **Modular Frontend & Minimal View Source**: Split into modular React components compiled with `sourcemap: false` and chunk splitting. Answer keys, test scoring, Admin verification, and database queries stay strictly on the server.
- **High-Accuracy Chapter Syllabus Mapper**: Whole-word matching + JEE LaTeX/domain concept rules + automatic out-of-syllabus guard (deleted PYQ chapters like Communication Systems, Environmental Chemistry, Mathematical Reasoning, Surface Chemistry, Polymers, etc. are tagged `Unmapped` instead of polluting `Units and Measurements` or `Sets, Relations and Functions`).
- **Native KaTeX Math Rendering + Dual PDF Booklets**: Full rendering for fractions, roots, Greek symbols, matrices, integrals, and chemical arrows—plus instant **Blue Answer & Revision PDF** and **Warm Amber Practice PDF** (hides answers for both wrong and unattempted questions).

---

## 6-Step Zero-Credit-Card Deployment

### 1. Neon PostgreSQL (Free, No Card, Never Auto-Pauses)
1. Sign up at `https://console.neon.tech` and create a project (`jee-mock`).
2. Open **SQL Editor**, paste `neon_schema.sql`, and click **Run**.
3. Copy your **Connection String** (`DATABASE_URL`).

### 2. Cloudinary Free Tier (No Card, 25 GB/month)
1. Sign up at `https://cloudinary.com` (no credit card required).
2. Copy **Cloud Name**, **API Key**, and **API Secret** from the Dashboard.
3. Once your app is live, upload your `option_images.zip` straight from **Admin → Upload CSV & Images**.

### 3. Google Sign-In Client ID (Free, No Secret Needed)
1. Open **Google Cloud Console → APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**.
2. Under **Authorized JavaScript origins**, add:
   - `https://jc-lib.github.io`
   - Your Cloudflare Pages URL (e.g. `https://jee-mock.pages.dev`)
3. Copy the **Client ID** (`*.apps.googleusercontent.com`) for `GOOGLE_CLIENT_ID`.

### 4. Push This Project to `jc-lib/jee`
Unzip this package into your `jc-lib/jee` repository and push to `main`.

### 5. Deploy API on Cloudflare Pages (Free, No Card)
1. Go to `https://dash.cloudflare.com` → **Workers & Pages → Create → Pages → Connect to Git** → pick `jc-lib/jee`.
2. Build command: `npm run build` | Build output directory: `dist`.
3. Under **Settings → Environment Variables** (Production & Preview), add:
   - `DATABASE_URL`
   - `ADMIN_EMAIL`
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET` (any random 32+ character string)
   - `GOOGLE_CLIENT_ID`
   - `CLOUDINARY_CLOUD_NAME`
   - `CLOUDINARY_API_KEY`
   - `CLOUDINARY_API_SECRET`
   - `ALLOWED_ORIGINS` = `https://jc-lib.github.io`
4. Trigger a deploy and copy your `https://<project>.pages.dev` URL.

### 6. Publish Live at `https://jc-lib.github.io/jee/`
1. In GitHub `jc-lib/jee` → **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_API_BASE_URL` = `https://<your-project>.pages.dev`
2. In **Settings → Pages**, set **Source** to **GitHub Actions**.
3. Re-run the workflow (or push a commit) — your site is live at `https://jc-lib.github.io/jee/`.

> **Tip after importing existing questions:** Open **Admin → Question Bank** and click **Re-run Syllabus Mapping** once so all questions benefit from the upgraded chapter mapper and out-of-syllabus guard.
