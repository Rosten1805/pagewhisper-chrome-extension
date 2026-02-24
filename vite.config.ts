import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        {
          src: 'manifest.json',
          dest: '.'
        },
        {
          src: 'icons',
          dest: '.'
        },
        {
          src: 'src/content/contentStyles.css',
          dest: 'content'
        },
        {
          src: 'public/_locales',
          dest: '_locales'
        },
        {
          src: 'public/privacy',
          dest: 'privacy'
        }
      ]
    })
  ],

  // Use relative paths for Chrome extension compatibility
  base: './',

  resolve: {
    alias: {
      '@core': resolve(__dirname, 'src/core'),
      '@ai': resolve(__dirname, 'src/ai'),
      '@flow': resolve(__dirname, 'src/flow'),
      '@adapters': resolve(__dirname, 'src/adapters'),
      '@ui': resolve(__dirname, 'src/ui'),
    },
  },

  build: {
    // Chrome extensions don't support dynamic imports well
    rollupOptions: {
      input: {
        popup: resolve(__dirname, 'src/ui/popup/index.html'),
        options: resolve(__dirname, 'src/ui/options/index.html'),
        content: resolve(__dirname, 'src/content/contentScript.ts'),
        background: resolve(__dirname, 'src/background/serviceWorker.ts'),
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === 'content') return 'content/contentScript.js';
          if (chunkInfo.name === 'background') return 'background/serviceWorker.js';
          return 'assets/[name]-[hash].js';
        },
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
      },
    },
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: process.env.NODE_ENV === 'development' ? 'inline' : false,
    minify: 'terser',
    target: 'es2022',
  },

  // Required for Chrome extension
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV || 'production'),
  },
});
