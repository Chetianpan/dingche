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
'    let apiPorts: number[] = [];',
'    if (apiUrl) {',
'        try {',
'            const parsedUrl = new URL(apiUrl);',
'            if (parsedUrl.protocol !== "https:") throw new Error("Clean IP API must use HTTPS");',
'            const response = await fetch(parsedUrl.toString(), { headers: { accept: "text/plain" }, signal: AbortSignal.timeout(8000) });',
'            if (!response.ok) throw new Error("Clean IP API HTTP " + response.status);',
'            const body = await response.text();',
'            const ipv4 = /^(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)$/;',
'            const ipv6 = /^\\[[0-9a-fA-F:]+\\]$/;',
'            const parsed = body.split(/\\r?\\n/).map(line => line.split("#", 1)[0].trim()).filter(Boolean).map(value => {',
'                const v4 = value.match(/^((?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)):(\\d{1,5})$/);',
'                if (v4) { const port = Number(v4[2]); if (port > 0 && port <= 65535) apiPorts.push(port); return v4[1]; }',
'                const v6 = value.match(/^(\\[[0-9a-fA-F:]+\\]):(\\d{1,5})$/);',
'                if (v6) { const port = Number(v6[2]); if (port > 0 && port <= 65535) apiPorts.push(port); return v6[1]; }',
'                if (ipv4.test(value)) return value;',
'                if (value.includes(":") && /^[0-9a-fA-F:]+$/.test(value)) return "[" + value + "]";',
'                return "";',
'            }).filter(value => ipv4.test(value) || ipv6.test(value));',
'            const freshIPs = [...new Set(parsed)].slice(0, 50);',
'            if (!freshIPs.length) throw new Error("Clean IP API returned no valid IP addresses");',
'            apiIPs = freshIPs;',
'            apiPorts = [...new Set(apiPorts)];',
'            await env.kv.put("cleanIPApiCache", JSON.stringify({ ips: apiIPs, ports: apiPorts }));',
'        } catch (error) {',
'            console.warn("Clean IP API failed; using cached results:", error);',
'            try {',
'                const cached: any = await env.kv.get("cleanIPApiCache", { type: "json" });',
'                if (Array.isArray(cached)) apiIPs = cached;',
'                else if (cached && Array.isArray(cached.ips)) { apiIPs = cached.ips; apiPorts = Array.isArray(cached.ports) ? cached.ports : []; }',
'            } catch (cacheError) { console.warn("Clean IP API cache unavailable:", cacheError); }',
'        }',
'    }',
'    settings.cleanIPs = [...new Set([...(settings.cleanIPs || []), ...apiIPs])];',
'    if (apiPorts.length) settings.ports = [...new Set([...(settings.ports || []), ...apiPorts])].sort((a, b) => a - b);',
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
