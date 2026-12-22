# 我的足迹 · 杭州接入

`fan-test` 基于 `main` 的 `81eb0d9`，包含此前 `voice-test` 的更新。杭州站的星图、水波、星轨、风铃、集星指南和海报画法来自 [snjor-kii/airwaterfinal](https://github.com/snjor-kii/airwaterfinal)。沿用 Aircans 的短码和 D1 记录，不请求第三方计数器。个人主页的「我的收藏」沿用本机浏览器存储。寄语、语音和后台登录沿用原有流程。

## Cloudflare Pages

- 在 Preview 和 Production 分别绑定 `FAN_DB` 到同一个 D1 库 `aircans-fans`，并设置相同的加密变量 `FAN_ID_SECRET`（至少 32 个字符）。请安全备份该值，替换后原 ID 无法登录。保留寄语与语音原有绑定。无需新增 R2、点位密钥变量或限流表。
- 只有创建空库时才执行一次 [四表初始化脚本](setup/fan-database.sql)。已初始化的库无需再执行。不要在寄语或语音库执行。用户、会话、打卡、用户名规则分别存在 `fan_profiles`、`fan_sessions`、`fan_checkins`、`fan_name_rules`。
- 构建命令沿用 `node scripts/prepare-site.mjs`，输出目录为 `.site`。Pages Functions 从根目录的 `functions/` 构建。勿发布仓库根目录、密钥或 `.letters-local/`。请只对可信分支开放可访问共享库的预览构建。
- [个人主页](https://fan-test.aircansbeta.pages.dev/#me) 和正式站共享数据，两个域名需分别登录。预览的真实扫码会影响正式记录和名次。仅看画面可用[杭州演示](https://fan-test.aircansbeta.pages.dev/events/hangzhou/?demo=1)，不会读写歌迷库。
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

## 账号和打卡

1. 登录只需区分大小写的私密 ID。出发前可从「集星指南」创建 ID 或登录，点亮一两颗星后可在「集星指南」选择「用 ID 保存进度」，集齐后可在海报下选择「用私密 ID 保存到我的足迹」，自填 8～64 个字符或随机生成，点「创建 ID 并保存进度」即可原地保存。已有 ID 时选「登录并合并进度」。用户名自动生成，可在个人主页修改，最多 24 个字符。请勿分享 ID，丢失后无法找回。服务器使用带密钥的摘要和 PBKDF2 派生查询值，数据库不保存明文登录 ID。当前未启用歌迷登录限流。
2. 用户名和海报昵称在创建和修改时读取启用的规则，匹配会统一全半角和大小写、忽略空格及标点。直接在 D1 管理规则即可，新增规则不会追溯修改历史用户名。例如仅屏蔽完整名称可用 `INSERT INTO fan_name_rules(term,match_mode) VALUES('示例名称','exact');`，若要屏蔽含指定词的名称，使用 `contains`。将对应行的 `enabled` 设为 0 即可停用。
3. 服务器只保存随机会话令牌的摘要。线上 Cookie 使用 HttpOnly、Secure、SameSite=Lax。登录会话有效期 90 天，游客从首次扫码起保留 30 天。退出只撤销当前会话。请在清除 Cookie 前登录合并游客记录。
4. 每个账户每场一行，点位编号对应首次到达的毫秒时间戳。重复打卡不重复计数。游客集齐可看无编号海报，登录合并后分配该场序号。编号按完整记录首次归档的顺序分配。主页和活动页共用海报模板，按需生成 JPEG，无需存图。首次生成时填写昵称或选择「不署名，直接生成」，结果页可改署名。海报昵称与个人主页用户名独立。沿用四张表，在 `fan_checkins.spots` 的 JSON 内以 `_posterName` 保存本场署名，空字符串表示匿名，缺少此键表示尚未选择。合并时保留游客明确选择的昵称或匿名状态，未选择则保留账户原有署名。
5. 在 `server/fan-events.mjs` 为新场次增加唯一编号、点位及对应高随机性点位码的 SHA-256 摘要。为该场次发布活动目录、素材和海报模板，更新 `scripts/public-files.mjs` 和 `footprints.js` 的预览逻辑。保留往期配置和素材，活动结束后将 `open` 改为 false 即可停止新增扫码。

## 本机验收

使用 Node 24 运行 `node --test tests/*.test.mjs` 和 `node scripts/prepare-site.mjs`。用 `LETTERS_PORT=4197 node scripts/serve-letters.mjs` 启动本机预览。测试数据保存在忽略目录 `.letters-local/` 的独立 `fans.sqlite`，不会访问云端。

先进入[杭州站](http://127.0.0.1:4197/events/hangzhou/)向下滚动到本机测试栏，依次点三站，生成署名或匿名海报，创建 ID 后在[我的足迹](http://127.0.0.1:4197/#me)核对。在另一浏览器扫码后用同一 ID 登录，检查合并、重复扫码、改名、集齐和保存结果图。本机测试按钮和测试码只在本地服务生效。
