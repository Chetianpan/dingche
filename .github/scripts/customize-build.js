import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(process.argv[2] || "upstream");

function patch(path, oldText, newText) {
    const file = resolve(root, path);
    const source = readFileSync(file, "utf8");
    const first = source.indexOf(oldText);
    if (first < 0) throw new Error("Patch anchor not found in " + path);
    if (source.indexOf(oldText, first + oldText.length) >= 0) throw new Error("Patch anchor is not unique in " + path);
    writeFileSync(file, source.slice(0, first) + newText + source.slice(first + oldText.length));
}

const apiUrl = "https://cleanip.io/api/cf-best-ip?region=mix2&count=50&format=txt";

patch("src/common/init.ts", '    cleanIPs: [],', '    cleanIPs: [],\n    cleanIPApiUrl: "' + apiUrl + '",');
patch("src/types/global.d.ts", '        cleanIPs: string[];', '        cleanIPs: string[];\n        cleanIPApiUrl: string;');
patch("src/kv.ts", '            ["cleanIPs"],', '            ["cleanIPs"],\n            ["cleanIPApiUrl"],');
patch("src/kv.ts", '            settings: proxySettings,', '            settings: { ...settings, ...proxySettings },');
patch("src/assets/panel/index.html",
    '                    <div class="form-control">\n                        <label for="VLConfigs">⚙️ Protocols</label>',
    '                    <div class="form-control">\n                        <label for="cleanIPApiUrl">🌐 Clean IP API 地址</label>\n                        <div>\n                            <input type="url" id="cleanIPApiUrl" name="cleanIPApiUrl" placeholder="' + apiUrl + '">\n                        </div>\n                    </div>\n                    <div class="form-control">\n                        <label for="VLConfigs">⚙️ Protocols</label>');

const helper = [
'async function refreshCleanIPs(env: Env): Promise<void> {',
'    const settings = globalThis.settings;',
'    const apiUrl = (settings.cleanIPApiUrl || "").trim();',
'    let apiIPs: string[] = [];',
'    if (apiUrl) {',
'        try {',
'            const parsedUrl = new URL(apiUrl);',
'            if (parsedUrl.protocol !== "https:") throw new Error("Clean IP API must use HTTPS");',
'            const response = await fetch(parsedUrl.toString(), { headers: { accept: "text/plain" }, signal: AbortSignal.timeout(8000) });',
'            if (!response.ok) throw new Error("Clean IP API HTTP " + response.status);',
'            const body = await response.text();',
'            const ipv4 = /^(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)$/;',
'            const ipv6 = /^\\[[0-9a-fA-F:]+\\]$/;',
'            const freshIPs = [...new Set(body.split(/\\r?\\n/).map(value => value.trim()).map(value => value.includes(":") && !value.startsWith("[") ? "[" + value + "]" : value).filter(value => value && !value.startsWith("#") && !value.startsWith("//")).filter(value => ipv4.test(value) || ipv6.test(value)))];',
'            if (!freshIPs.length) throw new Error("Clean IP API returned no valid IP addresses");',
'            apiIPs = freshIPs.slice(0, 50);',
'            await env.kv.put("cleanIPApiCache", JSON.stringify(apiIPs));',
'        } catch (error) {',
'            console.warn("Clean IP API failed; using cached results:", error);',
'            try { const cached = await env.kv.get("cleanIPApiCache", { type: "json" }); if (Array.isArray(cached)) apiIPs = cached; }',
'            catch (cacheError) { console.warn("Clean IP API cache unavailable:", cacheError); }',
'        }',
'    }',
'    settings.cleanIPs = [...new Set([...(settings.cleanIPs || []), ...apiIPs])];',
'}'
].join("\n");

patch("src/common/handlers.ts",
    'export async function handleSubscriptions(request: Request, env: Env): Promise<Response> {',
    helper + '\nexport async function handleSubscriptions(request: Request, env: Env): Promise<Response> {');
patch("src/common/handlers.ts",
    '    await setSettings(request, env);\n    const {\n        globalConfig: { pathName },',
    '    await setSettings(request, env);\n    await refreshCleanIPs(env);\n    const {\n        globalConfig: { pathName },');

const packagePath = resolve(root, "package.json");
const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
pkg.version = "4.1.3";
writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + "\n");
console.log("Applied Clean IP API UI, settings persistence, cache and subscription hooks.");
