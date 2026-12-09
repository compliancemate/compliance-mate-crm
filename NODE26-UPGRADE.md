# Node.js 26 upgrade — Compliance Mate CRM

This release targets Node.js 26.x and updates the backend JWT dependency chain that caused the `SlowBuffer.prototype` startup crash on Node 25/26.

## What changed

- Root, backend, and frontend package engine ranges now target Node `>=26 <27`.
- `.node-version` and `.nvmrc` now specify `26`.
- Docker build and runtime images now use `node:26-bookworm-slim`; `libatomic1` is installed for the Node 26 Linux runtime.
- Backend `jsonwebtoken` is updated from 9.0.2 to 9.0.3. Its lockfile now resolves `jws` 4.0.1 and `jwa` 2.0.1, which contain the Node 25+/26-compatible timing-safe comparison path.
- Added `backend/tests/node-runtime-compatibility.test.js` to assert Node 26 and exercise JWT signing and verification.
- `.env` files are deliberately excluded. Your existing MongoDB URI, JWT secret, and account passwords must stay in your local `backend/.env` or hosting secrets.

## Apply to an existing Windows project

1. Close the CRM server and VS Code terminals that are running Node processes. Make a backup copy of the project folder.
2. Extract the upgrade archive into your existing project folder and allow it to replace matching source/configuration files. The archive does not contain `.env`, so your configured environment file is not overwritten.
3. Open PowerShell in the project root and confirm:

   ```powershell
   node -v
   npm -v
   ```

   Use Node `v26.x` and npm 11 or later.

4. Clean only the installed dependency folders, then reinstall:

   ```powershell
   Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force
   Remove-Item -Recurse -Force .\backend\node_modules -ErrorAction SilentlyContinue
   Remove-Item -Recurse -Force .\frontend\node_modules -ErrorAction SilentlyContinue
   npm run install:all
   ```

5. Run the checks and start the CRM:

   ```powershell
   npm test
   npm run build
   npm start
   ```

6. Open `http://localhost:8888/crm/` and test admin login, employee logins, lead access, follow-ups, and imports.

If Windows reports `EBUSY` while removing `node_modules`, close VS Code and other terminals, restart Windows, then repeat the cleanup. Do not delete `.env`, do not reset MongoDB, and do not run `npm audit fix --force`.

## Deployment

The Dockerfile now builds and runs on Node 26. Push the updated project to the CRM repository and redeploy the Render Docker service. Keep all production secrets in Render environment variables; do not commit `.env`. Verify the new deployment with the release checklist in `DEPLOYMENT.md`.

## Verification status

The package manifests and lockfiles were parsed and checked for matching dependency versions, and backend JavaScript files passed syntax checks in the available workspace. This workspace itself runs Node 22 and has no package-registry access, so a real Node 26 install, full test run, Vite build, and Docker build could not be executed here. Run the commands above on your Node 26 machine before deploying.
