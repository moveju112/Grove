// 공개 Pages(정적 배포)가 응답에 붙일 헤더를 빌드 산출물의 _headers로 만든다.
// 데몬이 직접 내려주는 CSP(src/web.rs의 csp_for)와 같은 정책이다. 연결 대상만 다르다:
// Pages 화면은 연결 링크가 가리키는 데몬·릴레이 주소로 WebSocket을 연다. 평문 ws는 브라우저가 loopback만 허용한다.
// service worker의 precache 목록에 들어가지 않도록 stamp-sw 뒤에 실행한다.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../build/client/", import.meta.url).pathname;
const html = readFileSync(root + "index.html", "utf8");
const hashes = [...html.matchAll(/<script([^>]*)>(.*?)<\/script>/gs)]
    .filter(([, attrs]) => !attrs.includes("src="))
    .map(([, , body]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`);
const csp = [
    "default-src 'self'", `script-src 'self' ${hashes.join(" ")}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "connect-src 'self' ws: wss:", "media-src 'self' blob:", "worker-src 'self'", "manifest-src 'self'",
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
].join("; ");
const line = `  Content-Security-Policy: ${csp}`;
// Pages는 _headers의 한 줄을 2000자까지만 읽는다.
if (line.length > 2000) throw new Error(`CSP가 Pages 헤더 한 줄 한도를 넘었습니다: ${line.length}자`);
writeFileSync(root + "_headers", `/*\n${line}\n`);
console.log(`pages headers: inline script ${hashes.length}개`);
