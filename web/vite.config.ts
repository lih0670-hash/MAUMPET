import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
const native = process.env.MAUMPET_NATIVE === '1'

// PWA: 폰 홈 화면에 추가하면 앱처럼 열린다.
// 서비스명이 확정되면 manifest의 name/short_name과 src/copy.ts를 같이 바꾼다.
export default defineConfig({
  build: { outDir: native ? 'dist-android' : 'dist' },
  plugins: [
    react(),
    tailwindcss(),
    ...native ? [] : [VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // AppUpdateNotice owns registration and the reload notice.
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        navigateFallbackDenylist: [/^\/demo(?:\/|\?|$)/],
      },
      includeAssets: ['icon.svg'],
      manifest: {
        name: '마음펫',
        short_name: '마음펫',
        description: '상담과 상담 사이, 하루 1~2분 마음 돌봄',
        lang: 'ko',
        start_url: '/',
        display: 'standalone',
        background_color: '#fbf8f1',
        theme_color: '#7aa874',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
    })],
  ],
})
