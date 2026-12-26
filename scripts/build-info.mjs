import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * 构建期注入的版本信息（vite.config.ts 与 scripts/build-minitool.mjs 共用）。
 * 通过 import.meta.env 注入：开发服务器与生产构建都会稳定替换；裸标识符形式的 define 在 dev 下不生效。
 * 版本号来自 package.json，commit / dirty 来自 git，time 为构建时刻（ISO，UTC）。
 * git 不可用时 commit 为空字符串，页面照常显示其余字段。
 */
export function buildInfoDefines(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  let commit = '';
  let dirty = false;
  try {
    const git = (args) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
    commit = git(['rev-parse', '--short', 'HEAD']);
    dirty = git(['status', '--porcelain']) !== '';
  } catch {
    /* 非 git 环境 */
  }
  return {
    'import.meta.env.BUILD_VERSION': JSON.stringify(pkg.version),
    'import.meta.env.BUILD_COMMIT': JSON.stringify(commit),
    'import.meta.env.BUILD_DIRTY': JSON.stringify(dirty),
    'import.meta.env.BUILD_TIME': JSON.stringify(new Date().toISOString()),
  };
}
