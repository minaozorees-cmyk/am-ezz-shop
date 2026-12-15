import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// للنشر على GitHub Pages ابنِ بـ: VITE_BASE=/am-ezz-shop/ npm run build
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  build: {
    rollupOptions: {
      // exceljs كبير: ملف مستقل يُحمَّل عند أول «تصدير Excel» فقط
      output: { manualChunks: (id) => (id.includes('node_modules/exceljs') ? 'exceljs' : undefined) },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'عم عز',
        short_name: 'عم عز',
        description: 'نظام إدارة عم عز',
        lang: 'ar',
        dir: 'rtl',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#fff7ed',
        theme_color: '#c2410c',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // لا نُخزّنه مسبقًا (التصدير يحتاج اتصالًا مثل التقارير نفسها) حتى لا يثقل تثبيت التطبيق
        globIgnores: ['**/exceljs-*.js'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // خطوط Google (IBM Plex Sans Arabic / Cairo) تُخزَّن لتعمل بدون إنترنت
        runtimeCaching: [
          {
            urlPattern: /\/storage\/v1\/object\/public\//i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'product-images', expiration: { maxEntries: 200 }, cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'google-fonts-css' },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
})
