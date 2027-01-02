import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";
import stylex from "@stylexjs/unplugin";
import { normalizeBasePath } from "./app/deployment/base";

// 개발 시 /api는 로컬 Grove 서버로 전달한다.
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const apiTarget = env.GROVE_DEV_API ?? "http://127.0.0.1:7740";

export default defineConfig(({ mode, isSsrBuild }) => ({
    base: normalizeBasePath(env.GROVE_WEB_BASE),
    plugins: [
        stylex.vite({ useCSSLayers: true, runtimeInjection: false, classNamePrefix: "g" }),
        ...(mode === "test" ? [] : [reactRouter()]),
    ],
    server: {
        proxy: {
            "/api": { target: apiTarget, changeOrigin: false },
        },
    },
    build: {
        target: "es2022",
        sourcemap: false,
        rollupOptions: {
            output: {
                manualChunks(id) {
                    if (/\/node_modules\/(?:react|react-dom|react-router|scheduler)\//.test(id)) return "react-vendor";
                    // 시작 화면이 함께 받는 묶음에서 다른 모듈을 되부르지 않는 잎 모듈만 떼어 한 파일이 커지지 않게 한다.
                    // SPA 셸만 담는 SSR 빌드에서는 이 모듈들이 비어 빈 chunk가 생기므로 브라우저 묶음에만 적용한다.
                    if (isSsrBuild) return;
                    if (/\/node_modules\/(?:@formatjs|intl-messageformat)\//.test(id)) return "intl";
                    if (/\/app\/design\/grove(?:-soft|-comfort)?\.js$|\/node_modules\/(?:@astryxdesign\/theme-neutral|lucide-react)\//.test(id)) return "themes";
                    // Astryx의 공용 기반만 묶는다. 컴포넌트는 쓰는 화면을 따라 나뉘게 둔다.
                    if (/\/node_modules\/@astryxdesign\/core\/dist\/(?:motion|keyboard|privateAttributes)\//.test(id)) return "astryx-base";
                    if (id.endsWith("/app/api/generated.metadata.ts")) return "api-contract";
                },
            },
        },
    },
    test: {
        include: ["app/**/*.test.{ts,tsx}"],
        environment: "node",
    },
}));
