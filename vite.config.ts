import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { buildId } from './src/build-id.ts'
import pkg from './package.json' with { type: 'json' }

function revision() {
  const provided = process.env.CF_PAGES_COMMIT_SHA || process.env.GITHUB_SHA
  if (provided) return provided
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    // Source archives may have no Git metadata.
    return undefined
  }
}

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(buildId(pkg.version, revision())) },
  build: {
    // iPad mini 4 runs iPadOS 15. Lower class static blocks in Three.js too.
    target: ['es2021', 'safari15'],
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        flight: fileURLToPath(new URL('./flight/index.html', import.meta.url)),
        diagnostics: fileURLToPath(new URL('./diagnostics/index.html', import.meta.url)),
        hangar: fileURLToPath(new URL('./hangar/index.html', import.meta.url)),
        world: fileURLToPath(new URL('./world/index.html', import.meta.url)),
      },
    },
  },
})
