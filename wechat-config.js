/* 立诺量房微信 WebView 配置
 * 说明：H5 仍运行在微信内置网页环境中；这里仅配置原网页运行参数。
 * 云端接口地址如有变化，只修改 FILE_LINK_URL 即可。
 */
(function (global) {
  'use strict';

  // 现有量房云端 file_link.php 接口；服务端需允许 H5 所在域名跨域访问。
  global.FILE_LINK_URL = global.FILE_LINK_URL || 'https://my-data.qiyu123.xyz/file_link.php';

  // 与现有账号文件结构保持一致，仍读取 shuju/zhanghao.json。
  global.LINUO_ACCOUNT_URL = global.LINUO_ACCOUNT_URL ||
    String(global.FILE_LINK_URL).replace(/\/+$/, '') +
    '?action=read&file=shuju/zhanghao.json';

  global.LINUO_WECHAT_WEBVIEW = true;
})(window);
