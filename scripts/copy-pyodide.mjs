// Self-hosts the Python runtime so classes do not depend on a third-party CDN.
import { copyFileSync, mkdirSync } from 'node:fs';

const files = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
mkdirSync('public/pyodide', { recursive: true });
for (const f of files) copyFileSync(`node_modules/pyodide/${f}`, `public/pyodide/${f}`);
