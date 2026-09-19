import { resolve } from 'path'
import { defineConfig } from 'vite'

export default defineConfig({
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
