import { toast } from '../ui/dom';
import type { OnlineImportInput } from '../core/onlineImport';
import type { App } from '../ui/app';

/**
 * 小工具版：容器禁止网页网络请求（fetch / XMLHttpRequest），且文件选择只能选图片和视频，
 * 在线链接导入不可用。入口已隐藏，这里只做兜底提示，不含任何网络调用。
 */
export async function importFromUrls(_app: App, _input: OnlineImportInput): Promise<void> {
  toast('小工具内不支持在线导入，请在电脑浏览器打开网页版导入歌曲');
}
