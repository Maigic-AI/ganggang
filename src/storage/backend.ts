/**
 * 本地键值存储后端的最小接口。
 * - 网页版：IndexedDB（idb-keyval），见 backend.idb.ts
 * - 小红书小工具：容器 Storage JS API，见 backend.xhs.ts（由 scripts/build-minitool.mjs 在构建期切换）
 */
export interface StorageBackend {
  /** 读取并反序列化；不存在或读取失败返回 undefined */
  get<T>(key: string): Promise<T | undefined>;
  /** 写入；只有后端确认写入成功才返回 true */
  set(key: string, value: unknown): Promise<boolean>;
  del(key: string): Promise<void>;
  /** 以 prefix 开头的全部 key */
  keys(prefix: string): Promise<string[]>;
}
