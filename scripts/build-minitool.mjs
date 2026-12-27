#!/usr/bin/env node
/**
 * 构建小红书「小工具」离线 zip 包。
 *
 * 与网页版共用源码，差异全部在构建期完成（见 .skill/minitool-zip-builder/SKILL.md）：
 *   1. VITE_MINITOOL=1 + resolve.alias 切换平台层：容器 Storage / 内联内置音频 / 无在线导入 / 页内文本导出
 *   2. 单文件经典脚本（IIFE，无 type="module"），target ES2017 + Chrome 61，相对路径（base './'）
 *   3. 样式由独立 CSS 入口产出，index.html 用 <link> 引用：静态首屏在 JS 执行前就有样式
 *   4. 后处理 index.html：外置 defer 脚本、去掉 icon / modulepreload / crossorigin，viewport 按小工具模板
 *   5. 只保留容器支持的文件类型；字体许可原文以 JSON 随包分发（.txt 不在允许类型内）
 *   6. 产物校验：ES2017 语法（oxc AST）、容器禁用 API 扫描、Chrome 61 CSS 基线、入口与文件类型、体积
 *   7. 直接写出 zip，index.html 位于 zip 根目录
 *
 * 用法：npm run build:minitool   → dist-minitool/pkg/ 与 dist-minitool/<name>-minitool-<version>.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { parseSync } from 'rolldown/experimental';
import { buildInfoDefines } from './build-info.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const outRoot = path.join(root, 'dist-minitool');
const rawDir = path.join(outRoot, 'raw');
const pkgDir = path.join(outRoot, 'pkg');
const zipPath = path.join(outRoot, `${pkgJson.name}-minitool-${pkgJson.version}.zip`);

const ENTRY_HTML = 'index.html';
const ENTRY_CSS = 'src/minitool.css';
const ENTRY_AUDIO = ['audio/jingle-bells.mp3', 'audio/tide.mp3'];
/** 小工具版的入口 meta：去掉社交分享标签，描述按小工具实际功能书写 */
const MINITOOL_DESCRIPTION = '肛肛好 GangGang —— 刚好一拍，肛肛好。麦极客 Maigic 出品的提肛节奏音游：跟着音乐收紧与放松，内置可编辑的打谱器。';
const FONT_FILES = ['fonts/fusion-pixel-12px-zh_hans.woff2'];
const LICENSE_FILES = [
  'public/fonts/OFL.txt',
  'public/fonts/LICENSES/ark-pixel/OFL.txt',
  'public/fonts/LICENSES/cubic-11/OFL.txt',
  'public/fonts/LICENSES/galmuri/LICENSE.txt',
];

/** zip-artifact-spec §2：容器仅支持的文件类型 */
const ALLOWED_EXT = new Set(['.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.mp3', '.m4a', '.aac', '.wav', '.mp4', '.woff', '.woff2', '.json']);
const MiB = 1024 * 1024;

const problems = [];
const notes = [];
const fail = (msg) => problems.push(msg);

// ---------------------------------------------------------------- 1. 构建
process.env.VITE_MINITOOL = '1';

/** 非 ES 模块输出下，Vite 会把 <link rel="stylesheet"> 的样式内联进 JS 运行时注入。
 *  这里先摘掉入口里的样式链接，样式改由 CSS 入口独立产出，保证静态首屏在 JS 执行前就有样式。 */
const stripStylesheetLinksPlugin = {
  name: 'ganggang:minitool-strip-stylesheet-links',
  transformIndexHtml: {
    order: 'pre',
    handler(html) {
      return html.replace(/<link[^>]*\srel="stylesheet"[^>]*>\s*/g, '');
    },
  },
};

/** 容器禁止 fetch：把内置音频以 data URL 内联进包内脚本 */
const inlineAudioPlugin = {
  name: 'ganggang:minitool-inline-audio',
  resolveId(id) {
    if (id === 'virtual:minitool-audio') return '\0virtual:minitool-audio';
    return null;
  },
  load(id) {
    if (id !== '\0virtual:minitool-audio') return null;
    const urls = Object.fromEntries(ENTRY_AUDIO.map(file => {
      const base64 = fs.readFileSync(path.join(root, 'public', file)).toString('base64');
      return [file, `data:audio/mpeg;base64,${base64}`];
    }));
    return `export default ${JSON.stringify(urls)};`;
  },
};

/** 平台层切换：网页实现 → 小工具实现（正则须匹配整个导入说明符，含相对前缀） */
const swap = (specifier, target) => ({ find: new RegExp(`^[./]*${specifier.replace(/\./g, '\\.')}$`), replacement: path.join(root, 'src', target) });

const shared = {
  root,
  configFile: false,
  base: './',
  envDir: false,
  logLevel: 'warn',
  define: buildInfoDefines(root),
  resolve: {
    alias: [
      swap('/backend.idb', 'storage/backend.xhs.ts'),
      swap('platform/builtinAudio.web', 'platform/builtinAudio.xhs.ts'),
      swap('platform/onlineImport.web', 'platform/onlineImport.xhs.ts'),
      swap('platform/exportText.web', 'platform/exportText.xhs.ts'),
    ],
  },
};
const sharedBuild = {
  outDir: rawDir,
  sourcemap: false,
  reportCompressedSize: false,
  target: ['es2017', 'chrome61'],
  cssTarget: ['chrome61'],
  assetsInlineLimit: 0,
  // 入口 JS / CSS 放在包根（不进 assets/）
  rollupOptions: { output: { entryFileNames: 'app.js', assetFileNames: '[name]-[hash][extname]' } },
};

// 1a. 入口脚本 + HTML：单文件经典脚本（IIFE），相对路径，无动态 import 分包
await build({
  ...shared,
  plugins: [stripStylesheetLinksPlugin, inlineAudioPlugin],
  build: {
    ...sharedBuild,
    emptyOutDir: true,
    modulePreload: false,
    chunkSizeWarningLimit: 2000, // 入口脚本内联了内置音频，单 chunk 约 0.8 MiB 属预期
    rollupOptions: { ...sharedBuild.rollupOptions, input: path.join(root, ENTRY_HTML), output: { ...sharedBuild.rollupOptions.output, format: 'iife' } },
  },
});

// 1b. 样式：独立 CSS 入口，产出单个 .css（附带一个空 JS 桩，不进包）
await build({
  ...shared,
  plugins: [],
  build: {
    ...sharedBuild,
    emptyOutDir: false,
    rollupOptions: { ...sharedBuild.rollupOptions, input: path.join(root, ENTRY_CSS), output: { ...sharedBuild.rollupOptions.output, format: 'esm' } },
  },
});

// ---------------------------------------------------------------- 2. 后处理 index.html
const cssFiles = fs.readdirSync(rawDir).filter((f) => f.endsWith('.css'));
if (cssFiles.length !== 1) fail(`应恰好产出一个独立样式表，实际：${cssFiles.join(', ') || '无'}`);

function transformIndexHtml(html) {
  let out = html;
  out = out.replace(/<link[^>]*\srel="icon"[^>]*>\s*/g, '');
  out = out.replace(/<link[^>]*\srel="modulepreload"[^>]*>\s*/g, '');
  out = out.replace(/<meta\s+(?:name="author"|property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\s*/g, '');
  out = out.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, `<meta name="description" content="${MINITOOL_DESCRIPTION}" />`);
  out = out.replace(/<script\b([^>]*)>\s*<\/script>/g, (_m, attrs) => {
    const src = /\ssrc="([^"]+)"/.exec(attrs);
    if (!src) throw new Error('index.html 中存在内联 <script>，容器 CSP 会拦截');
    if (!src[1].startsWith('./')) throw new Error(`脚本不是相对路径：${src[1]}`);
    return `<script defer src="${src[1]}"></script>`;
  });
  out = out.replace(/ crossorigin(?:="")?/g, '');
  if (cssFiles.length === 1) {
    // 独立样式表用包内相对路径引用，放在字体预加载之前
    out = out.replace(/(<link[^>]*rel="preload"[^>]*>\s*)|(<\/head>)/, (m, preload, head) => (preload ? `<link rel="stylesheet" href="./${cssFiles[0]}" />\n    ${preload}` : `<link rel="stylesheet" href="./${cssFiles[0]}" />\n  ${head}`));
  }
  out = out.replace(/(<meta\s+name="viewport"\s+content=")[^"]*(")/, '$1width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover$2');
  return out;
}

const indexHtml = transformIndexHtml(fs.readFileSync(path.join(rawDir, 'index.html'), 'utf8'));

// ---------------------------------------------------------------- 3. 组装包目录
fs.rmSync(pkgDir, { recursive: true, force: true });
fs.mkdirSync(pkgDir, { recursive: true });
fs.writeFileSync(path.join(pkgDir, 'index.html'), indexHtml);
if (fs.existsSync(path.join(rawDir, 'app.js'))) fs.copyFileSync(path.join(rawDir, 'app.js'), path.join(pkgDir, 'app.js'));
else fail('缺少入口脚本 app.js');
for (const f of cssFiles) fs.copyFileSync(path.join(rawDir, f), path.join(pkgDir, f));
for (const f of FONT_FILES) {
  fs.mkdirSync(path.dirname(path.join(pkgDir, f)), { recursive: true });
  fs.copyFileSync(path.join(root, 'public', f), path.join(pkgDir, f));
}
// CSS 入口附带的空 JS 桩不进包
for (const f of fs.readdirSync(rawDir).filter((x) => x.endsWith('.js') && x !== 'app.js')) notes.push(`已忽略样式入口附带的 JS 桩：${f}`);

/** 字体许可（OFL 要求随字体分发）：.txt 不在允许类型内，以 JSON 原文随包 */
fs.mkdirSync(path.join(pkgDir, 'licenses'), { recursive: true });
fs.writeFileSync(
  path.join(pkgDir, 'licenses', 'font-licenses.json'),
  JSON.stringify(
    {
      note: '随包字体 fusion-pixel-12px-zh_hans.woff2 的许可原文（OFL-1.0 等），对应文件路径见 path；内容未改动。',
      licenses: LICENSE_FILES.map((p) => ({ path: p.replace(/^public\//, ''), text: fs.readFileSync(path.join(root, p), 'utf8') })),
    },
    null,
    2,
  ),
);

// 校验 index.html / CSS 引用的每个资源都在包内，且为相对路径
const refIn = (baseDir, from) => path.normalize(path.join(path.dirname(from), baseDir));
for (const m of indexHtml.matchAll(/\s(?:src|href)="([^"]+)"/g)) {
  const ref = m[1];
  if (/^(data:|#)/.test(ref)) continue;
  if (!fs.existsSync(path.join(pkgDir, ref))) fail(`index.html 引用的资源不在包内：${ref}`);
}
for (const f of cssFiles) {
  const css = fs.readFileSync(path.join(pkgDir, f), 'utf8');
  for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const ref = m[1];
    if (/^(data:|#)/.test(ref)) continue;
    if (!fs.existsSync(path.join(pkgDir, refIn(ref, f)))) fail(`${f} 引用的资源不在包内：${ref}`);
  }
}

// ---------------------------------------------------------------- 4. 产物校验
const walk = (dir, base = '') =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`]));
const pkgFiles = walk(pkgDir);

// 审核要求：小工具包内不得出现外部设备 / 蓝牙相关的功能、字段与文案（区分大小写，避免命中 table 等词）
const FORBIDDEN_TERMS = ['灵猫', 'Civet', 'civet', '蓝牙', 'Bluetooth', 'bluetooth', 'DG-LAB', 'dglab', 'dungeonlab', '气压', '传感器', '情趣', '成年人', '18+ 门禁'];
for (const f of pkgFiles.filter((x) => /\.(html|css|js|json)$/.test(x))) {
  // 字体许可原文是必须随包分发的版权声明，不检查其中的内容
  if (f.endsWith('font-licenses.json')) continue;
  const text = fs.readFileSync(path.join(pkgDir, f), 'utf8');
  for (const term of FORBIDDEN_TERMS) {
    const at = text.indexOf(term);
    if (at !== -1) fail(`${f} 含审核敏感词「${term}」：${text.slice(Math.max(0, at - 40), at + 50).replace(/\s+/g, ' ')}`);
  }
}
const sizeOf = (f) => fs.statSync(path.join(pkgDir, f)).size;

// 4a. 入口与文件类型
if (!pkgFiles.includes('index.html')) fail('index.html 不在包根目录');
for (const f of pkgFiles) {
  if (!ALLOWED_EXT.has(path.extname(f).toLowerCase())) fail(`不支持的文件类型：${f}`);
  if (f !== 'index.html' && path.basename(f) === 'index.html') fail(`存在第二个 index.html（小工具只能单页）：${f}`);
}

// 4b. index.html：CSP 与路径规则
const htmlChecks = [
  [/<script\b(?![^>]*\ssrc=)/i, '存在无 src 的内联 <script>'],
  [/<script\b[^>]*type="module"/i, '存在 type="module" 脚本'],
  [/\son[a-z]+\s*=/i, '存在行内事件属性（onclick= 等）'],
  [/javascript:/i, '存在 javascript: URI'],
  [/<\s*(iframe|object|base|form)\b/i, '存在 <iframe> / <object> / <base> / <form>'],
  [/http-equiv=/i, '自建 CSP / http-equiv meta'],
  [/https?:\/\//i, 'index.html 引用了 http(s):// 外部地址'],
  [/\starget="_blank"/i, '存在 target="_blank"'],
  [/<a\b[^>]*\shref="(?!#|\.\/)/i, '存在非包内相对链接'],
  [/\s(?:src|href)="\/(?!\/)/, '存在绝对路径资源引用'],
];
for (const [re, msg] of htmlChecks) if (re.test(indexHtml)) fail(msg);
if (!/<html\s+lang="zh-CN"/i.test(indexHtml) || !/<meta\s+charset="UTF-8"/i.test(indexHtml)) fail('缺少 lang="zh-CN" 或 charset=UTF-8');
if (!/name="viewport"[^>]*width=device-width[^>]*initial-scale=1.0[^>]*viewport-fit=cover/.test(indexHtml)) fail('viewport 缺少 width=device-width / initial-scale=1.0 / viewport-fit=cover');
if (cssFiles.length === 1 && !indexHtml.includes(`href="./${cssFiles[0]}"`)) fail('index.html 未引用独立样式表');

// 4c. JS：ES2017 语法（Rolldown 内置的 oxc 解析器，ESTree AST）
function postEs2017Syntax(code) {
  const hits = new Set();
  const FN_LIKE = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
  const visit = (node, inFn) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const c of node) visit(c, inFn);
      return;
    }
    switch (node.type) {
      case 'ChainExpression':
        hits.add('optional chaining ?.');
        break;
      case 'LogicalExpression':
        if (node.operator === '??') hits.add('nullish ??');
        break;
      case 'AssignmentExpression':
        if (['||=', '&&=', '??='].includes(node.operator)) hits.add(`logical assignment ${node.operator}`);
        break;
      case 'ObjectExpression':
        if (node.properties.some((p) => p.type === 'SpreadElement')) hits.add('object spread');
        break;
      case 'ObjectPattern':
        if (node.properties.some((p) => p.type === 'RestElement')) hits.add('object rest');
        break;
      case 'CatchClause':
        if (!node.param) hits.add('optional catch binding');
        break;
      case 'PrivateIdentifier':
        hits.add('class private field #');
        break;
      case 'PropertyDefinition':
        hits.add('class field');
        break;
      case 'StaticBlock':
        hits.add('class static block');
        break;
      case 'ImportExpression':
        hits.add('dynamic import()');
        break;
      case 'ForOfStatement':
        if (node.await) hits.add('for await');
        break;
      case 'AwaitExpression':
        if (!inFn) hits.add('top-level await');
        break;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
        if (node.async && node.generator) hits.add('async generator');
        break;
      case 'Literal':
        if (node.bigint) hits.add('BigInt literal');
        if (typeof node.raw === 'string' && /^\d[\d_]*_\d/.test(node.raw)) hits.add('numeric separator');
        if (node.regex && (node.regex.flags.includes('s') || node.regex.pattern.includes('(?<') || /\\p\{/.test(node.regex.pattern))) hits.add('regex s flag / named group / lookbehind / unicode property');
        break;
    }
    const nested = inFn || FN_LIKE.has(node.type);
    for (const key of Object.keys(node)) {
      if (['type', 'loc', 'range', 'start', 'end'].includes(key)) continue;
      visit(node[key], nested);
    }
  };
  try {
    visit(parseSync('app.js', code, { lang: 'js' }), false);
  } catch (e) {
    hits.add(`parse error: ${e.message}`);
  }
  return [...hits];
}

// 4d. 容器禁用能力扫描（device-capabilities.md §6）+ Chrome 61 之后的运行时 API
const BANNED_JS = [
  [/https?:\/\//, 'http(s):// 外部地址'],
  [/\bfetch\s*\(/, 'fetch('],
  [/XMLHttpRequest/, 'XMLHttpRequest'],
  [/\bnew\s+(WebSocket|EventSource|RTCPeerConnection|Worker|SharedWorker)\s*\(/, 'WebSocket / EventSource / RTC / Worker'],
  [/navigator\s*\.\s*(bluetooth|usb|hid|serial|geolocation|clipboard|getBattery|connection|credentials|locks|storage|serviceWorker)\b/, 'navigator 禁用属性'],
  [/navigator\.mediaDevices\s*\.\s*(enumerateDevices|getDisplayMedia)/, 'enumerateDevices / getDisplayMedia'],
  [/execCommand\s*\(/, 'document.execCommand'],
  [/\bnew\s+(Accelerometer|Gyroscope|Magnetometer)\s*\(/, '传感器'],
  [/Device(Motion|Orientation)Event|deviceorientation|["']devicemotion["']/, '设备运动 / 朝向'],
  [/requestFullscreen|webkitRequestFullscreen/, 'requestFullscreen'],
  [/\beval\s*\(/, 'eval('],
  [/\bnew\s+Function\s*\(/, 'new Function('],
  [/WebAssembly/, 'WebAssembly'],
  [/window\s*\.\s*(open|prompt)\s*\(/, 'window.open / window.prompt'],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, '浏览器存储（应使用容器 Storage）'],
  [/AbortController/, 'AbortController（Chrome 66+）'],
  [/\bstructuredClone\b|\bflatMap\s*\(|\bcreateImageBitmap\b|\bOffscreenCanvas\b|\breplaceChildren\b|\brequestIdleCallback\b|\brandomUUID\b/, 'Chrome 61 之后的运行时 API'],
];
const BANNED_CSS = [
  [/(^|[^-\w])inset\s*:/, 'inset'],
  [/clamp\(/, 'clamp()'],
  [/(^|[^-\w])min\(/, 'min()'],
  [/(^|[^-\w])max\(/, 'max()'],
  [/aspect-ratio|color-mix\(|okl(ch|ab)\(|@container|:has\(|dvh|svh|lvh|text-wrap|@layer|@property|margin-inline|padding-block/, '现代 CSS 无回退'],
];

const appJs = fs.readFileSync(path.join(pkgDir, 'app.js'), 'utf8');
const newer = postEs2017Syntax(appJs);
if (newer.length) fail(`app.js 含 ES2017 之后的语法：${newer.join(', ')}`);
for (const [re, label] of BANNED_JS) {
  const m = re.exec(appJs);
  if (m) fail(`app.js 命中禁用能力「${label}」：${appJs.slice(Math.max(0, m.index - 40), m.index + 60).replace(/\s+/g, ' ')}`);
}
if (appJs.includes('<style')) notes.push('app.js 内含运行时注入的 <style>（非预期，样式应独立产出）');

for (const f of cssFiles) {
  const css = fs.readFileSync(path.join(pkgDir, f), 'utf8');
  for (const [re, label] of BANNED_CSS) if (re.test(css)) fail(`${f} 命中「${label}」，Chrome 61 无法解析`);
  // :focus-visible 只应出现在 @supports selector(:focus-visible) 增强块内（基线 :focus 已提供）
  let rest = css;
  const at = /@supports\s+selector\(:focus-visible\)\s*\{/g;
  for (let m = at.exec(css); m; m = at.exec(css)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}' && depth-- === 0) break;
    }
    rest = rest.replace(css.slice(m.index, i + 1), '');
  }
  const fvOutside = (rest.match(/:focus-visible/g) || []).length;
  notes.push(`${f}: grid-gap 基线 ${(css.match(/grid-gap:/g) || []).length} 处；Flex gap 增强规则 ${(css.match(/\.supports-flex-gap[^{}]*\{[^}]*\bgap:/g) || []).length} 处；@supports 外的 :focus-visible ${fvOutside} 处`);
}

// 4e. 体积门禁（与 audit_artifact.mjs 口径一致）
const sizes = pkgFiles.map((f) => ({ f, size: sizeOf(f) }));
const total = sizes.reduce((n, s) => n + s.size, 0);
const textTotal = sizes.filter((s) => /\.(html|css|js|json)$/.test(s.f)).reduce((n, s) => n + s.size, 0);
if (textTotal > 5 * MiB) fail('HTML/CSS/JS/JSON 解压后合计超过 5 MiB');
const audioUrls = appJs.match(/data:audio\/mpeg;base64,[A-Za-z0-9+/=]+/g) ?? [];
if (audioUrls.length !== ENTRY_AUDIO.length) fail('小工具内置音频数量不符');
for (const url of audioUrls) {
  const bytes = Buffer.from(url.split(',')[1], 'base64').length;
  if (bytes > MiB) fail('内联 Base64 解码后超过 1 MiB');
  notes.push(`内置音频以 base64 内联：解码后 ${(bytes / MiB).toFixed(2)} MiB（容器禁止 fetch，包内文件无法按字节读取，故内联）`);
}

// ---------------------------------------------------------------- 5. 打 zip（index.html 在根）
function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 文件名
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x0021, 12); // DOS 日期 1980-01-01
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, body);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(useDeflate ? 8 : 0, 10);
    dir.writeUInt16LE(0, 12);
    dir.writeUInt16LE(0x0021, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(body.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(nameBuf.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([dir, nameBuf]));
    offset += local.length + nameBuf.length + body.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
}

const zipFiles = pkgFiles.sort().map((f) => ({ name: f, data: fs.readFileSync(path.join(pkgDir, f)) }));
const zipBuf = zip(zipFiles);
fs.writeFileSync(zipPath, zipBuf);
if (zipBuf.length > 10 * MiB) fail(`zip 超过 10 MiB 上限：${(zipBuf.length / MiB).toFixed(2)} MiB`);
else if (zipBuf.length > 2 * MiB) notes.push(`zip ${(zipBuf.length / MiB).toFixed(2)} MiB，超过 2 MiB 建议值（未超 10 MiB 上限）`);

// ---------------------------------------------------------------- 6. 摘要
console.log('== 小工具包 ==');
for (const { f, size } of sizes) console.log(`  ${String(size).padStart(9)}  ${f}`);
console.log(`  解压后合计 ${(total / MiB).toFixed(2)} MiB（HTML/CSS/JS/JSON ${(textTotal / MiB).toFixed(2)} MiB）`);
console.log(`  zip ${(zipBuf.length / MiB).toFixed(2)} MiB → ${path.relative(root, zipPath)}`);
console.log(`  包目录 ${path.relative(root, pkgDir)}`);
for (const n of notes) console.log(`  NOTE: ${n}`);
if (problems.length) {
  for (const p of problems) console.error(`  ERROR: ${p}`);
  console.error(`FAILED: ${problems.length} 个问题`);
  process.exit(1);
}
console.log('PASS: 产物校验通过（ES2017 语法 / 禁用能力扫描 / CSS 基线 / 入口与文件类型 / 体积）');
