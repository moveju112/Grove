// 빌드 산출물의 service worker에 버전(자산 hash)과 precache 목록을 넣는다.
// 같은 입력이면 같은 버전 → 불필요한 업데이트 안내가 생기지 않는다.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../build/client/", import.meta.url).pathname;
// SPA 셸을 그리는 서버 빌드가 브라우저 묶음과 내용이 같은 CSS를 다른 이름으로 남긴다. 화면은 쓰지 않으므로 받아 두지 않게 지운다.
const assets = join(root, "assets");
const html = readFileSync(join(root, "index.html"), "utf8");
for (const name of readdirSync(assets).filter((f) => /^server-build-.*\.css$/.test(f))) {
    const used = join(assets, name.replace("server-build-", "root-"));
    if (!html.includes(name) && existsSync(used) && readFileSync(used).equals(readFileSync(join(assets, name)))) rmSync(join(assets, name));
}
// 드문 글자용 글꼴은 1.6MB라 미리 받지 않는다. 그 글자가 나올 때 네트워크나 HTTP cache에서 받는다.
const RARE_FONTS = /^\/fonts\/grove-sans-(?:hangul|other)\.woff2$/;
const files = [];
const walk = (d) => {
    for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(p);
    }
};
walk(root);
const urls = files
    .map((p) => "/" + relative(root, p).split("\\").join("/"))
    .filter((u) => u !== "/sw.js" && !u.endsWith(".map") && !RARE_FONTS.test(u))
    .map((u) => (u === "/index.html" ? "/" : u))
    .sort();
const h = createHash("sha256");
for (const p of files.filter((f) => !f.endsWith("sw.js")).sort()) {
    h.update(relative(root, p));
    h.update(readFileSync(p));
}
const version = h.digest("hex").slice(0, 16);
const swPath = join(root, "sw.js");
const sw = readFileSync(swPath, "utf8").replace("__GROVE_BUILD__", version);
writeFileSync(swPath, `self.__GROVE_ASSETS__ = ${JSON.stringify(urls)};\n` + sw);
console.log(`sw version ${version}, ${urls.length} assets`);
