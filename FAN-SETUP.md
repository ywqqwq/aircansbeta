# 我的足迹 · 杭州接入

`fan-test` 基于 `main` 的 `81eb0d9`，包含此前 `voice-test` 的更新。杭州站的星图、水波、星轨、风铃、集星指南和海报画法来自 [snjor-kii/airwaterfinal](https://github.com/snjor-kii/airwaterfinal)。沿用 Aircans 的短码和 D1 记录，不请求第三方计数器。个人主页的「我的收藏」沿用本机浏览器存储。寄语、语音和后台登录沿用原有流程。

## Cloudflare Pages

- Preview 和 Production 绑定同一 `FAN_DB` 时，测试和正式环境读写同一份数据。新版本不再使用私密 ID，旧版本下线前保留 `FAN_ID_SECRET`。寄语、语音和管理后台使用原有绑定。
- **空库**先执行[四表初始化脚本](setup/fan-database.sql)，再执行[昵称升级脚本](setup/fan-nickname.sql)。**已有四张表**先运行 `PRAGMA table_info(fan_profiles)`，只有缺少 `nickname` 时才执行昵称升级脚本。已执行过的库不用重复执行或安装触发器。通过 `PRAGMA index_list(fan_profiles)` 确认存在唯一索引 `fan_nickname_unique`。
- 构建命令沿用 `node scripts/prepare-site.mjs`，输出目录为 `.site`。Pages Functions 从根目录的 `functions/` 构建。勿发布仓库根目录、密钥或 `.letters-local/`。请只对可信分支开放可访问共享库的预览构建。
- [个人主页](https://fan-test.aircansbeta.pages.dev/#me) 和正式站共享数据，两个域名的浏览器会话各自独立。预览的真实扫码会影响正式记录和名次。仅看画面可用[杭州演示](https://fan-test.aircansbeta.pages.dev/events/hangzhou/?demo=1)，不会读写歌迷库。仅在 `fan-test.aircansbeta.pages.dev` 和本机回环地址带 `?demo=1` 时启用演示。演示页隐藏领礼物说明，导出的 JPEG 带「仅供测试」水印。正式域名及其他部署域名忽略演示参数。
- 杭州三站沿用参考版的花墙、互动板和痛店合照框，发布前请核对 `events/hangzhou/content.json` 的 `place` 和 `guide.gift` 领礼物说明。固定链接可被转发，仅用于纪念。旧独立站记录不会自动迁移。

## 杭州短链接

每个点位使用独立的 16 位随机字母数字短码，区分大小写。正式二维码和 NFC 使用 `https://hz.aircans.top/<短码>`。私下保存 `.letters-local/hangzhou-links.txt`。在有这份文件的机器上运行 `node scripts/prepare-fan-setup.mjs` 核对点位并生成 `.letters-local/fan-test-links.txt`，可直接测试预览分支。旧的带点位参数链接已停用，D1 里的进度和排名不变。

在 Cloudflare 的 aircans.top 区域为已代理的 hz 子域名保留两条单一重定向规则。先保存草稿，等主站部署了杭州短链接版本并验证后再启用。两条规则均使用 302，关闭「保留查询字符串」。

1. 首页使用静态目标 `https://aircans.top/events/hangzhou/`，匹配表达式为 `(http.host eq "hz.aircans.top" and http.request.uri.path eq "/")`。
2. 三个打卡点共用一条名为「HZ 杭州站打卡」的动态规则。匹配表达式如下，路径总长度包含开头的斜线。

```text
(http.host eq "hz.aircans.top" and len(http.request.uri.path) eq 17)
```

动态目标表达式如下。

```text
concat("https://aircans.top/events/hangzhou/s", http.request.uri.path)
```

Pages 通过 `_redirects` 内部加载杭州页面。浏览器只提交场次和短码，服务端根据该场次的摘要匹配点位。打卡成功或重复扫码后地址回到杭州首页。网络异常会保留原链接，方便重试。无需在 Cloudflare 规则中保存点位明码。

## 昵称与足迹

1. 首次打卡创建 30 天浏览器会话。三站顺序不限，请使用同一浏览器。每场集齐后可填写 2～16 个汉字、英文字母或数字组成的昵称，也可点「不署名，直接生成」。服务端进行全半角规范化和屏蔽词检查，英文字母不区分大小写，保留首次署名。通过 D1 的 `fan_name_rules` 维护规则。
2. 同一昵称每场只能生成一张署名海报。若本场已有该昵称的海报，新访客会收到换名提示，保留已集齐的星星，也可直接匿名生成。原会话仍能查看原海报。不同场次沿用同一昵称会合并公开足迹，未验证身份。主页的「切换打卡人」只切换查看对象，不会退出扫码会话。会话过期后已署名记录仍保留。旧 ID、随机用户名、旧海报署名和未绑定的游客进度不自动公开。
3. 只有服务端验证过的扫码能增加进度。同一场次的署名和匿名海报按首次生成顺序统一编号。D1 在同一个批次中检查昵称、关联会话并分配编号，`UNIQUE(event_id,rank)` 防止同场编号重复。重复扫码不改动完成时间、点位或编号。主页和当前场次按同一模板生成 JPEG，保留已发布的各场模板和素材。
4. 匿名海报的打卡记录独立保存，不写入昵称足迹，也不能事后改署名。原浏览器会话有效期内可从本场星图重新打开，退出、清除 Cookie 或会话到期后无法找回。已分配的编号会保留。无需新增表或字段。
5. 打卡页只请求本场进度。Aircans 的「我的足迹」通过「切换打卡人」只读查询海报。浏览器记住上一次查看的昵称，空记录只显示零统计，不创建用户。查看其他昵称时可在弹窗点「回到本机足迹」查看原会话的进度。该选择不影响本机收藏。新增城市时，在 `server/fan-events.mjs` 配置独立场次编号与点位短码摘要，增加对应活动页和海报模板，并在 `scripts/public-files.mjs` 和 `footprints.js` 注册资源。设置 `open: false` 停止接收新扫码，保留历史查询。

## 本机验收和上线前清理

运行 `node --test tests/*.test.mjs` 和 `node scripts/prepare-site.mjs`。用 `LETTERS_PORT=4197 node scripts/serve-letters.mjs` 启动本机预览。首次运行自动升级本地 SQLite。进入[杭州站](http://127.0.0.1:4197/events/hangzhou/)，向下滚动到本机测试栏，点三站后生成匿名海报，刷新、重复扫码并确认编号不变。另开独立会话测试署名。在另一浏览器打开[我的足迹](http://127.0.0.1:4197/#me)查询该昵称。

本机的 `.letters-local/fans.sqlite` 与远端 D1 相互独立。只清理本机不会重置线上编号。线上预览和正式站共享 D1 时，先备份并确认库中全部是测试记录，再清理 `fan_checkins`、`fan_sessions`、`fan_profiles` 的测试行。保留表结构、索引和 `fan_name_rules`。清空所有打卡记录后各场编号从 1 开始。发布后只用演示模式看画面，避免写入测试记录。
