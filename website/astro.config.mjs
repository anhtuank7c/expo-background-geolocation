// @ts-check
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';

const repo = 'https://github.com/anhtuank7c/expo-background-geolocation';
const url = 'https://anhtuank7c.github.io/expo-background-geolocation/';
const npm = 'https://www.npmjs.com/package/expo-background-geolocation';

/** Share image, sitemap, and what the package is (schema.org) for search and link previews. */
const head = [
  { tag: 'meta', attrs: { property: 'og:image', content: `${url}og.png` } },
  { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
  { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
  { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
  { tag: 'meta', attrs: { name: 'twitter:image', content: `${url}og.png` } },
  {
    tag: 'meta',
    attrs: {
      name: 'keywords',
      content:
        'expo background location, react native background geolocation, expo modules, foreground service location, geofencing, motion stop detection, CLLocationUpdate liveUpdates, FusedLocationProvider',
    },
  },
  { tag: 'link', attrs: { rel: 'sitemap', href: '/expo-background-geolocation/sitemap-index.xml' } },
  {
    tag: 'script',
    attrs: { type: 'application/ld+json' },
    content: JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareSourceCode',
      name: 'expo-background-geolocation',
      description:
        'Battery-conscious background location tracking for Expo, built on Expo Modules over open platform APIs (FusedLocationProvider and CoreLocation). MIT, no proprietary binary dependency.',
      url,
      codeRepository: repo,
      programmingLanguage: ['TypeScript', 'Kotlin', 'Swift'],
      runtimePlatform: ['React Native', 'Expo', 'iOS', 'Android'],
      license: 'https://opensource.org/licenses/MIT',
      author: { '@type': 'Person', name: 'Tuan Nguyen', url: 'https://github.com/anhtuank7c' },
      sameAs: [repo, npm],
    }),
  },
];

export default defineConfig({
  site: 'https://anhtuank7c.github.io',
  base: '/expo-background-geolocation',
  integrations: [
    starlight({
      title: 'Background Geolocation',
      description:
        'Battery-conscious background location tracking for Expo, on open platform APIs. Motion-based stop detection, geofencing, a durable queue and a route simulator. MIT, no proprietary SDK.',
      logo: { src: './src/assets/logo.svg', alt: 'Background Geolocation' },
      favicon: '/favicon.svg',
      head,
      social: [
        { icon: 'github', label: 'GitHub', href: repo },
        { icon: 'npm', label: 'npm', href: npm },
      ],
      editLink: { baseUrl: `${repo}/edit/main/website/` },
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        vi: { label: 'Tiếng Việt', lang: 'vi' },
      },
      customCss: ['./src/styles/custom.css'],
      sidebar: [
        {
          label: 'Start here',
          translations: { vi: 'Bắt đầu' },
          items: [{ slug: 'getting-started' }, { slug: 'usage' }],
        },
        {
          label: 'Guides',
          translations: { vi: 'Hướng dẫn' },
          items: [
            { slug: 'guides/simulation' },
            { slug: 'guides/reliability' },
            { slug: 'guides/platform-compliance' },
            { slug: 'guides/architecture' },
          ],
        },
        {
          label: 'Reference',
          translations: { vi: 'Tham khảo' },
          items: [{ slug: 'reference/api' }, { slug: 'reference/status' }, { slug: 'roadmap' }],
        },
        {
          label: 'More from the author',
          translations: { vi: 'Cùng tác giả' },
          items: [
            {
              label: 'expo-morph-menu: a morphing FAB for expo-router',
              translations: { vi: 'expo-morph-menu: nút FAB biến hình cho expo-router' },
              link: 'https://anhtuank7c.github.io/expo-morph-menu/',
            },
            {
              label: 'expo-morph-carousel: a liquid carousel with Skia',
              translations: { vi: 'expo-morph-carousel: carousel hiệu ứng liquid với Skia' },
              link: 'https://anhtuank7c.github.io/expo-morph-carousel/',
            },
            {
              label: 'expo-stt: speech-to-text, same on every platform',
              translations: { vi: 'expo-stt: speech-to-text, giống nhau trên mọi nền tảng' },
              link: 'https://anhtuank7c.github.io/expo-stt/',
            },
            {
              label: 'expo-pdf-reader: a fast PDF reader on PDFium',
              translations: { vi: 'expo-pdf-reader: trình đọc PDF nhanh trên PDFium' },
              link: 'https://github.com/anhtuank7c/expo-pdf-reader',
            },
          ],
        },
      ],
    }),
  ],
});
