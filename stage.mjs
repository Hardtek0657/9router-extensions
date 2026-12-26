import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const [commit, ...flags] = process.argv.slice(2);
const known = ['--test', '--theme', '--components', '--usage', '--quotas', '--slots', '--shell', '--pages', '--routing', '--oauth', '--embeddings', '--production'];
const usage = 'Usage: stage.mjs <commit> [--test] [--theme] [--components] [--usage] [--quotas] [--slots] [--shell] [--pages] [--routing] [--oauth] [--embeddings] [--production]';
assert.match(commit ?? '', /^[a-f0-9]{40}$/, usage);
assert.ok(flags.every(flag => known.includes(flag)) && new Set(flags).size === flags.length, usage);
const test = flags.includes('--test');
const theme = flags.includes('--theme');
const components = flags.includes('--components');
const usageFlag = flags.includes('--usage');
const quotas = flags.includes('--quotas');
const slots = flags.includes('--slots');
const shell = flags.includes('--shell');
const pages = flags.includes('--pages');
const routing = flags.includes('--routing');
const oauth = flags.includes('--oauth');
const embeddings = flags.includes('--embeddings');
const production = flags.includes('--production');
assert.ok(!components || theme, '--components requires --theme');
assert.ok(!usageFlag || (theme && components), '--usage requires --theme and --components');
assert.ok(!quotas || (theme && components), '--quotas requires --theme and --components');
assert.ok(!shell || (components && slots), '--shell requires --components and --slots');
assert.ok(!pages || (shell && usageFlag && quotas), '--pages requires --shell, --usage, and --quotas');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(git('rev-parse', '--verify', `${commit}^{commit}`), commit);
const dir = mkdtempSync(join(tmpdir(), '9router-stage-'));
const extension = name => fileURLToPath(new URL(`./${name}`, import.meta.url));
const patch = extension('update-guard.patch');
const themePatch = extension('slate-console.patch');
const themeCss = extension('slate-console.css');
const componentsPatch = extension('slate-components.patch');
const usageDataPatch = extension('usage-data.patch');
const usageDetailsPatch = extension('usage-details.patch');
const usageUiPatch = extension('usage-ui.patch');
const quotaUtilsPatch = extension('quota-utils.patch');
const quotaPoolPatch = extension('quota-pool.patch');
const quotaTablePatch = extension('quota-table.patch');
const slotsPatch = extension('dashboard-slots.patch');
const shellPatch = extension('slate-shell.patch');
const endpointPatch = extension('slate-endpoint.patch');
const slateProvidersPatch = extension('slate-providers.patch');
const slatePagesPatch = extension('slate-pages.patch');
const slateSharedPatch = extension('slate-shared.patch');
const slateBrandPatch = extension('slate-brand.patch');
const slotSource = extension('DashboardSlot.js');
const cssPath = 'src/app/slate-console.css';
const slotPath = 'src/shared/components/DashboardSlot.js';
console.log('Staging:', dir);
git('worktree', 'add', '--detach', '--quiet', dir, commit);
try {
  const apply = (file, ...options) => git('-C', dir, 'apply', '--index', ...options, file);
  const read = path => readFileSync(join(dir, path), 'utf8');
  const applied = [];
  const stagePatch = (file, verify = () => {}) => {
    apply(file, '--check');
    apply(file);
    verify();
    applied.push(file);
  };
  const copy = (source, path) => {
    copyFileSync(source, join(dir, path), constants.COPYFILE_EXCL);
    git('-C', dir, 'add', '--', path);
    assert.ok(readFileSync(join(dir, path)).equals(readFileSync(source)));
    assert.equal(git('-C', dir, 'diff', '--cached', '--name-only', '--', path), path);
  };
  for (const path of ['package.json', 'cli/package.json']) {
    assert.ok(!Object.hasOwn(JSON.parse(read(path)), 'customBuild'), 'Already customized');
  }
  stagePatch(patch, () => {
    for (const path of ['package.json', 'cli/package.json']) assert.equal(JSON.parse(read(path)).customBuild, true);
    assert.match(read('src/shared/components/Sidebar.js'), /if \(!UPDATER_CONFIG\.updatesEnabled\) return;/);
    assert.match(read('src/app/api/version/update/route.js'), /status: 409/);
    assert.match(read('src/app/api/version/route.js'), /hasUpdate: false, customBuild: true/);
  });
  if (theme) {
    copy(themeCss, cssPath);
    stagePatch(themePatch, () => {
      assert.match(read('src/app/layout.js'), /import "material-symbols\/outlined\.css";\r?\nimport "\.\/slate-console\.css";\r?\n/);
      assert.doesNotMatch(read('src/app/layout.js'), /import "\.\/globals\.css";/);
      assert.match(read(cssPath), /^(?:\uFEFF|\s|\/\*[\s\S]*?\*\/)*@import\s+(['"])\.\/globals\.css\1;/);
    });
  }
  if (components) {
    stagePatch(componentsPatch, () => {
      const modal = read('src/shared/components/Modal.js');
      assert.match(modal, /showTrafficLights = true/);
      assert.match(modal, /import Tooltip from "\.\/Tooltip";/);
      assert.match(modal, /bg-overlay/);
      assert.match(modal, /rounded-brand-lg/);
      const toggle = read('src/shared/components/Toggle.js');
      assert.match(toggle, /aria-checked=\{checked\}/);
      assert.match(toggle, /checked \? "bg-primary" : "bg-surface-3"/);
      const segmented = read('src/shared/components/SegmentedControl.js');
      assert.match(segmented, /value === option\.value/);
      assert.match(segmented, /rounded-brand-sm/);
    });
  }
  if (usageFlag) {
    stagePatch(usageDataPatch, () => {
      const tps = read('open-sse/utils/usageTps.mjs');
      assert.ok(tps.includes('export function calculateOutputTps'));
      const streaming = read('open-sse/handlers/chatCore/streamingHandler.js');
      assert.ok(streaming.includes('outputDurationMs'));
      const detail = read('open-sse/handlers/chatCore/requestDetail.js');
      assert.ok(detail.includes('outputDurationMs'));
      const repo = read('src/lib/db/repos/usageRepo.js');
      assert.ok(repo.includes('function publicKeyId'));
      assert.ok(repo.includes('outputTps: calculateOutputTps'));
      assert.ok(repo.includes('apiKeyKey: apiKeyId'));
    });
    stagePatch(usageDetailsPatch, () => {
      const env = read('.env.example');
      assert.ok(env.includes('# ENABLE_REQUEST_LOGS (deprecated, no longer read).'));
      assert.doesNotMatch(env, /^ENABLE_REQUEST_LOGS=/m);
      const tab = read('src/app/(dashboard)/dashboard/usage/components/RequestDetailsTab.js');
      assert.ok(tab.includes('function DetailMetrics('));
      const route = read('src/app/api/usage/request-details/route.js');
      assert.ok(route.includes('showPayloads'));
      assert.ok(route.includes('{ redacted: true }'));
      const repo = read('src/lib/db/repos/requestDetailsRepo.js');
      assert.ok(repo.includes('settings.enableObservability'));
      assert.ok(!repo.includes('process.env.ENABLE_REQUEST_LOGS'));
    });
    stagePatch(usageUiPatch, () => {
      const stats = read('src/shared/components/UsageStats.js');
      assert.ok(stats.includes('Out TPS'));
      assert.ok(stats.includes('scheduleBreakdownRefresh'));
      assert.ok(stats.includes('return `key:${item.apiKeyKey}`;'));
      const chart = read('src/app/(dashboard)/dashboard/usage/components/UsageChart.js');
      assert.ok(chart.includes('outputTps'));
      assert.ok(chart.includes('refreshKey'));
    });
  }
  if (quotas) {
    stagePatch(quotaUtilsPatch, () => {
      const path = 'src/app/(dashboard)/dashboard/usage/components/ProviderLimits/utils.js';
      const utils = read(path);
      assert.ok(utils.includes('export function buildResetSchedule('));
      assert.ok(utils.includes('export function aggregateQuotaRowsByProvider'));
    });
    stagePatch(quotaPoolPatch, () => {
      const path = 'src/app/(dashboard)/dashboard/usage/components/ProviderLimits/index.js';
      const page = read(path);
      assert.ok(page.includes('fetchPooledQuotas'));
      assert.equal(page.split('aria-label="Pooled quota summary"').length - 1, 1);
    });
    stagePatch(quotaTablePatch, () => {
      const dir = 'src/app/(dashboard)/dashboard/usage/components/ProviderLimits';
      assert.ok(read(`${dir}/QuotaTable.js`).includes('text: "text-success",'));
      assert.ok(read(`${dir}/QuotaProgressBar.js`).includes('text: "text-success",'));
      assert.ok(read(`${dir}/ProviderLimitCard.js`).includes('bg-danger/10 border border-danger/20'));
    });
  }
  if (slots) {
    copy(slotSource, slotPath);
    stagePatch(slotsPatch, () => {
      const sidebar = read('src/shared/components/Sidebar.js');
      assert.ok(sidebar.includes('import DashboardSlot from "./DashboardSlot";'));
      assert.ok(sidebar.includes('<DashboardSlot name="sidebar.navigation" onClose={onClose} />'));
      const header = read('src/shared/components/Header.js');
      assert.ok(header.includes('import DashboardSlot from "@/shared/components/DashboardSlot";'));
      assert.ok(header.includes('<DashboardSlot name="header.actions" />'));
    });
  }
  if (shell) {
    stagePatch(shellPatch, () => {
      const sidebar = read('src/shared/components/Sidebar.js');
      assert.match(sidebar, /if \(!UPDATER_CONFIG\.updatesEnabled\) return;/);
      assert.ok(sidebar.includes('import DashboardSlot from "./DashboardSlot";'));
      assert.ok(sidebar.includes('<DashboardSlot name="sidebar.navigation" onClose={onClose} />'));
      const header = read('src/shared/components/Header.js');
      assert.ok(header.includes('import DashboardSlot from "@/shared/components/DashboardSlot";'));
      assert.ok(header.includes('<DashboardSlot name="header.actions" />'));
      const menu = read('src/shared/components/HeaderMenu.js');
      assert.ok(menu.includes('bg-surface'));
      const layout = read('src/shared/components/layouts/DashboardLayout.js');
      assert.ok(layout.includes('bg-overlay'));
      assert.ok(layout.includes('text-success'));
    });
    stagePatch(endpointPatch, () => {
      const endpointDir = 'src/app/(dashboard)/dashboard/endpoint';
      const endpointPath = `${endpointDir}/EndpointPageClient.js`;
      const endpoint = read(endpointPath);
      assert.ok(endpoint.includes('import DashboardSlot from "@/shared/components/DashboardSlot";'));
      assert.equal(endpoint.split('<DashboardSlot name="endpoint.tools" />').length - 1, 1);
      for (const marker of ['hover:bg-danger/10', 'border-warning/30', 'bg-surface-2', 'from-brand-500', 'text-warning', 'text-success']) {
        assert.ok(endpoint.includes(marker), `Endpoint is missing ${marker}`);
      }
    });
  }
  if (pages) {
    stagePatch(slateProvidersPatch, () => {
      const providers = 'src/app/(dashboard)/dashboard/providers';
      assert.ok(read(`${providers}/[id]/page.js`).includes('hover:bg-primary-hover'));
      assert.ok(read(`${providers}/components/ModelAvailabilityBadge.js`).includes('var(--color-success)'));
      assert.ok(read(`${providers}/page.js`).includes('bg-overlay backdrop-blur-sm'));
      assert.ok(read('src/app/(dashboard)/dashboard/combos/page.js').includes('border-dashed border-border rounded-lg bg-surface-2'));
    });
    stagePatch(slatePagesPatch, () => {
      const usageDir = 'src/app/(dashboard)/dashboard/usage/components';
      assert.ok(read(`${usageDir}/ProviderTopology.js`).includes('topology-router-core border-brand-400 bg-gradient-to-br from-primary/30 via-brand-400/25 to-brand-300/25'));
      assert.ok(read(`${usageDir}/UsageChart.js`).includes('border-border bg-surface-2 p-1 sm:w-auto sm:self-start'));
      assert.ok(read(`${usageDir}/UsageTable.js`).includes('hover:bg-surface-2/50 transition-colors'));
      assert.ok(read('src/app/(dashboard)/dashboard/console-log/ConsoleLogClient.js').includes('LOG: "text-success",'));
    });
    stagePatch(slateSharedPatch, () => {
      assert.ok(read('src/shared/components/Footer.js').includes('border-t border-border bg-bg-alt pt-16 pb-12'));
      assert.ok(read('src/shared/components/ChangelogModal.js').includes('className="absolute inset-0 bg-overlay backdrop-blur-sm"'));
      assert.ok(read('src/shared/components/layouts/AuthLayout.js').includes('bg-warning/20 dark:bg-warning/10'));
      assert.ok(!read('src/shared/constants/index.js').includes('export * from "./colors";'));
      assert.throws(() => read('src/shared/constants/colors.js'), { code: 'ENOENT' });
      assert.ok(read('src/shared/constants/models.js').includes('color: "text-primary"'));
    });
    stagePatch(slateBrandPatch, () => {
      const manifest = read('src/app/manifest.js');
      assert.ok(manifest.includes("background_color: '#0b0f14',"));
      assert.ok(manifest.includes("theme_color: '#0b0f14',"));
      assert.ok(read('src/app/layout.js').includes('themeColor: "#0b0f14",'));
      const landing = read('src/app/landing/page.js');
      assert.ok(landing.includes('import AnimatedBackground from "./components/AnimatedBackground";'));
      assert.ok(landing.includes('bg-bg-alt px-6 py-28'));
      const hero = read('src/app/landing/components/HeroSection.js');
      assert.ok(hero.includes('const ENDPOINT = "http://localhost:20128/v1";'));
      assert.ok(hero.includes('aria-label="Copy endpoint URL"'));
      const login = read('src/app/login/page.js');
      assert.ok(login.includes('htmlFor="password"'));
      assert.ok(login.includes('htmlFor="new-password"'));
      const callback = read('src/app/callback/page.js');
      assert.ok(callback.includes('rounded-brand-lg border border-success/30 bg-success/10 text-success'));
      assert.ok(callback.includes('rounded-brand-lg border border-primary/30 bg-primary/10'));
    });
  }
  if (routing) {
    stagePatch(extension('routing-alias.patch'), () => {
      assert.ok(read('open-sse/services/capacityAdapter.js').includes('resolveProviderAlias(modelStr.slice(0, slash))'));
      assert.ok(read('open-sse/services/combo.js').includes('resolveProviderAlias(m.slice(0, slash))'));
      assert.ok(read('src/app/api/v1/models/route.js').includes('capabilities: getCapabilitiesForModel(providerId, model.id),'));
    });
    stagePatch(extension('routing-openrouter.patch'), () => {
      const chatCore = read('open-sse/handlers/chatCore.js');
      assert.ok(read('open-sse/services/provider.js').includes('export function applyOpenRouterProviderSelection(body, selectedProvider)'));
      assert.ok(chatCore.includes('applyOpenRouterProviderSelection(translatedBody, openrouterProvider)'));
      assert.ok(read('src/sse/handlers/chat.js').includes('openrouterProvider: (chatSettings.openrouterModelProviders || {})[model] || null,'));
      assert.ok(read('src/app/api/settings/route.js').includes('body.openrouterModelProviders = Object.fromEntries'));
      assert.ok(read('src/lib/db/repos/settingsRepo.js').includes('openrouterModelProviders: {},'));
    });
    stagePatch(extension('routing-picker.patch'), () => {
      const page = read('src/app/(dashboard)/dashboard/providers/[id]/page.js');
      assert.ok(page.includes('const saveOpenrouterModelProvider ='));
      assert.ok(page.includes('if (providerId !== "openrouter") return null;'));
      assert.equal(page.split('{renderOpenrouterProviderControl(model.id)}').length - 1, 2);
    });
    stagePatch(extension('routing-translation.patch'), () => {
      assert.ok(read('open-sse/rtk/systemInject.js').includes('body.instructions = curr ?'));
      assert.ok(read('open-sse/translator/concerns/toolCall.js').includes('!nextMsg || !hasToolResults(nextMsg, toolCallIds)'));
      assert.ok(read('open-sse/translator/index.js').includes('fixMissingToolResponses(result);'));
    });
  }
  if (oauth) {
    stagePatch(extension('oauth.patch'), () => {
      const service = read('src/lib/oauth/services/oauth.js');
      assert.ok(service.includes('const redirectUri = `http://127.0.0.1:${port}/callback`;'));
      assert.doesNotMatch(service, /http:\/\/localhost:\$\{port\}\/callback/);
      assert.match(service, /finally \{[\s\S]*?clearInterval\(checkInterval\);[\s\S]*?clearTimeout\(timeout\);[\s\S]*?spinner\.stop\(\);[\s\S]*?close\(\);/);
      assert.ok(service.includes('if (callbackParams.state !== state)'));
      const server = read('src/lib/oauth/utils/server.js');
      assert.equal(server.match(/@media\s*\(prefers-color-scheme:\s*dark\)/g)?.length, 2);
      assert.ok(server.includes('--bg: #0b0f14'));
      assert.ok(server.includes('if (!isLoopbackOrigin(req.headers.origin))'));
      assert.ok(server.includes('const safeMessage = escapeHtml(message);'));
    });
  }
  if (embeddings) {
    stagePatch(extension('embeddings.patch'), () => {
      assert.ok(read('open-sse/config/llmEmbeddings.js').includes('export const LLM_EMBEDDING_MODEL_ID = "9router/embedding";'));
      assert.ok(read('open-sse/handlers/llmEmbeddings.js').includes('export async function handleLLMEmbeddings({ request, body, apiKey, log })'));
      const route = read('src/sse/handlers/embeddings.js');
      assert.ok(route.includes('const llmResult = await handleLLMEmbeddings({ request, body, apiKey, log });'));
      assert.ok(route.includes('if (llmResult) return llmResult.response;'));
      assert.ok(read('src/app/api/v1/models/route.js').includes('const virtualEmbedding = llmEmbeddingModelEntry();'));
      assert.ok(read('src/app/api/v1/models/info/route.js').includes('if (fullId === LLM_EMBEDDING_MODEL_ID)'));
      const env = read('.env.example');
      assert.doesNotMatch(env, /^NINEROUTER_LLM_EMBEDDING_MODEL=/m);
      assert.match(env, /^# NINEROUTER_LLM_EMBEDDING_MODEL=/m);
    });
  }
  if (production) {
    stagePatch(extension('production.patch'), () => {
      const layout = read('src/app/layout.js');
      assert.doesNotMatch(layout, /next\/font\/google/);
      assert.doesNotMatch(layout, /\bInter\b/);
      assert.ok(layout.includes('className="font-sans antialiased"'));
      assert.match(layout, /style=\{\{ "--font-inter": "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" \}\}/);
      assert.ok(!layout.includes('inter.variable'));
      for (const marker of [
        'import { GoogleAnalytics } from "@next/third-parties/google";',
        'import "material-symbols/outlined.css";',
        'import { ThemeProvider } from "@/shared/components/ThemeProvider";',
        'import "@/lib/network/initOutboundProxy";',
        'import "@/shared/services/bootstrap";',
        'initConsoleLogCapture();',
        'export const metadata = {',
        'export const viewport = {',
        'dangerouslySetInnerHTML',
      ]) assert.ok(layout.includes(marker), `Layout is missing ${marker}`);
      assert.match(layout, /import "\.\/(?:globals|slate-console)\.css";/);

      const nextConfig = read('next.config.mjs');
      assert.ok(nextConfig.includes('distDir: process.env.NEXT_DIST_DIR || (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),'));
      assert.ok(nextConfig.includes('output: "standalone",'));
      assert.ok(nextConfig.includes('outputFileTracingRoot: tracingRoot,'));

      const server = read('custom-server.js');
      assert.doesNotMatch(server, /backgroundRefreshStarted|startBackgroundTokenRefreshFromCustomServer|pathToFileURL|startBackgroundTokenRefresh/);
      for (const marker of [
        'const PEER_TOKEN = crypto.randomBytes(24).toString("hex");',
        'process.env.NINEROUTER_PEER_TOKEN = PEER_TOKEN;',
        'const isLoopbackProxy = socketIp === "127.0.0.1" || socketIp === "::1" || socketIp === "::ffff:127.0.0.1";',
        'const ip = isLoopbackProxy && proxyIp ? proxyIp : socketIp;',
        'req.headers["x-9r-real-ip"] = ip;',
        'req.headers["x-9r-peer-token"] = PEER_TOKEN;',
        'delete req.headers["x-forwarded-for"];',
        'delete req.headers["x-9r-real-ip"];',
        'if (require.main === module) {',
      ]) assert.ok(server.includes(marker), `custom-server is missing ${marker}`);
      assert.equal(server.match(/http\.createServer = /g)?.length, 1);
      assert.doesNotMatch(server, /\.once\("listening"/);

      const pkg = JSON.parse(read('package.json'));
      assert.equal(pkg.scripts.build, 'next build --webpack');
      assert.equal(pkg.scripts.postbuild, 'node scripts/copy-standalone-assets.mjs');
      assert.equal(pkg.scripts.start, 'node custom-server.js --port 20127');
      assert.ok(!Object.values(pkg.scripts).some(command => /\b(?:deploy|live)\b/i.test(command)));
      assert.throws(() => read('scripts/build-production.mjs'), { code: 'ENOENT' });
      assert.throws(() => read('scripts/start-standalone.mjs'), { code: 'ENOENT' });
      assert.doesNotMatch(read('.gitignore'), /\.next-build|\.next-dev/);
    });
  }
  if (test) {
    const before = git('-C', dir, 'write-tree');
    for (const file of applied) {
      assert.throws(() => execFileSync('git', ['-C', dir, 'apply', '--index', '--check', file], { stdio: 'ignore' }), { status: 1 });
    }
    assert.equal(git('-C', dir, 'write-tree'), before);
    for (const file of [...applied].reverse()) apply(file, '--reverse');
    const copies = [theme && cssPath, slots && slotPath].filter(Boolean).sort();
    const remaining = git('-C', dir, 'diff', '--cached', '--name-only').split('\n').filter(Boolean).sort();
    assert.deepEqual(remaining, copies);
  }
  console.log('Update guard verified');
  if (theme) console.log('Slate-console theme verified');
  if (components) console.log('Slate components verified');
  if (usageFlag) console.log('Usage data verified');
  if (usageFlag) console.log('Usage details verified');
  if (usageFlag) console.log('Usage UI verified');
  if (quotas) console.log('Quota utilities verified');
  if (quotas) console.log('Quota pool verified');
  if (quotas) console.log('Quota table verified');
  if (slots) console.log('Dashboard slots verified');
  if (shell) console.log('Slate shell verified');
  if (shell) console.log('Slate endpoint verified');
  if (pages) console.log('Slate providers verified');
  if (pages) console.log('Slate pages verified');
  if (pages) console.log('Slate shared verified');
  if (pages) console.log('Slate brand verified');
  if (routing) console.log('Routing alias verified');
  if (routing) console.log('OpenRouter provider pinning verified');
  if (routing) console.log('OpenRouter model picker verified');
  if (routing) console.log('Routing translation verified');
  if (oauth) console.log('OAuth callback verified');
  if (embeddings) console.log('LLM embeddings verified');
  if (production) console.log('Production build glue verified');
} finally {
  if (test) git('worktree', 'remove', '--force', dir);
}
