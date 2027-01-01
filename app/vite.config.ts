import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

/* Someone who opens Launch or Docs directly should not wait for the main file
   before the browser learns which other files that page needs. This writes a
   small script into the page that asks for them at once. */
function pageFiles(): Plugin {
  return {
    name: 'page-files',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return html
        const chunks = Object.values(bundle).filter((c) => c.type === 'chunk')
        const needs = (page: string) => {
          const files = new Set<string>()
          const add = (name: string) => {
            const c = chunks.find((c) => c.fileName === name)
            if (!c || c.isEntry || files.has(name)) return
            files.add(name); c.imports.forEach(add)
          }
          const root = chunks.find((c) => c.moduleIds.some((id) => id.endsWith(`/src/pages/${page}.tsx`)))
          if (root) add(root.fileName)
          return [...files]
        }
        const map = JSON.stringify({ '#/app': needs('Console'), '#/docs': needs('Docs') })
        const code = `(${map})[(location.hash.match(/^#\\/(app|docs)/)||[])[0]]?.forEach(function(f){var l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.fetchPriority='low';l.href='/'+f;document.head.append(l)})`
        return { html, tags: [{ tag: 'script', children: code, injectTo: 'head-prepend' as const }] }
      },
    },
  }
}

/* The site needs JavaScript, so search engines, readers and people who switch it off saw an empty page.
   plain.html holds the same facts as plain text. It goes into the home page for them, and is also a page of its own at /about. */
function plainPage(): Plugin {
  const text = () => readFileSync(new URL('./plain.html', import.meta.url), 'utf8')
  return {
    name: 'plain-page',
    transformIndexHtml: (html) => html.replace('<!--plain-->', () => `<noscript><main class="plain">${text()}</main></noscript>`),
    generateBundle() {
      const shell = readFileSync(new URL('./about.html', import.meta.url), 'utf8')
      this.emitFile({ type: 'asset', fileName: 'about/index.html', source: shell.replace('<!--plain-->', () => text()) })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), pageFiles(), plainPage()],
})
