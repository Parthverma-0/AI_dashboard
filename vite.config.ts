/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The code sandbox has an opaque ("null") origin, so the Python runtime needs CORS.
const sandboxCors = { 'Access-Control-Allow-Origin': '*' };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, cors: { origin: '*' }, headers: sandboxCors },
  preview: { port: 4173, cors: { origin: '*' }, headers: sandboxCors },
  test: { include: ['tests/db/**/*.test.ts', 'tests/unit/**/*.test.ts'], testTimeout: 30_000 },
});
