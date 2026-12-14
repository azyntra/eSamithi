// esamithi.com — the public website (docs/ESAMITHI-WEBSITE-REQUIREMENTS.md).
// Static output; interactive parts are small vanilla scripts in their
// components, so pages ship almost no JavaScript (§10.1, §11.1).
import { defineConfig } from 'astro/config'
import sitemap from '@astrojs/sitemap'

const PLATFORM_URL = process.env.PLATFORM_URL || 'http://127.0.0.1:4000'

export default defineConfig({
  site: 'https://esamithi.com',
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  compressHTML: true,
  integrations: [
    sitemap({
      i18n: { defaultLocale: 'en', locales: { en: 'en-LK', si: 'si-LK' } },
      filter: (page) => !/\/(404|demo\/thanks|demo\/check)\/?$/.test(page)
    })
  ],
  vite: {
    server: {
      // Dev only: in production nginx proxies /api/enquiries to the control plane.
      proxy: { '/api/enquiries': { target: PLATFORM_URL, changeOrigin: true, rewrite: () => '/pa/public/enquiries' } }
    }
  }
})
