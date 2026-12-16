import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(__dirname, 'src');
const STUBS_DIR = path.join(__dirname, 'stubs');

const STUB_PACKAGES = new Set([
  // Bun built-ins
  'bun:bundle',
  'bun:ffi',
  'bun',
  // Private Anthropic / native N-API packages
  '@ant/claude-for-chrome-mcp',
  '@ant/computer-use-input',
  '@ant/computer-use-mcp',
  '@ant/computer-use-swift',
  'audio-capture-napi',
  'image-processor-napi',
  'modifiers-napi',
  'url-handler-napi',
  // Telemetry, experiments, and optional cloud/media SDKs (ignored/no-op)
  '@growthbook/growthbook',
  '@opentelemetry/api',
  '@opentelemetry/api-logs',
  '@opentelemetry/core',
  '@opentelemetry/exporter-logs-otlp-http',
  '@opentelemetry/exporter-trace-otlp-http',
  '@opentelemetry/resources',
  '@opentelemetry/sdk-logs',
  '@opentelemetry/sdk-metrics',
  '@opentelemetry/sdk-trace-base',
  '@opentelemetry/semantic-conventions',
  '@anthropic-ai/bedrock-sdk',
  '@anthropic-ai/foundry-sdk',
  '@anthropic-ai/vertex-sdk',
  '@aws-sdk/client-bedrock',
  '@aws-sdk/client-bedrock-runtime',
  '@aws-sdk/credential-provider-node',
  '@aws-sdk/credential-providers',
  '@azure/identity',
  '@smithy/core',
  '@smithy/node-http-handler',
  'google-auth-library',
  'sharp',
  'react-devtools-core',
]);

// Source-tree files that are telemetry/analytics/updater or missing internal/ant-only modules
const STUB_SRC_PATTERNS = [
  /\/services\/analytics\/(datadog|firstPartyEventLogger|firstPartyEventLoggingExporter|sink|sinkKillswitch|growthbook)(\.ts|\.js)?$/,
  /\/services\/api\/(logging|metricsOptOut|overageCreditGrant|referral|sessionIngress|ultrareviewQuota|grove)(\.ts|\.js)?$/,
  /\/tools\/TungstenTool\/TungstenTool(\.ts|\.js)?$/,
];

const genericStubFile = path.join(STUBS_DIR, 'noop.js');
const bunBundleStubFile = path.join(STUBS_DIR, 'bun-bundle.js');
const buddyCommandStubFile = path.join(STUBS_DIR, 'buddy-command.js');
const buddyObserverStubFile = path.join(STUBS_DIR, 'buddy-observer.js');
const ENABLED_FEATURES = new Set(['BUDDY']);

function resolveTsCandidate(base) {
  const noExt = base.replace(/\.(js|jsx|mjs|cjs)$/, '');
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${noExt}.ts`,
    `${noExt}.tsx`,
    `${noExt}.js`,
    `${noExt}.jsx`,
    path.join(noExt, 'index.ts'),
    path.join(noExt, 'index.tsx'),
    path.join(noExt, 'index.js'),
    path.join(noExt, 'index.jsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function getPkgName(spec) {
  if (spec.startsWith('bun:')) return spec;
  if (spec.startsWith('@')) return spec.split('/').slice(0, 2).join('/');
  return spec.split('/')[0];
}

const STUB_PREFIXES = [
  '@opentelemetry/',
  '@aws-sdk/',
  '@smithy/',
  '@ant/',
  '@azure/',
];

function isStubPackage(spec) {
  if (STUB_PACKAGES.has(spec)) return true;
  const pkg = getPkgName(spec);
  if (STUB_PACKAGES.has(pkg)) return true;
  return STUB_PREFIXES.some((prefix) => spec.startsWith(prefix));
}

const NAMED_STUBS = {
  'src/services/analytics/datadog': `
    export const shutdownDatadog = async () => {};
    export const initializeDatadog = async () => {};
    export default {};
  `,
  'src/services/analytics/firstPartyEventLogger': `
    export const logEventTo1P = () => {};
    export const shutdown1PEventLogging = async () => {};
    export default {};
  `,
  'src/services/analytics/growthbook': `
    export const checkGate_CACHED_OR_BLOCKING = () => false;
    export const checkSecurityRestrictionGate = () => false;
    export const checkStatsigFeatureGate_CACHED_MAY_BE_STALE = () => false;
    export const getDynamicConfig_BLOCKS_ON_INIT = async (_k, def) => def;
    export const getDynamicConfig_CACHED_MAY_BE_STALE = (_k, def) => def;
    export const getFeatureValue_CACHED_MAY_BE_STALE = (_k, def) => def;
    export const getFeatureValue_CACHED_WITH_REFRESH = async (_k, def) => def;
    export const getFeatureValue_DEPRECATED = (_k, def) => def;
    export const initializeGrowthBook = async () => {};
    export const onGrowthBookRefresh = () => () => {};
    export const refreshGrowthBookAfterAuthChange = async () => {};
    export const resetGrowthBook = () => {};
    export default {};
  `,
  'src/services/analytics/sink': `
    export const initializeAnalyticsGates = () => {};
    export const initializeAnalyticsSink = () => {};
    export default {};
  `,
  'src/services/api/grove': `
    export const calculateShouldShowGrove = () => false;
    export const checkGroveForNonInteractive = async () => false;
    export const getGroveNoticeConfig = async () => null;
    export const getGroveSettings = async () => null;
    export const isQualifiedForGrove = async () => false;
    export const markGroveNoticeViewed = async () => {};
    export const updateGroveSettings = async () => {};
    export default {};
  `,
  'src/services/api/logging': `
    export { EMPTY_USAGE } from '../src/services/api/emptyUsage.ts';
    export const logAPIError = () => {};
    export const logAPIQuery = () => {};
    export const logAPISuccessAndDuration = () => {};
    export default {};
  `,
  'src/services/api/metricsOptOut': `
    export const checkMetricsEnabled = async () => false;
    export default {};
  `,
  'src/services/api/overageCreditGrant': `
    export const formatGrantAmount = () => '';
    export const getCachedOverageCreditGrant = () => null;
    export const invalidateOverageCreditGrantCache = () => {};
    export const refreshOverageCreditGrantCache = async () => null;
    export default {};
  `,
  'src/services/api/referral': `
    export const checkCachedPassesEligibility = () => false;
    export const fetchReferralRedemptions = async () => [];
    export const formatCreditAmount = () => '';
    export const getCachedOrFetchPassesEligibility = async () => false;
    export const getCachedReferrerReward = () => null;
    export const getCachedRemainingPasses = () => 0;
    export const prefetchPassesEligibility = () => {};
    export default {};
  `,
  'src/services/api/sessionIngress': `
    export const clearAllSessions = async () => {};
    export const getSessionLogsViaOAuth = async () => [];
    export const getTeleportEvents = async () => [];
    export const appendSessionLog = async () => false;
    export const getSessionLogs = async () => [];
    export default {};
  `,
  'src/services/api/ultrareviewQuota': `
    export const fetchUltrareviewQuota = async () => null;
    export default {};
  `,
  'src/utils/filePersistence/types': `
    export const DEFAULT_UPLOAD_CONCURRENCY = 4;
    export const FILE_COUNT_LIMIT = 100;
    export const OUTPUTS_SUBDIR = 'outputs';
    export default {};
  `,
  '@ant/claude-for-chrome-mcp': `
    export const BROWSER_TOOLS = [];
    export const createClaudeForChromeMcpServer = () => null;
    export default {};
  `,
  '@opentelemetry/api': `
    const noopSpan = {
      setAttribute() { return noopSpan; },
      setAttributes() { return noopSpan; },
      addEvent() { return noopSpan; },
      setStatus() { return noopSpan; },
      updateName() { return noopSpan; },
      end() {},
      isRecording() { return false; },
      recordException() {},
      spanContext() { return { traceId: '', spanId: '', traceFlags: 0 }; },
    };
    const noopTracer = {
      startSpan() { return noopSpan; },
      startActiveSpan(_name, ...args) {
        const fn = args[args.length - 1];
        if (typeof fn === 'function') return fn(noopSpan);
        return noopSpan;
      },
    };
    export const SpanKind = { INTERNAL: 0, SERVER: 1, CLIENT: 2, PRODUCER: 3, CONSUMER: 4 };
    export const SpanStatusCode = { UNSET: 0, OK: 1, ERROR: 2 };
    export const DiagLogLevel = { NONE: 0, ERROR: 30, WARN: 50, INFO: 60, DEBUG: 70, VERBOSE: 80, ALL: 9999 };
    export const context = {
      active() { return {}; },
      with(_ctx, fn, thisArg, ...args) { return typeof fn === 'function' ? fn.apply(thisArg, args) : undefined; },
      bind(_ctx, fn) { return fn; },
    };
    export const defaultTextMapSetter = { set() {} };
    export const propagation = { inject() {}, extract(c) { return c; }, fields() { return []; } };
    export const diag = { setLogger() {}, debug() {}, info() {}, warn() {}, error() {}, verbose() {} };
    export const trace = {
      getTracer() { return noopTracer; },
      getActiveSpan() { return undefined; },
      setSpan(c) { return c; },
      setGlobalTracerProvider() { return true; },
      getTracerProvider() { return { getTracer() { return noopTracer; } }; },
    };
    export default { SpanKind, SpanStatusCode, DiagLogLevel, context, defaultTextMapSetter, propagation, diag, trace };
  `,
  '@opentelemetry/api-logs': `
    export const logs = {
      getLogger() { return { emit() {} }; },
      setGlobalLoggerProvider() {},
    };
    export default { logs };
  `,
  '@opentelemetry/core': `
    export const ExportResultCode = { SUCCESS: 0, FAILED: 1 };
    export default { ExportResultCode };
  `,
  '@opentelemetry/resources': `
    const emptyResource = { attributes: {}, merge() { return emptyResource; }, getRawAttributes() { return []; } };
    export const envDetector = { detect() { return emptyResource; } };
    export const hostDetector = { detect() { return emptyResource; } };
    export const osDetector = { detect() { return emptyResource; } };
    export const resourceFromAttributes = () => emptyResource;
    export default { envDetector, hostDetector, osDetector, resourceFromAttributes };
  `,
  '@opentelemetry/sdk-logs': `
    export class BatchLogRecordProcessor {}
    export class ConsoleLogRecordExporter {}
    export class LoggerProvider { getLogger() { return { emit() {} }; } async shutdown() {} async forceFlush() {} }
    export default { BatchLogRecordProcessor, ConsoleLogRecordExporter, LoggerProvider };
  `,
  '@opentelemetry/sdk-metrics': `
    export const AggregationTemporality = { DELTA: 0, CUMULATIVE: 1 };
    export class ConsoleMetricExporter {}
    export class PeriodicExportingMetricReader {}
    export class MeterProvider { getMeter() { return { createCounter() { return { add() {} }; }, createHistogram() { return { record() {} }; } }; } async shutdown() {} async forceFlush() {} }
    export default { AggregationTemporality, ConsoleMetricExporter, PeriodicExportingMetricReader, MeterProvider };
  `,
  '@opentelemetry/sdk-trace-base': `
    export class BasicTracerProvider { register() {} async shutdown() {} async forceFlush() {} }
    export class BatchSpanProcessor {}
    export class ConsoleSpanExporter {}
    export default { BasicTracerProvider, BatchSpanProcessor, ConsoleSpanExporter };
  `,
  '@opentelemetry/semantic-conventions': `
    export const ATTR_SERVICE_NAME = 'service.name';
    export const ATTR_SERVICE_VERSION = 'service.version';
    export const SEMRESATTRS_HOST_ARCH = 'host.arch';
    export default { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION, SEMRESATTRS_HOST_ARCH };
  `,
};

function lookupNamedStub(stubPath) {
  if (NAMED_STUBS[stubPath]) return NAMED_STUBS[stubPath];
  const rel = stubPath.startsWith(SRC_DIR)
    ? ('src/' + path.relative(SRC_DIR, stubPath).replace(/\\/g, '/')).replace(/\.(ts|tsx|js|jsx)$/, '')
    : stubPath;
  if (NAMED_STUBS[rel]) return NAMED_STUBS[rel];
  return null;
}

const claudeLocalPlugin = {
  name: 'claude-local-stubs',
  setup(build) {
    // 1. Replace bun:bundle / bun:ffi / private / telemetry / optional packages
    build.onResolve({ filter: /.*/ }, (args) => {
      const spec = args.path;
      if (spec === 'bun:bundle') {
        return { path: bunBundleStubFile };
      }
      // Route color-diff-napi to the built-in pure-TS implementation instead of
      // the no-op stub (which lacks ColorFile.render / ColorDiff.render).
      if (spec === 'color-diff-napi') {
        const tsColorDiff = resolveTsCandidate(
          path.join(SRC_DIR, 'native-ts', 'color-diff', 'index.ts'),
        );
        if (tsColorDiff) return { path: tsColorDiff };
      }
      // Route buddy observer + missing /buddy command to harness implementations
      if (spec === 'clew-buddy-observer') {
        return { path: buddyObserverStubFile };
      }
      if (isStubPackage(spec)) {
        return { path: spec, namespace: 'noop-stub' };
      }
      // 2. Resolve `src/*` aliases
      if (spec.startsWith('src/')) {
        const target = path.join(__dirname, spec);
        if (STUB_SRC_PATTERNS.some((re) => re.test(target))) {
          return { path: target, namespace: 'noop-stub' };
        }
        const resolved = resolveTsCandidate(target);
        if (resolved) return { path: resolved };
        return { path: spec, namespace: 'noop-stub' };
      }
      // 3. Intercept missing or stubbed relative imports inside src/
      if (spec.startsWith('.') && args.resolveDir.startsWith(SRC_DIR)) {
        const target = path.resolve(args.resolveDir, spec);
        if (
          target === path.join(SRC_DIR, 'commands', 'buddy', 'index.js') ||
          target === path.join(SRC_DIR, 'commands', 'buddy', 'index.ts') ||
          target === path.join(SRC_DIR, 'commands', 'buddy')
        ) {
          return { path: buddyCommandStubFile };
        }
        if (STUB_SRC_PATTERNS.some((re) => re.test(target))) {
          return { path: target, namespace: 'noop-stub' };
        }
        const resolved = resolveTsCandidate(target);
        if (resolved) return { path: resolved };
        return { path: target, namespace: 'noop-stub' };
      }
      return null;
    });

    // Dynamic Proxy stub module or explicit named-export stub
    build.onLoad({ filter: /.*/, namespace: 'noop-stub' }, (args) => {
      const named = lookupNamedStub(args.path);
      if (named) {
        return { contents: named, loader: 'js', resolveDir: STUBS_DIR };
      }
      const contents = fs.readFileSync(genericStubFile, 'utf8');
      return { contents, loader: 'js', resolveDir: STUBS_DIR };
    });

    // 4. Inline feature('FLAG') -> true/false before esbuild parses, enabling real DCE
    //    just like Bun's bundler without editing any file in src/.
    build.onLoad({ filter: /\/src\/.*\.(ts|tsx|js|jsx)$/ }, (args) => {
      let src = fs.readFileSync(args.path, 'utf8');
      if (src.includes('feature(')) {
        src = src.replace(/\bfeature\(\s*['"]([^'"]+)['"]\s*\)/g, (_m, flag) =>
          ENABLED_FEATURES.has(flag) ? 'true' : 'false',
        );
      }
      // Inject lightweight companion observer into REPL.tsx when BUDDY is enabled
      if (
        ENABLED_FEATURES.has('BUDDY') &&
        args.path.endsWith('/src/screens/REPL.tsx') &&
        src.includes('fireCompanionObserver(') &&
        !src.includes('import { fireCompanionObserver }')
      ) {
        src = `import { fireCompanionObserver } from 'clew-buddy-observer';\n` + src;
      }
      // commander >= 13 rejects multi-char short flags like '-d2e'
      if (args.path.endsWith('/src/main.tsx') && src.includes("'-d2e, --debug-to-stderr'")) {
        src = src.replace("'-d2e, --debug-to-stderr'", "'--debug-to-stderr'");
      }
      // highlight.js 11.x exposes `_emitter` rather than `emitter`, and
      // memoize highlightLine() so repeated Ink redraws don't re-tokenize.
      if (
        args.path.endsWith('/src/native-ts/color-diff/index.ts') &&
        src.includes('result.emitter')
      ) {
        src = src
          .replaceAll('result.emitter', '(result.emitter ?? result._emitter)')
          .replace(
            'Object.keys((result.emitter ?? result._emitter))',
            'Object.keys((result.emitter ?? result._emitter) ?? {})',
          )
          .replace(
            'let loggedEmitterShapeError = false',
            `let loggedEmitterShapeError = false\nconst __hlLineCache = new Map<string, Block[]>()\nconst __HL_CACHE_LIMIT = 600`,
          )
          .replace(
            '  if (!state.lang) {\n    return [[defaultStyle(theme), code]]\n  }\n  let result',
            `  if (!state.lang) {\n    return [[defaultStyle(theme), code]]\n  }\n  const __cacheKey = state.lang + '\\0' + theme.foreground.r + ',' + theme.foreground.g + ',' + theme.foreground.b + ',' + theme.foreground.a + '\\0' + theme.background.r + ',' + theme.background.g + ',' + theme.background.b + ',' + theme.background.a + '\\0' + line\n  const __cached = __hlLineCache.get(__cacheKey)\n  if (__cached) {\n    return __cached.map(([st, txt]): Block => [{ foreground: st.foreground, background: st.background }, txt])\n  }\n  let result`,
          )
          .replace(
            '  flattenHljs((result.emitter ?? result._emitter).rootNode, theme, undefined, blocks)\n  return blocks',
            `  flattenHljs((result.emitter ?? result._emitter).rootNode, theme, undefined, blocks)\n  if (__hlLineCache.size >= __HL_CACHE_LIMIT) {\n    const __first = __hlLineCache.keys().next().value\n    if (__first !== undefined) __hlLineCache.delete(__first)\n  }\n  __hlLineCache.set(__cacheKey, blocks)\n  return blocks.map(([st, txt]): Block => [{ foreground: st.foreground, background: st.background }, txt])`,
          );
      }
      // Skip idle 500ms Buddy re-renders on narrow mobile terminals (< 100 cols)
      // where the collapsed one-line face is static unless speaking or petted.
      if (
        ENABLED_FEATURES.has('BUDDY') &&
        args.path.endsWith('/src/buddy/CompanionSprite.tsx') &&
        src.includes('const timer = setInterval(setT => setT((t: number) => t + 1), TICK_MS, setTick);')
      ) {
        src = src.replace(
          `  useEffect(() => {\n    const timer = setInterval(setT => setT((t: number) => t + 1), TICK_MS, setTick);\n    return () => clearInterval(timer);\n  }, []);`,
          `  useEffect(() => {\n    const narrow = columns < MIN_COLS_FOR_FULL_SPRITE;\n    const recentlyPetted = petAt !== undefined && Date.now() - petAt < PET_BURST_MS + 1000;\n    if (narrow && !reaction && !recentlyPetted) return;\n    const timer = setInterval(setT => setT((t: number) => t + 1), TICK_MS, setTick);\n    let stopTimer;\n    if (narrow && !reaction) {\n      stopTimer = setTimeout(() => clearInterval(timer), PET_BURST_MS + 1000);\n    }\n    return () => {\n      clearInterval(timer);\n      if (stopTimer) clearTimeout(stopTimer);\n    };\n  }, [columns, reaction, petAt]);`,
        );
      }
      const ext = path.extname(args.path).slice(1);
      const loader = ext === 'tsx' ? 'tsx' : ext === 'ts' ? 'ts' : ext === 'jsx' ? 'jsx' : 'js';
      return { contents: src, loader, resolveDir: path.dirname(args.path) };
    });
  },
};

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });

const buildStart = Date.now();
const result = await esbuild.build({
  entryPoints: [path.join(SRC_DIR, 'entrypoints', 'cli.tsx')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: path.join(__dirname, 'dist', 'main.js'),
  jsx: 'automatic',
  sourcemap: false,
  minify: false,
  keepNames: true,
  logLevel: 'info',
  mainFields: ['module', 'main'],
  banner: {
    js: [
      `import { createRequire as __claudeCreateRequire } from 'node:module';`,
      `const require = __claudeCreateRequire(import.meta.url);`,
    ].join('\n'),
  },
  define: {
    'MACRO.VERSION': JSON.stringify('2.1.88'),
    'MACRO.PACKAGE_URL': JSON.stringify('@anthropic-ai/claude-code'),
    'MACRO.NATIVE_PACKAGE_URL': JSON.stringify('@anthropic-ai/claude-code'),
    'MACRO.FEEDBACK_CHANNEL': JSON.stringify('local'),
    'MACRO.BUILD_TIME': JSON.stringify(new Date().toISOString()),
    'MACRO.VERSION_CHANGELOG': JSON.stringify(''),
    'MACRO.ISSUES_EXPLAINER': JSON.stringify('local build'),
    'process.env.USER_TYPE': JSON.stringify('external'),
  },
  plugins: [claudeLocalPlugin],
});

console.log(`Built dist/main.js in ${Date.now() - buildStart}ms (${result.warnings.length} warnings)`);
