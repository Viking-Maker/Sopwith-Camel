// Vite builds the assets. The Cloudflare CLI deploys dist/ as a static Worker.
export default {
  worker: {
    name: 'sopwith-camel',
    compatibilityDate: '2026-12-17',
    workersDev: true,
  },
}
