import { resolve } from 'path';
import { mergeConfig, defineConfig } from 'vite';
import { crx, ManifestV3Export } from '@crxjs/vite-plugin';
import baseConfig, { baseManifest, baseBuildOptions } from './vite.config.base.ts'

const outDir = resolve(import.meta.dirname, 'dist_chrome');

export default mergeConfig(
  baseConfig,
  defineConfig({
    plugins: [
      crx({
        manifest: {
          ...baseManifest,
          background: {
            service_worker: 'src/pages/background/index.ts',
            type: 'module'
          },
          key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAy6DoLW5b+9B5RTbpkvW4onxNTcSYZGQcuEeD51UEWDXA6KDe8PtFcZPnRPNVF/nlP99NbdOLF/DhTAgaZ2BQxp2+ziHqaOb6ZobINktbRGJWSf12cj3P60PLCeP0cOeRvyK65ArFgsTA0Es9V0foPislVrPMKNjLDNugMR/mbDRNUv0XDBAxh5kxhl0J5Cdm2vDoKsGcNsKUEp88nlb9scoKrVMAnFkqLub5suYBaEIlCFy1Rrqcd1h27aiT05uN083YLcKx/53wC5WYLGTl46qcgIhAymmnQ0qPlB5YGGVROBXcCk8/u/Z/ZnGBqb2aJR6UDHitRzDHpgtahfWkgQIDAQAB",
        } as ManifestV3Export,
        browser: 'chrome',
        contentScripts: {
          injectCss: true,
        }
      })
    ],
    build: {
      ...baseBuildOptions,
      outDir
    },
  })
)