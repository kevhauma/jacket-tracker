import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds dashboard/ to dashboard/dist, which the private port serves (src/dashboard/server.ts).
export default defineConfig({ root: 'dashboard', plugins: [react()] });
