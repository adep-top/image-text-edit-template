/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare module '@adep/cli/vite' {
  import type { Plugin } from 'vite'
  const adepPlugin: () => Plugin
  export default adepPlugin
}
