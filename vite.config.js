import process from 'node:process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const VALID_EDITIONS = ['staff', 'parent', 'all'];

function resolveBuildEditionMeta(rawEdition) {
  const clean = String(rawEdition || '').trim().toLowerCase();
  const edition = VALID_EDITIONS.includes(clean) ? clean : 'all';

  const editionMap = {
    staff: {
      id: 'staff',
      name: 'مدرسة كينونيا • الإدارة والخدام',
      shortName: 'كينونيا - الخدام',
      description: 'تطبيق الإدارة والأب الكاهن والخدام لمدرسة كينونيا للشمامسة والألحان — الحضور، الافتقاد، الامتحانات، ومتابعة الخدمة',
      startUrl: '/',
      themeColor: '#1B2A59',
      backgroundColor: '#FAF7F0',
      iconBase: '/editions/staff',
      globIgnores: ['**/editions/parent/**'],
      includeAssets: [
        'editions/staff/logo.png',
        'editions/staff/pwa-192x192.png',
        'editions/staff/pwa-512x512.png',
        'editions/staff/og-image.png',
        'editions/staff/favicon.ico',
        'editions/staff/apple-touch-icon.png'
      ]
    },
    parent: {
      id: 'parent',
      name: 'مدرسة كينونيا • ولي الأمر',
      shortName: 'كينونيا - ولي الأمر',
      description: 'بوابة ولي الأمر لمدرسة كينونيا للشمامسة والألحان — متابعة حضور الأبناء والقداسات ونتائج الامتحانات وإعلانات الكنيسة',
      startUrl: '/',
      themeColor: '#0284C7',
      backgroundColor: '#FAF7F0',
      iconBase: '/editions/parent',
      globIgnores: ['**/editions/staff/**'],
      includeAssets: [
        'editions/parent/logo.png',
        'editions/parent/pwa-192x192.png',
        'editions/parent/pwa-512x512.png',
        'editions/parent/og-image.png',
        'editions/parent/favicon.ico',
        'editions/parent/apple-touch-icon.png'
      ]
    },
    all: {
      id: 'all',
      name: 'مَدْرَسَةُ كِينُونْيَا لِلشَّمَامِسَةِ وَالأَلْحَانِ',
      shortName: 'Ⲕⲟⲓⲛⲱⲛⲓⲁ',
      description: 'منظومة إدارة الخدمة والحضور والافتقاد لمدرسة كينونيا للشمامسة والألحان',
      startUrl: '/',
      themeColor: '#1B2A59',
      backgroundColor: '#FAF7F0',
      iconBase: '',
      globIgnores: [],
      includeAssets: ['logo.png', 'icon.png', 'favicon.ico', 'apple-touch-icon.png']
    }
  };

  return editionMap[edition];
}

function editionHtmlTransformPlugin(meta) {
  return {
    name: 'koinonia-edition-html-branding',
    transformIndexHtml(html) {
      if (!meta || meta.id === 'all') return html;
      const base = meta.iconBase;
      return html
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${meta.name}</title>`)
        .replace(/content="مَدْرَسَةُ كِينُونْيَا لِلشَّمَامِسَةِ وَالأَلْحَانِ"/g, `content="${meta.name}"`)
        .replace(/content="Ⲕⲟⲓⲛⲱⲛⲓⲁ"/g, `content="${meta.shortName}"`)
        .replace(/href="\/logo\.png(\?v=\d+)?"/g, `href="${base}/logo.png?v=3"`)
        .replace(/href="\/pwa-192x192\.png(\?v=\d+)?"/g, `href="${base}/pwa-192x192.png?v=3"`)
        .replace(/href="\/pwa-512x512\.png(\?v=\d+)?"/g, `href="${base}/pwa-512x512.png?v=3"`)
        .replace(/href="\/favicon\.ico(\?v=\d+)?"/g, `href="${base}/favicon.ico?v=3"`)
        .replace(/href="\/apple-touch-icon\.png(\?v=\d+)?"/g, `href="${base}/apple-touch-icon.png?v=3"`)
        .replace(/content="\/pwa-512x512\.png(\?v=\d+)?"/g, `content="${base}/og-image.png?v=3"`)
        .replace(/content="#1B2A59"/g, `content="${meta.themeColor}"`);
    }
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const rawEdition = process.env.VITE_APP_EDITION || env.VITE_APP_EDITION || 'all';
  const editionMeta = resolveBuildEditionMeta(rawEdition);

  return {
    define: {
      'import.meta.env.VITE_APP_EDITION': JSON.stringify(editionMeta.id)
    },
    build: {
      chunkSizeWarningLimit: 1200
    },
    plugins: [
      tailwindcss(),
      react(),
      editionHtmlTransformPlugin(editionMeta),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        includeAssets: editionMeta.includeAssets,
        manifest: {
          name: editionMeta.name,
          short_name: editionMeta.shortName,
          start_url: editionMeta.startUrl,
          description: editionMeta.description,
          theme_color: editionMeta.themeColor,
          background_color: editionMeta.backgroundColor,
          display: 'standalone',
          dir: 'rtl',
          lang: 'ar',
          icons: [
            {
              src: `${editionMeta.iconBase}/pwa-192x192.png?v=3`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: `${editionMeta.iconBase}/pwa-512x512.png?v=3`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            }
          ]
        },
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,jpg,jpeg,woff2}'],
          globIgnores: editionMeta.globIgnores,
          runtimeCaching: [
            {
              // Strictly cache ONLY HTTP 200 Cloudinary responses (NEVER status: 0 opaque failures!)
              urlPattern: /^https:\/\/res\.cloudinary\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'cloudinary-images-v2',
                expiration: {
                  maxEntries: 1000,
                  maxAgeSeconds: 60 * 60 * 24 * 30 // 30 days
                },
                cacheableResponse: {
                  statuses: [200]
                }
              }
            },
            {
              // Cache other remote image CDNs (strictly HTTP 200 only)
              urlPattern: /^https:\/\/(?:firebasestorage\.googleapis\.com|lh3\.googleusercontent\.com|api\.dicebear\.com)/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'remote-images-cache-v2',
                expiration: {
                  maxEntries: 1000,
                  maxAgeSeconds: 90 * 24 * 60 * 60 // 90 days
                },
                cacheableResponse: {
                  statuses: [200]
                }
              }
            },
            {
              // Cache local and static images
              urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp|ico)$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'static-images-cache-v3',
                expiration: {
                  maxEntries: 300,
                  maxAgeSeconds: 60 * 24 * 60 * 60 // 60 days
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            },
            {
              // Cache Google Fonts stylesheets and webfonts
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 365 * 24 * 60 * 60 // 1 year
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            }
          ]
        }
      })
    ]
  };
});
