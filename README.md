# 艾热 Air 歌迷网站

一个可以直接托管的静态网站，包含「来时的路」「散落的歌」「TMI 时刻」「舞台」、「VLOG」和「访谈」。使用 HTML、CSS 和 JavaScript，无需安装前端依赖或执行构建。

新增「歌迷寄语」模块（内测版）：前台 `#messages`、后台 `/admin/`。原内容页仍是静态页面；寄语使用 Pages Functions＋D1＋私有 R2。完整本地运行、管理员登录和 Cloudflare 配置见 [LETTERS-SETUP.md](LETTERS-SETUP.md)。包含寄语功能的版本必须使用 `node scripts/prepare-site.mjs` 生成 `.site` 作为 Pages 输出，不能直接发布仓库根目录。下面旧的静态上传说明仅适用于原静态版本。

## 内测部署到 Cloudflare Pages

本内测仓库为 `ywqqwq/aircansbeta`，默认分支为 `main`。先在 GitHub 的 Cloudflare Workers and Pages 应用设置中授权此仓库，再从 Cloudflare 创建 Pages 项目并连接此仓库。

| 设置 | 值 |
| --- | --- |
| Framework preset | None |
| Production branch | main |
| Build command | `node scripts/prepare-site.mjs` |
| Build output directory | `.site` |
| Root directory | 仓库根目录（留空） |

寄语模块上线前还需创建 D1 和私有 R2，分别绑定为 `DB`、`PHOTOS`，设置 `RATE_LIMIT_SALT` 并配置后台 Access 登录；Turnstile 可暂不配置。新建空数据库可在 Console 执行 [setup/cloudflare-new-database.sql](setup/cloudflare-new-database.sql) 一次。完整操作见 [LETTERS-SETUP.md](LETTERS-SETUP.md)。本地运行寄语服务使用 `node scripts/serve-letters.mjs`；下方 Python 静态预览不提供投稿和审核接口。

## 本地预览

在这个目录运行：

```sh
python3 -m http.server 4175
```

然后打开 http://127.0.0.1:4175/ 。请通过本地服务预览，避免直接双击 HTML 文件。

## 内容在哪里修改

| 文件 | 内容 |
| --- | --- |
| `journey-editorial.js` | 时间线的文字、日期和厂牌归属补充；同一条记录中，这里的字段优先于 `data.js` |
| `data.js` | 原始经历、专辑、歌曲和舞台记录 |
| `supplement-data.js` | 四类必听单曲、VLOG 与电台记录 |
| `interview-data.js` | 访谈标题、相关作品、日期、平台、形式、发布人及封面；表格原文与行号保留在记录中 |
| `tmi-additions.js` | TMI 原文和已有来源 |
| `stage-covers.js`、`single-covers.js` | 视频和单曲封面与本地图片的对应关系 |
| `assets/` | 网页实际使用的图片和封面 |
| `index.html` | 导航、页面结构、投稿表单入口 |
| `cover-loading.js` | 歌曲与舞台首屏封面提前加载、分类及导航预取；节目节点 ID 配置也集中于此，新增歌曲无需额外预加载清单 |
| `app.js` | 时间线分组、筛选、跳转、预览和收藏交互 |
| `style.css`、`aurora.css` | 网页样式；后加载的 `aurora.css` 负责当前配色和后续布局调整 |

修改数据时保留已有记录的 `id`。文字使用引号包围，条目之间保留逗号；不要在文字中直接加入未转义的英文双引号。提交前预览受影响的页面。

歌词搜索独立加载 `lyrics-engine.js`，其中包含简繁转换字典与检索引擎。页面空闲或接触搜索按钮时会提前准备；正常搜索一次读取 `lyrics-data/search.json` 中的歌曲及用户提供的歌词，之后在本机匹配并直接返回片段。支持从单字开始搜索歌词、简繁转换和片段高亮；空白或纯标点不会匹配歌词。所有可搜索歌曲都有歌词正文，不再生成或发布哈希分片。合并资料下载失败时尝试独立目录和正文；正文仍不可用时保留歌名结果并提示重试。修改 `lyrics-search.js`、转换依赖或歌词资料后运行 `node scripts/build-lyrics-engine.mjs`，并更新 `lyrics.js` 中的加载版本；`prepare-site.mjs` 也会自动重新生成引擎与合并资料。引擎加载失败后，「重新查找」会发起新的请求。

2026-11-12 的网易云工作簿补充新增 103 条曲目/版本，并将原《人来疯》替换为 2022 Live；《沙》仅保留录音室版、《酒精中毒》仅保留原版。来源和演唱高亮保存在仓库外 `../lyrics/`，不作为公开文件。`scripts/import-netease-workbook.py` 接受原工作簿和已核对的清单 JSON，生成本批来源、目录及导入记录；之后运行 `scripts/build-lyrics-search.mjs` 与 `scripts/build-lyrics-engine.mjs`。发布包使用已生成数据，无需读取私人工作簿。2026-11-13 已移除备用哈希索引；旧分片仅在仓库外本地备份。构建会检查每条可搜索曲目都有正文，防止仅有旧索引的歌曲混入。纯音乐仅可按标题查找，合作曲不会自动计入艾热个人词频统计。

2026-11-13 按用户的合作曲筛选表，从歌词搜索移除第一张工作表的 8 首歌，并将第二张工作表中对应现有曲库的 93 条歌词替换为用户选择的艾热唱段。当前共 174 条曲目／版本，169 条有歌词；筛选条目标记为 `lyricScope: air_selected_excerpt`，界面显示“艾热唱段”。3 条原先未收录的其他版本继续不收录（酒精中毒 Remix、沙 Live、人来疯单曲版）。`scripts/import-selected-collaborations.py` 接受新工作簿和修改前目录，保留稳定 ID、别名、演唱者和收听链接；修改前快照、原始文本和导入记录均保存在仓库外。构建数量由本地收录控制文件中的 `expectedCatalogCounts` 校验。

歌词搜索范围改为按发行年份筛选，选项从新到旧排列，结果元信息显示年份及版本／唱段范围。各收录版本的年份和来源保存在本地 `../lyrics/用户补充/发行年份.json`；构建缺少年份时会报错，不推测日期。原专辑信息仍保留在数据中供检索，页面不再将其作为筛选分类。公开版本文字不包含“（用户提供文本）”。

2026-12-04 导入 11.29 增补表后，共有 239 条歌曲或版本，其中 234 条有歌词。原始整理保存在 `../lyrics/用户补充/2026-11-29-增补.lyrics.json`。已核对但无法确认发行年份的版本，在年份资料中显式写为 `null`，页面显示「年份待考」。本次表格提供的网易云电台、微博和微信音频地址按条目登记为收听入口。《山海（Live）》使用用户提供的 QQ 音乐家族诞生夜现场音源。

## 两个人一起维护

1. 仓库所有者在 GitHub 仓库设置里邀请另一位编辑者。
2. 每次修改前先同步最新版本。建议在自己的分支中修改，通过 Pull Request 汇总和检查后合并。
3. 维护者确认内容、日期、来源及页面效果后，再发布网站。

把 Excel 或金山表格内容改掉，不会自动修改这里的网站数据；需要把确认后的内容同步到上述数据文件。

## 发布

将仓库根目录的网页文件和 `assets/` 一起上传到静态托管服务，首页为 `index.html`。`_headers` 是 Cloudflare Pages 的缓存配置。

本仓库上传不等于线上网站自动更新。当前线上项目如果仍采用 ZIP 上传，应另行创建部署；以后可以再配置 Git 自动部署。

旧页面截图、未使用的图片原稿和上传 ZIP 不纳入版本管理。封面更新脚本为可选工具，运行时需要 Python 和 Pillow。

视频列表优先使用 `cardCover` 指定的小图，弹窗保留原封面。可运行 `python3 prepare-video-covers.py` 批量生成小图（需要 Pillow）；新条目未生成小图时会自动使用原封面。

同一个舞台可在 `data.js` 的条目中添加 `alternateLinks`（含 `platform`、`label`、`url`），作为主链接之外的备用入口；舞台列表、时间线和详情会自动显示。

水母彩蛋直接显示 `data.js` 中歌曲的 `notes` 原文，不另写标题或简写。专辑与年份来自现有时间线归属，合作艺人只读取歌曲 `description` 中明确列出的艺人；缺失字段不显示。

年度总结维护在 `journey-editorial.js` 的 `additional` 中，以 `coveredYear` 标记回顾年份；`timelineRoot: true` 会将其注册为独立时间线节点，`sortOrder` 决定同年内的顺序。电台维护在 `supplement-data.js` 的 `radios` 中，`chapter` 指定其在阶段末尾作为时间线节点展示的位置，`paragraphs` 保存介绍原文。

## 歌迷 ID 与我的足迹

本地验收、D1 迁移、Cloudflare 密钥与杭州点位配置见 [FAN-SETUP.md](FAN-SETUP.md)。
