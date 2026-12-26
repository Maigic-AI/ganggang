/**
 * 小红书小工具容器注入的 JS API（window.xhs）中，本项目用到的最小类型与版本判断。
 * 契约来源：小工具在线文档 §3.1 / §3.6 / §3.7。只声明实际使用的方法，不调用未公开的 bridge。
 * 在普通浏览器中 window.xhs 不存在，所有调用方都必须判空。
 */
export interface XhsResult {
  errMsg: string;
  errCode?: number;
}

export interface XhsStorageApi {
  setStorage(options: { key: string; data: string }): Promise<XhsResult>;
  getStorage(options: { key: string }): Promise<XhsResult & { data?: string | null }>;
  getStorageInfo(): Promise<XhsResult & { keys?: string[] }>;
  removeStorage(options: { key: string }): Promise<XhsResult>;
  getLaunchOptions?(): Promise<XhsLaunchOptions>;
}

export interface XhsMiniTool extends XhsStorageApi {
  [name: string]: unknown;
}

export interface XhsLaunchOptions {
  miniToolEnv?: {
    /** 末三位为编译序号，判断客户端版本时忽略 */
    buildVersion?: number | string;
    userDataPath?: string;
  };
}

declare global {
  interface Window {
    xhs?: {
      miniTool?: XhsMiniTool;
      launchOptions?: XhsLaunchOptions;
    };
  }
}

/** Storage API 的最低客户端版本（9.46.0） */
export const STORAGE_MIN_CLIENT_VERSION = 9460;

const REQUIRED_STORAGE_METHODS = ['setStorage', 'getStorage', 'getStorageInfo', 'removeStorage'] as const;

/** buildVersion → 用于比较的客户端版本值：9462004 → 9462 */
export function clientVersionFrom(buildVersion: number): number {
  return Math.floor(buildVersion / 1000);
}

/**
 * 读取 buildVersion：同步 launchOptions 优先，其次异步 getLaunchOptions()。
 * 读不到返回 null —— 版本未知时不得使用容器存储，也不得回退浏览器存储。
 */
export async function readBuildVersion(): Promise<number | null> {
  const xhs = typeof window !== 'undefined' ? window.xhs : undefined;
  if (!xhs) return null;
  const sync = Number(xhs.launchOptions?.miniToolEnv?.buildVersion) || 0;
  if (sync) return sync;

  const miniTool = xhs.miniTool;
  if (!miniTool || typeof miniTool.getLaunchOptions !== 'function') return null;
  try {
    const options = await miniTool.getLaunchOptions();
    const version = Number(options?.miniToolEnv?.buildVersion) || 0;
    return version || null;
  } catch {
    return null;
  }
}

/**
 * 取得可用的 Storage API：版本达标且四个方法齐全才返回；否则返回 null。
 * 版本在会话内不会变化，结果只探测一次。
 */
let probe: Promise<XhsMiniTool | null> | null = null;
export function storageApi(): Promise<XhsMiniTool | null> {
  if (!probe) {
    probe = (async () => {
      const miniTool = typeof window !== 'undefined' ? window.xhs?.miniTool : undefined;
      const buildVersion = await readBuildVersion();
      if (buildVersion === null) return null;
      if (clientVersionFrom(buildVersion) < STORAGE_MIN_CLIENT_VERSION) return null;
      if (!miniTool || !REQUIRED_STORAGE_METHODS.every((m) => typeof miniTool[m] === 'function')) return null;
      return miniTool;
    })();
  }
  return probe;
}
