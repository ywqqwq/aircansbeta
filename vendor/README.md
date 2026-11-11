# 歌词简繁转换

`opencc-t2cn-1.4.2.js` 是 npm `opencc-js@1.4.2` 中未修改的 `dist/umd/t2cn.js`。来源：<https://registry.npmjs.org/opencc-js/-/opencc-js-1.4.2.tgz>，下载日期 2026-11-11。

下载包 SHA-512（已核对 npm 发布元数据）：

```text
EdcspgdROiCCZDM+jZR6Pa670xW+EW2QhctPBQ8gRjg6lrx4IHEl+2s+kt5izk/TkxVRgdWuFgaGkaEdIUfdaw==
```

程序与字典的许可及版权声明保存在 `opencc-LICENSE.txt`。`package.json` 仅用于让 Node 构建脚本正确读取 UMD 文件，不公开发布。

使用 `{from: 'tw', to: 'cn'}`，处理繁体字及“硬著头皮 → 硬着头皮”等字形差异，同时保留“著作权”“著名”等正常用字。构建与浏览器使用同一份字典；不通过外部 CDN 加载。
