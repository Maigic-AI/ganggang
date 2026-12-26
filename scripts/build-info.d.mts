/** 构建期注入的版本信息常量（见 build-info.mjs），以 import.meta.env.BUILD_* 读取 */
export interface BuildInfoDefines {
  'import.meta.env.BUILD_VERSION': string;
  'import.meta.env.BUILD_COMMIT': string;
  'import.meta.env.BUILD_DIRTY': string;
  'import.meta.env.BUILD_TIME': string;
}
export declare function buildInfoDefines(root: string): BuildInfoDefines;
