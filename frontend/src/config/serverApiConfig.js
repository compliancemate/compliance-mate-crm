// Same-origin routing keeps CRM requests under /crm, in local and production.
const base = (import.meta.env.VITE_FILE_BASE_URL || '/crm/backend/').replace(/\/+$/, '') + '/';
export const BASE_URL = base;
export const FILE_BASE_URL = base;
export const API_BASE_URL = (import.meta.env.VITE_API_URL || base + 'api').replace(/\/+$/, '') + '/';
export const DOWNLOAD_BASE_URL = base + 'download/';
export const WEBSITE_URL = 'https://compliancemate.co.in/';
export const ACCESS_TOKEN_NAME = 'x-auth-token';
