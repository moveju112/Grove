// 데몬이 직접 내려주는 화면 파일의 압축 사본을 만든다(src/web.rs의 /assets). 요청마다 압축하지 않는다.
// 브라우저는 HTTPS·loopback에서만 br을 받으므로 사설망 HTTP용 gzip도 둔다.
// service worker의 버전·precache 목록에 들어가지 않도록 stamp-sw 뒤에 실행한다.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const dir = new URL("../build/client/assets/", import.meta.url).pathname;
const size = { raw: 0, br: 0, gz: 0 };
for (const name of readdirSync(dir).filter((f) => /\.(?:js|css)$/.test(f))) {
    const raw = readFileSync(dir + name);
    // 작은 파일은 줄어드는 양보다 헤더가 크다.
    if (raw.length < 1024) continue;
    const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
    const gz = gzipSync(raw, { level: 9 });
    writeFileSync(`${dir}${name}.br`, br);
    writeFileSync(`${dir}${name}.gz`, gz);
    size.raw += raw.length; size.br += br.length; size.gz += gz.length;
}
const kb = (n) => `${Math.round(n / 1024)}KB`;
console.log(`compressed assets: ${kb(size.raw)} → br ${kb(size.br)}, gzip ${kb(size.gz)}`);
