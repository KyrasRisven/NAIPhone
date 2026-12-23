// Runs all existing NAIPhone & external-app test suites unmodified under simulated mobile profiles.
// Usage: node sandbox/run-mobile-tests.mjs
import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PRELOAD = "./sandbox/mobile-node-preload.mjs";

const PROFILES = ["ios-safari", "android-chrome", "android-firefox"];
const SUITES = [
    { name: "sandbox/test-smoke.mjs", file: "sandbox/test-smoke.mjs", sandbox: true },
    { name: "apps/tether/tether-sandbox-test.mjs", file: "apps/tether/tether-sandbox-test.mjs", sandbox: true },
    { name: "apps/pulse/pulse-headless-test.mjs", file: "apps/pulse/pulse-headless-test.mjs", sandbox: false },
    { name: "apps/vibes/vibes-headless-test.mjs", file: "apps/vibes/vibes-headless-test.mjs", sandbox: false },
    { name: "apps/tether/tether-headless-test.mjs", file: "apps/tether/tether-headless-test.mjs", sandbox: false }
];

function runSuite(suite, profile, auditOnly) {
    const start = Date.now();
    const res = spawnSync(process.execPath, ["--import", PRELOAD, suite.file], {
        cwd: ROOT,
        encoding: "utf8",
        timeout: 120000,
        env: {
            ...process.env,
            NAI_SANDBOX_MOBILE: "1",
            NAI_SANDBOX_PROFILE: profile,
            NAI_SANDBOX_MOBILE_AUDIT: auditOnly ? "1" : "0"
        }
    });
    const ms = Date.now() - start;
    return {
        suite: suite.name,
        profile,
        auditOnly,
        status: res.status,
        ms,
        stdout: String(res.stdout || ""),
        stderr: String(res.stderr || ""),
        error: res.error ? res.error.message : ""
    };
}

function summarizeFailure(r) {
    const combined = (r.stderr + "\n" + r.stdout).trim();
    const lines = combined.split(/\r?\n/).filter(Boolean);
    const hits = lines.filter((l) =>
        /FAILED|Error:|Assertion failed|out of memory|stack overflow|mobile:|ASSERTION/i.test(l)
    );
    return (hits.length ? hits : lines.slice(-10)).slice(0, 12).join("\n  ");
}

console.log("=== PASS 1: Strict mobile enforcement (mobile UI issues fail validation) ===\n");
const strictResults = [];
for (const profile of PROFILES) {
    console.log(`--- Profile: ${profile} ---`);
    for (const suite of SUITES) {
        const r = runSuite(suite, profile, false);
        strictResults.push(r);
        const tag = r.status === 0 ? "PASS" : `FAIL (exit ${r.status})`;
        console.log(`  [${tag}] ${suite.name} (${r.ms} ms)`);
        if (r.status !== 0) {
            console.log(`  ${summarizeFailure(r)}`);
        }
    }
    console.log("");
}

console.log("=== PASS 2: Audit-only on sandbox suites (collect runtime/memory/stack issues) ===\n");
const auditResults = [];
for (const profile of PROFILES) {
    console.log(`--- Profile: ${profile} (audit) ---`);
    for (const suite of SUITES.filter((s) => s.sandbox)) {
        const r = runSuite(suite, profile, true);
        auditResults.push(r);
        const tag = r.status === 0 ? "PASS" : `FAIL (exit ${r.status})`;
        console.log(`  [${tag}] ${suite.name} (${r.ms} ms)`);
        if (r.status !== 0) {
            console.log(`  ${summarizeFailure(r)}`);
        }
    }
    console.log("");
}

const failedStrict = strictResults.filter((r) => r.status !== 0).length;
console.log(`Summary: ${strictResults.length - failedStrict}/${strictResults.length} strict runs passed, ${failedStrict} failed.`);
if (failedStrict > 0) process.exit(1);
