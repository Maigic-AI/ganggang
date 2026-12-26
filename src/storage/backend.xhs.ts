import { storageApi } from '../platform/xhs';
import type { StorageBackend } from './backend';

/**
 * 小红书小工具后端：容器 Storage JS API（data 只支持 JSON 字符串）。
 *
 * 规则（在线文档 §2.4 / §3.7）：
 * - 正常业务统一读写容器 Storage；版本未知、缺 SDK / 方法、权限拒绝、超额或调用失败，
 *   都不回退到 localStorage / IndexedDB 等浏览器存储。
 * - 读取失败不代表没有数据：记下该 key，之后拒绝覆盖写入，避免用默认值冲掉原有数据。
 */
const SINGLE_KEY_LIMIT_BYTES = 1024 * 1024;

/** 读取失败过的 key：之后的写入一律拒绝 */
const unreadable = new Set<string>();

function byteLength(text: string): number {
  return new Blob([text]).size;
}

export const backend: StorageBackend = {
  async get<T>(key: string): Promise<T | undefined> {
    const miniTool = await storageApi();
    if (!miniTool) return undefined;
    try {
      const result = await miniTool.getStorage({ key });
      const data = result?.data;
      // iOS 在 key 不存在时仍成功返回，data 为 ""
      if (data === null || data === undefined || data === '') return undefined;
      return JSON.parse(data) as T;
    } catch {
      unreadable.add(key);
      return undefined;
    }
  },

  async set(key: string, value: unknown): Promise<boolean> {
    const miniTool = await storageApi();
    if (!miniTool || unreadable.has(key)) return false;
    let data: string;
    try {
      data = JSON.stringify(value);
    } catch {
      return false;
    }
    if (typeof data !== 'string' || byteLength(data) > SINGLE_KEY_LIMIT_BYTES) return false;
    try {
      const result = await miniTool.setStorage({ key, data });
      return !!result && result.errMsg === 'setStorage:ok';
    } catch {
      return false;
    }
  },

  async del(key: string): Promise<void> {
    const miniTool = await storageApi();
    if (!miniTool) return;
    try {
      await miniTool.removeStorage({ key });
    } catch {
      /* 删除失败不影响本次使用 */
    }
  },

  async keys(prefix: string): Promise<string[]> {
    const miniTool = await storageApi();
    if (!miniTool) return [];
    try {
      const info = await miniTool.getStorageInfo();
      return (info?.keys ?? []).filter((k) => typeof k === 'string' && k.startsWith(prefix));
    } catch {
      return [];
    }
  },
};
