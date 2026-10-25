import { cpSync } from 'fs'
import { resolve } from 'path'
import { defineConfig } from 'vite'

// The pages load assets/js/main.js and the vendor scripts as classic
// <script> tags, which Vite leaves in the HTML but doesn't emit. Copy them
// into dist so the built site has them (without main.js the preloader never
// clears).
const copyClassicScripts = {
  name: 'copy-classic-scripts',
  closeBundle() {
    for (const dir of ['assets/js', 'assets/vendor']) {
      cpSync(resolve(__dirname, dir), resolve(__dirname, 'dist', dir), {
        recursive: true,
        filter: (src) => !/\.[a-z0-9]+$/i.test(src) || src.endsWith('.js'),
      })
    }
  },
}

export default defineConfig({
  plugins: [copyClassicScripts],
  server: {
    port: 5176,
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        blog: resolve(__dirname, 'blog.html'),
        blogDetails: resolve(__dirname, 'blog-details.html'),
        policy: resolve(__dirname, 'policy.html'),
        portfolioDetails: resolve(__dirname, 'portfolio-details.html'),
        servicesDetails: resolve(__dirname, 'services-details.html'),
        starterPage: resolve(__dirname, 'starter-page.html'),
      },
    },
  },
})
