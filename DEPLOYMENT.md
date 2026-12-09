# Compliance Mate CRM — deployment guide

## 1. Install and configure locally

This release targets Node.js 26.x. The Docker image, package engine ranges, and `.node-version` are aligned to Node 26. The backend JWT library is updated to `jsonwebtoken` 9.0.3 with the Node 25+/26-compatible JWS/JWA dependency chain.

Install Node.js 26 LTS (26.x), Git, and VS Code. Confirm `node -v` starts with `v26.` and `npm -v` reports npm 11 or later. Extract the ZIP into a new folder (do not overwrite the original project). Open the extracted `compliance-mate-crm` folder in VS Code and a PowerShell terminal. Install both packages with:

```powershell
npm run install:all
```

A clean install obtains the correct native Rollup and esbuild packages for your OS. If you are upgrading an existing installation, keep its populated `backend/.env` file unchanged; this upgrade archive intentionally does not include `.env` files. For a fresh installation, copy `backend/.env.example` to `backend/.env` and fill in the private values. If `npm ci` reports a missing native package, check Node/npm version and ensure optional dependencies are enabled; then retry after deleting only `node_modules` (not the source). Do not copy the old Windows `node_modules` to a Linux host. The backend install intentionally skips inherited package installation scripts (obsolete PhantomJS is no longer used by the PDF code).

## 2. MongoDB and environment variables

Create a **new** MongoDB Atlas database/cluster or database user scoped to `compliance_mate_crm`. Give that user `readWrite` access only to the new database. Allow your local IP, then the hosting service's outbound IP range when deployed. Do not give the new application access to the old company database. URL-encode special characters in the database username/password if required. Example URI shape (not a real credential):

```dotenv
DATABASE=mongodb+srv://NEW_USER:ENCODED_PASSWORD@YOUR_CLUSTER.mongodb.net/compliance_mate_crm?retryWrites=true&w=majority
```

Generate a JWT secret locally:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Open `backend/.env` (created from `.env.example`) and set `DATABASE`, `JWT_SECRET`, `ADMIN_PASSWORD`, `BHANU_PASSWORD`, `TABISH_PASSWORD`. The default email values are already provided; replace them if your team prefers different login identifiers. Password values are private and left blank in the package. The provided initial passwords may be used for local testing but should be rotated to strong, unique passwords before the public deployment. Do not add quotes unless your secret contains characters that dotenv treats specially. If using a fresh hosted database, set all three secrets on the hosting platform before startup. The seed script creates three accounts and default settings once; subsequent restarts do not reset passwords. `NODE_ENV=development` and `PORT=8888` are local defaults. Leave the optional integrations blank initially.

`frontend/.env` may remain blank: `VITE_FILE_BASE_URL` defaults to `/crm/backend/` and `VITE_API_URL` to `/crm/backend/api/`. `CRM_DEV_PROXY` is optional for local Vite development only. Never put secret variables into a VITE_ variable: they become public in the compiled JavaScript.

## 3. Run and test

From the project root:

```powershell
npm test
npm run build
npm start
```

Open `http://localhost:8888/crm/`. Check the logo, then log in as admin. Check employee listing and assign a test lead to Bhanu; log out and log in as Bhanu to verify access, then Tabish to verify that the lead is hidden. See release checklist below. For Vite development, use separate terminals:

```powershell
npm run dev --prefix backend
```

```powershell
npm run dev --prefix frontend
```

Visit `http://localhost:3000/crm/`. The backend API is proxied by Vite. If you need local PDF downloads, install Chromium/Chrome and set `CHROME_BIN` to its executable path in backend/.env. Docker includes Chromium.

## 4. Push new repository to GitHub

Create a **new private repository**, for example `compliance-mate-crm`. Do not use the old CRM repo. From the extracted root:

```powershell
git init
git add .
git status --short
git diff --cached --stat
```

Make sure populated `.env` files, node_modules, and old uploads are not staged. The logo and `.env.example` files should be staged. Then:

```powershell
git commit -m "Prepare Compliance Mate CRM"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/compliance-mate-crm.git
git push -u origin main
```

Review the upstream AGPL license: a private repo does not remove any obligation to provide corresponding source to network users under the applicable license.

## 5. Deploy the CRM service on Render

Assumption: your existing public `compliancemate.co.in` website is on Vercel, as in your earlier website workflow. Render is a separate Node service; DNS stays pointed at your existing website. Using Docker is recommended for the included Chromium PDF engine.

1. Open https://dashboard.render.com, create a **Web Service**, connect the new GitHub repository and select the main branch.
2. Choose Docker runtime, with the Dockerfile at the repository root; leave Root Directory empty. Name it e.g. `compliance-mate-crm`. Select an instance tier appropriate for your use; a paid instance is recommended for dependable internal access. Render free services can sleep and lose local uploaded files on restart/redeploy.
3. Add environment variables in Render: `DATABASE`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `BHANU_EMAIL`, `BHANU_PASSWORD`, `TABISH_EMAIL`, `TABISH_PASSWORD`, `NODE_ENV=production`. Render provides PORT; do not override it unless necessary. Use your new Atlas credentials and secrets. Optional Meta variables may be omitted. The Dockerfile sets `CHROME_BIN`.
4. Health check path: `/crm/backend/health`.
5. Deploy and examine logs for successful database connection and the three created accounts. Copy your actual service URL, such as `https://YOUR-CRM-SERVICE.onrender.com`.
6. Open `https://YOUR-CRM-SERVICE.onrender.com/crm/`; verify login, page refresh, role restrictions, uploads and health endpoint. This is not yet the main website URL.

**Native Node alternative:** Build Command `npm run install:all && npm run build`; Start Command `npm start`; set `NODE_ENV=production` and use Node 26.x. Native deployment needs an available Chromium executable for invoice/payment PDF generation. If that is not installed, PDF downloads return a controlled error. Docker build has not been executed in the sandbox; verify build logs in Render.

**Persistence:** leads, accounts and settings live in MongoDB. Profile image uploads are written to `backend/src/public/uploads/admin` and settings images to `backend/src/public/uploads/setting`; local disk changes may be lost after a service restart/redeploy. Configure durable object storage or a paid persistent disk and adjust upload paths before depending on custom uploads. The bundled company logo is in the repository. Spreadsheet import files are temporary and deleted after processing. Back up MongoDB regularly.

## 6. Serve the CRM at compliancemate.co.in/crm

Go to your **existing website repository** (not the new CRM repository). Open its existing `vercel.json`. Merge the following two entries into the existing `rewrites` array **before** any catch-all rule for the public website. Preserve all other settings. Replace `YOUR-CRM-SERVICE.onrender.com` with the real Render hostname. A copy of the entries is in `vercel.website.example.json` in this CRM package.

```json
{
  "rewrites": [
    {
      "source": "/crm",
      "destination": "https://YOUR-CRM-SERVICE.onrender.com/crm"
    },
    {
      "source": "/crm/:path*",
      "destination": "https://YOUR-CRM-SERVICE.onrender.com/crm/:path*"
    }
  ]
}
```

If your website uses `routes` rather than `rewrites`, or a conflicting framework/redirect config, merge equivalent proxy rules according to your existing deployment configuration. Do not blindly replace the existing file or mix incompatible Vercel routing config formats. If a static prerender redirects `/crm` to another page, exclude `/crm` from that rule. Commit and push only the website routing change; Vercel redeploys. Test `https://compliancemate.co.in/` and several existing public service pages as well as `https://compliancemate.co.in/crm/`. A DNS record cannot route by `/crm`; the website's reverse proxy is the correct place. If using another host, configure an equivalent reverse proxy preserving `/crm` and its subpaths.

The CRM requires authentication but its login page and bundled assets are public; noindex headers discourage indexing, not access. The backend service's own URL is also public and requires the same authentication for API data. Since the website and CRM share an origin, keep all scripts on the public website trusted and patched; browser bearer sessions use CRM-namespaced local storage. Do not include untrusted third-party scripts. If strict security isolation is required, use an independent subdomain and HttpOnly cookie architecture instead.

## 7. Meta Lead Ads (optional)

Only activate after basic CRM tests pass. Set `META_PAGE_ACCESS_TOKEN`, `META_WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET`, and a supported `META_GRAPH_VERSION` for your Meta app. Configure the webhook callback `https://compliancemate.co.in/crm/backend/webhooks/meta-leads`, verify using your chosen token, subscribe to the page's leadgen events and test a lead. Invalid signatures are rejected, duplicate Meta IDs are ignored and active employees are assigned by account ID. Rotation is in-memory and resets on server restart. A failed processing attempt returns 503 so Meta can retry. Do not use any old company's Meta credentials. Meta delivery has not been tested with real credentials. Email integration remains disabled because the original project contained placeholder email handlers.

## 8. Release checklist (must pass before real leads)

- `npm ci` completes for both packages; `npm run build` finishes successfully on your computer and on hosting.
- `npm test` passes; run `npm audit` in backend and frontend with internet and review/fix important findings before release (do not use blind force-upgrades). The inherited spreadsheet and other dependencies need particular review.
- New Atlas DB only, unique JWT secret, three initial accounts, no secrets in GitHub, rotate initial passwords.
- Admin sees all leads; employees only their assigned leads. Direct unauthenticated API calls receive 401, admin-only calls by employees receive 403. Reassignment removes access from old employee. Log out, then verify previous token no longer works.
- Lead creation/follow-ups/status/search, admin spreadsheet import, employee password change and disable, dashboard counts, page refresh on `/crm/lead` and `/crm/employees`.
- Mobile and desktop login/UI, public website pages, direct service URL and main domain URL, optional invoice and payment exports/validation.
- If using images, durable storage; verify Meta signatures and actual lead delivery if enabled; backups and HTTPS.
- No old data, old passwords, or old integration secrets reused.

## 9. Password rotation after initialization

Admin: log in, open Profile and change password. Existing sessions are revoked. To reset a forgotten owner password, use a secure shell with `DATABASE`, `ADMIN_EMAIL`, and the intended new `ADMIN_PASSWORD` environment variables and execute `npm run reset:owner --prefix backend`. This is not a public API. Employees can change their own password under Profile; admin can reset/disable them in Employees. Changing startup password variables after initialization does not automatically change existing passwords. Remove the initial password variables from hosting after a successful seed (or leave them securely stored, not in Git). If the database is intentionally replaced, seed secrets must be present again.

## Reference documentation

- Vercel rewrites: https://vercel.com/docs/routing/rewrites
- Render web services: https://render.com/docs/web-services
- Render environment variables: https://render.com/docs/configure-environment-variables
- Render free plan limitations: https://render.com/docs/free
