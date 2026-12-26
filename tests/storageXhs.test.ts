import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type FakeMiniTool = {
  store: Map<string, string>;
  calls: string[];
  failGet: Set<string>;
  setStorage: (o: { key: string; data: string }) => Promise<{ errMsg: string }>;
  getStorage: (o: { key: string }) => Promise<{ errMsg: string; data?: string | null }>;
  getStorageInfo: () => Promise<{ errMsg: string; keys: string[] }>;
  removeStorage: (o: { key: string }) => Promise<{ errMsg: string }>;
};

/** 装一个最小的 window.xhs（容器注入的 Storage API 形态） */
function installXhs(buildVersion: number | string | undefined): FakeMiniTool {
  const fake: FakeMiniTool = {
    store: new Map(),
    calls: [],
    failGet: new Set(),
    setStorage: async ({ key, data }) => {
      fake.calls.push(`set:${key}`);
      fake.store.set(key, data);
      return { errMsg: 'setStorage:ok' };
    },
    getStorage: async ({ key }) => {
      fake.calls.push(`get:${key}`);
      if (fake.failGet.has(key)) throw new Error('boom');
      // iOS：key 不存在时仍成功返回，data 为 ""
      return { errMsg: 'getStorage:ok', data: fake.store.has(key) ? fake.store.get(key) : '' };
    },
    getStorageInfo: async () => ({ errMsg: 'getStorageInfo:ok', keys: [...fake.store.keys()] }),
    removeStorage: async ({ key }) => {
      fake.store.delete(key);
      return { errMsg: 'removeStorage:ok' };
    },
  };
  (globalThis as unknown as { window: unknown }).window = {
    xhs: { miniTool: fake, launchOptions: buildVersion === undefined ? {} : { miniToolEnv: { buildVersion } } },
  };
  return fake;
}

const load = async () => {
  vi.resetModules();
  return (await import('../src/storage/backend.xhs')).backend;
};

describe('小工具容器 Storage 后端', () => {
  beforeEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('没有 window.xhs（普通浏览器）时不读写、不回退浏览器存储', async () => {
    const backend = await load();
    expect(await backend.get('settings')).toBeUndefined();
    expect(await backend.set('settings', { a: 1 })).toBe(false);
    expect(await backend.keys('song:')).toEqual([]);
  });

  it('版本未知时拒绝写入，且不调用 SDK', async () => {
    const fake = installXhs(undefined);
    const backend = await load();
    expect(await backend.set('k', 1)).toBe(false);
    expect(await backend.get('k')).toBeUndefined();
    expect(fake.calls).toEqual([]);
  });

  it('版本低于 9.46 时拒绝使用 Storage', async () => {
    installXhs(9450999);
    const backend = await load();
    expect(await backend.set('k', 1)).toBe(false);
  });

  it('版本达标时按 JSON 字符串读写；空串视为无数据', async () => {
    const fake = installXhs(9462004);
    const backend = await load();
    expect(await backend.set('song:a', { id: 'a', createdAt: 3 })).toBe(true);
    expect(fake.store.get('song:a')).toBe(JSON.stringify({ id: 'a', createdAt: 3 }));
    expect(await backend.get('song:a')).toEqual({ id: 'a', createdAt: 3 });
    expect(await backend.get('song:missing')).toBeUndefined();
    expect(await backend.keys('song:')).toEqual(['song:a']);
    await backend.del('song:a');
    expect(await backend.keys('song:')).toEqual([]);
  });

  it('读取失败后拒绝覆盖该 key，避免用默认值冲掉原数据', async () => {
    const fake = installXhs(9462004);
    fake.store.set('settings', '{"volume":0.5}');
    fake.failGet.add('settings');
    const backend = await load();
    expect(await backend.get('settings')).toBeUndefined();
    expect(await backend.set('settings', { volume: 1 })).toBe(false);
    expect(fake.store.get('settings')).toBe('{"volume":0.5}');
  });

  it('同步 launchOptions 缺失时异步 getLaunchOptions 读取版本', async () => {
    const fake = installXhs(undefined);
    (fake as unknown as { getLaunchOptions: () => Promise<unknown> }).getLaunchOptions = async () => ({ miniToolEnv: { buildVersion: 9490001 } });
    const backend = await load();
    expect(await backend.set('k', { ok: true })).toBe(true);
  });
});
