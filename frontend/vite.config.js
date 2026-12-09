import path from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode}) => {
 const env = loadEnv(mode, process.cwd(), '');
 const target = env.CRM_DEV_PROXY || 'http://127.0.0.1:8888';
 const proxy = Object.fromEntries(['api','lead','download','public','webhooks','health'].map(p => [`/crm/backend/${p}`, { target, changeOrigin: true }]));
 return { base: '/crm/', plugins: [react()], resolve: { alias: { '@': path.resolve(__dirname,'src') } }, server: { port:3000, proxy } };
});
