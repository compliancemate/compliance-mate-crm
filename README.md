# Compliance Mate CRM

Internal CRM adapted from the supplied IDURAR-based project. This package keeps the existing React/Vite frontend, Node/Express backend, MongoDB models, employee dashboard, lead management, assignment, follow-ups, status tracking, import, customers and legacy invoice/payment pages. The Compliance Mate logo has been cropped from the supplied canvas without redesigning its artwork.

**Deployment target:** `https://compliancemate.co.in/crm/`. The existing public website remains deployed separately. This project serves both its SPA and backend from one service, so browser requests stay same-origin. The API prefix is `/crm/backend/`, not `/crm/lead` (that is a browser page). See [DEPLOYMENT.md](DEPLOYMENT.md) for every step.

## Accounts

Initial accounts are created on the first successful startup of a fresh database. Default login emails are `admin@compliancemate.co.in`, `bhanu@compliancemate.co.in`, `tabish@compliancemate.co.in`. They are identifiers; mailboxes need not exist for login. Set the corresponding passwords privately in `backend/.env` or your hosting secrets. The requested password strings are intentionally not embedded in code or documentation; use strong unique values before public deployment. The owner may manage employees and view all leads. Employees see only leads assigned to their account; they can create and update their own leads. Employee account management remains available to the owner for future hiring.

## Local quick start (Node.js 26 LTS)

1. Copy `backend/.env.example` to `backend/.env`, then enter `DATABASE`, `JWT_SECRET`, and the three initial passwords. Use a new database named `compliance_mate_crm`.
2. From this root directory run `npm run install:all`.
3. Run `npm run build` and `npm start`, then visit `http://localhost:8888/crm/`.
4. For frontend hot reload use `npm run dev --prefix backend` and, in another terminal, `npm run dev --prefix frontend`; visit `http://localhost:3000/crm/`.

## Important validation limitations

The backend integration test covers real Express HTTP/JWT routes with mocked model storage. A Node 26 runtime/JWT smoke test is included and runs as part of `npm test`. Backend syntax was checked, and frontend JS/JSX parsed. A full Vite build was attempted but the input archive contained Windows-native Rollup/esbuild packages; Linux packages could not be downloaded in this environment. Node 26 installation, live MongoDB, Meta credentials, email, actual browser UI, dependency vulnerability audit, Docker build and live hosting still need to be verified in your environment. This is a deployment candidate, not a certification that all production functionality is tested. Follow the release checklist before opening access. The optional invoice/payment pages are inherited; test those separately. Their PDF engine was changed to Chromium for portability, but end-to-end PDF export remains unverified. The inherited email-delivery placeholders are disabled; email-based password resets are also intentionally disabled. Employee resets are available in the admin panel; owner reset is via `npm run reset:owner --prefix backend` with the new password in secure backend environment configuration.

The archive excludes `.env` files, Git history, bundled Windows dependencies, old uploads and nested ZIP files. Copy `backend/.env.example` to `backend/.env` for a fresh setup. If updating an existing installation, keep your already-configured `backend/.env` unchanged. Do not re-use the old CRM's MongoDB or API credentials. Retain the included upstream license and notices; review the AGPL source-sharing obligations for your deployment.
