/** 构建期开关：scripts/build-minitool.mjs 以 VITE_MINITOOL=1 构建，产出小红书小工具包 */
export const IS_MINITOOL = import.meta.env.VITE_MINITOOL === '1';
