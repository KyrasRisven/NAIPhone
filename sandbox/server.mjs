import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import esbuild from "esbuild";
import { transpileNaiscript } from "./transpile.mjs";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SANDBOX_DIR = __dirname;
const TEST_IMAGES_DIR = path.join(SANDBOX_DIR, "test-images");
const PORT = Number(process.argv[2] || process.env.PORT || 47322);

const WASM_PATH = path.join(ROOT, "node_modules/@jitl/quickjs-wasmfile-release-sync/dist/emscripten-module.wasm");

const nodeStubPlugin = {
    name: "node-empty-stubs",
    setup(build) {
        build.onResolve({ filter: /^(node:)?(fs|path|module|crypto|url)$/ }, (args) => ({
            path: args.path,
            namespace: "empty-stub"
        }));
        build.onLoad({ filter: /.*/, namespace: "empty-stub" }, () => ({
            contents: "export default {}; export const readFileSync = () => null;",
            loader: "js"
        }));
    }
};

async function bundleEntry(entryFile, isWorker) {
    const res = await esbuild.build({
        entryPoints: [path.join(SANDBOX_DIR, "src", entryFile)],
        bundle: true,
        write: false,
        platform: "browser",
        target: ["es2020"],
        format: "iife",
        sourcemap: "inline",
        plugins: isWorker ? [nodeStubPlugin] : [],
        define: {
            "process.env.NODE_ENV": '"production"'
        }
    });
    return res.outputFiles[0].contents;
}

function resolveSafePath(relPath) {
    const full = path.resolve(ROOT, relPath);
    if (!full.startsWith(ROOT + path.sep)) return null;
    return full;
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch (e) {
                reject(e);
            }
        });
        req.on("error", reject);
    });
}

function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store"
    });
    res.end(body);
}

function mimeTypeForExt(file) {
    const ext = path.extname(file).toLowerCase();
    if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
    if (ext === ".png") return "image/png";
    if (ext === ".webp") return "image/webp";
    if (ext === ".gif") return "image/gif";
    if (ext === ".json") return "application/json; charset=utf-8";
    return "application/octet-stream";
}

function normalizeTestImageAspect(raw) {
    const s = String(raw || "").trim().toLowerCase();
    if (/^(h|wide|widescreen|landscape|16[:/]9|3[:/]2)$/.test(s)) return "widescreen";
    if (/^(v|tall|portrait|vertical|2[:/]3|9[:/]16)$/.test(s)) return "portrait";
    if (/^(s|sq|square|1[:/]1)$/.test(s)) return "square";
    return null;
}

function loadTestImagesManifest() {
    const manifestPath = path.join(TEST_IMAGES_DIR, "manifest.json");
    if (fs.existsSync(manifestPath)) {
        try {
            return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        } catch {}
    }
    const preferred = {};
    if (fs.existsSync(TEST_IMAGES_DIR)) {
        const files = fs.readdirSync(TEST_IMAGES_DIR);
        for (const key of ["widescreen", "square", "portrait"]) {
            const match = files.find((f) => new RegExp(`^${key}\\.(jpe?g|png|webp|gif)$`, "i").test(f));
            if (match) {
                preferred[key] = {
                    file: match,
                    url: `/test-images/${match}`,
                    aspect: key
                };
            }
        }
    }
    return { preferred };
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    const p = url.pathname;

    try {
        if (p === "/") {
            res.writeHead(302, { Location: "/stories" });
            return res.end();
        }
        if (p === "/stories" || p === "/stories/") {
            const html = fs.readFileSync(path.join(SANDBOX_DIR, "index.html"));
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(html);
        }
        if (p === "/styles.css") {
            const css = fs.readFileSync(path.join(SANDBOX_DIR, "styles.css"));
            res.writeHead(200, { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(css);
        }
        if (p === "/client/app.js") {
            const js = await bundleEntry("app.ts", false);
            res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(js);
        }
        if (p === "/client/worker.js") {
            const js = await bundleEntry("worker.ts", true);
            res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(js);
        }
        if (p === "/wasm/emscripten-module.wasm") {
            const wasm = fs.readFileSync(WASM_PATH);
            res.writeHead(200, { "Content-Type": "application/wasm", "Cache-Control": "public, max-age=3600" });
            return res.end(wasm);
        }
        if (p === "/api/scripts") {
            const mainCandidates = [
                { label: "NAIPhone Full (dist)", path: "dist/NAIPhone.full.naiscript" },
                { label: "NAIPhone Slim (dist)", path: "dist/NAIPhone.naiscript" },
                { label: "NAIPhone Lite Full (dist)", path: "dist/NAIPhone-Lite.full.naiscript" },
                { label: "NAIPhone Lite Slim (dist)", path: "dist/NAIPhone-Lite.naiscript" }
            ];
            const mainScripts = [];
            for (const c of mainCandidates) {
                const full = path.join(ROOT, c.path);
                if (fs.existsSync(full)) {
                    mainScripts.push({ ...c, size: fs.statSync(full).size });
                }
            }
            let externalApps = [];
            const appsJson = path.join(ROOT, "apps/apps.json");
            if (fs.existsSync(appsJson)) {
                const cat = JSON.parse(fs.readFileSync(appsJson, "utf8"));
                externalApps = (cat.apps || []).map((a) => ({
                    id: a.id,
                    name: a.name || a.id,
                    version: a.version || "?",
                    file: a.file || "",
                    exists: !!a.file && fs.existsSync(path.join(ROOT, a.file))
                }));
            }
            const packsJson = path.join(ROOT, "apps/packs.json");
            if (fs.existsSync(packsJson)) {
                const pcat = JSON.parse(fs.readFileSync(packsJson, "utf8"));
                for (const p of pcat.packs || []) {
                    externalApps.push({
                        id: p.id,
                        name: `[Pack] ${p.name || p.id}`,
                        version: (p.apps || []).join("+"),
                        file: p.file || "",
                        exists: !!p.file && fs.existsSync(path.join(ROOT, p.file))
                    });
                }
            }
            return sendJson(res, 200, { mainScripts, externalApps });
        }
        if (p === "/api/script") {
            const rel = url.searchParams.get("path") || "";
            const full = resolveSafePath(rel);
            if (!full || !fs.existsSync(full)) {
                return sendJson(res, 404, { error: "Script not found" });
            }
            const raw = fs.readFileSync(full, "utf8");
            const out = transpileNaiscript(raw, path.basename(full));
            return sendJson(res, 200, out);
        }
        if (p === "/api/transpile" && req.method === "POST") {
            const body = await readJsonBody(req);
            const out = transpileNaiscript(String(body.source || ""), String(body.filename || "script.naiscript"));
            return sendJson(res, 200, out);
        }
        if (p === "/api/lorebooks") {
            const files = fs.readdirSync(ROOT).filter((f) => f.endsWith(".lorebook"));
            return sendJson(res, 200, files);
        }
        if (p === "/api/lorebook") {
            const file = path.basename(url.searchParams.get("file") || "");
            const full = path.join(ROOT, file);
            if (!file.endsWith(".lorebook") || !fs.existsSync(full)) {
                return sendJson(res, 404, { error: "Lorebook not found" });
            }
            const raw = fs.readFileSync(full, "utf8");
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(raw);
        }
        if (p === "/api/bridge") {
            const full = path.join(ROOT, "bridge/NAIPhone-bridge.user.js");
            if (!fs.existsSync(full)) {
                return sendJson(res, 404, { error: "Bridge not found" });
            }
            const js = fs.readFileSync(full);
            res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
            return res.end(js);
        }
        if (p === "/api/test-images") {
            return sendJson(res, 200, loadTestImagesManifest());
        }
        if (p.startsWith("/test-images/")) {
            const rel = p.slice("/test-images/".length);
            const base = path.basename(rel);
            if (!base || base !== rel || base.includes("..")) {
                return sendJson(res, 400, { error: "Invalid filename" });
            }
            const full = path.join(TEST_IMAGES_DIR, base);
            if (!full.startsWith(TEST_IMAGES_DIR + path.sep) || !fs.existsSync(full)) {
                return sendJson(res, 404, { error: "Test image not found" });
            }
            const data = fs.readFileSync(full);
            res.writeHead(200, { "Content-Type": mimeTypeForExt(base), "Cache-Control": "public, max-age=3600" });
            return res.end(data);
        }
        if (p === "/api/test-image" || p.startsWith("/api/test-image/")) {
            const rawAspect = p === "/api/test-image"
                ? (url.searchParams.get("aspect") || "")
                : decodeURIComponent(p.slice("/api/test-image/".length));
            const aspect = normalizeTestImageAspect(rawAspect);
            if (!aspect) {
                return sendJson(res, 400, { error: "Invalid aspect (expected widescreen, square, or portrait)" });
            }
            const manifest = loadTestImagesManifest();
            const entry = manifest?.preferred?.[aspect];
            const file = entry?.file ? path.basename(String(entry.file)) : "";
            const full = file ? path.join(TEST_IMAGES_DIR, file) : "";
            if (!file || !full.startsWith(TEST_IMAGES_DIR + path.sep) || !fs.existsSync(full)) {
                return sendJson(res, 404, { error: `No preferred test image for ${aspect}` });
            }
            const data = fs.readFileSync(full);
            res.writeHead(200, { "Content-Type": mimeTypeForExt(file), "Cache-Control": "public, max-age=3600" });
            return res.end(data);
        }

        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
    } catch (e) {
        sendJson(res, 500, { error: e?.stack || e?.message || String(e) });
    }
});

server.listen(PORT, "127.0.0.1", () => {
    console.log(`NAIScript Sandbox listening at http://127.0.0.1:${PORT}/stories`);
});
