/** 当前构建的版本信息（构建期注入，见 scripts/build-info.mjs） */
export const BUILD_INFO = {
  version: String(import.meta.env.BUILD_VERSION ?? ''),
  commit: String(import.meta.env.BUILD_COMMIT ?? ''),
  dirty: import.meta.env.BUILD_DIRTY === true,
  time: String(import.meta.env.BUILD_TIME ?? ''),
};

/** 设置页展示用的一行版本信息 */
export function buildLabel(): string {
  const parts = [`v${BUILD_INFO.version}`];
  if (BUILD_INFO.commit) parts.push(`commit ${BUILD_INFO.commit}${BUILD_INFO.dirty ? '（含未提交改动）' : ''}`);
  const date = new Date(BUILD_INFO.time);
  if (!Number.isNaN(date.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    parts.push(`构建于 ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`);
  }
  return parts.join(' · ');
}
