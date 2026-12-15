# 我的足迹 · 杭州接入

`fan-test` 基于 `main` 的 `81eb0d9`，包含此前 `voice-test` 的更新。杭州素材、原版水波和海报画法来自 `snjor-kii/airstarwater` 的 `8f6b5f8`。个人主页的「我的收藏」沿用本机浏览器存储。寄语、语音和后台登录沿用原有流程。

## Cloudflare Pages

- 在 Preview 和 Production 分别绑定 `FAN_DB` 到同一个 D1 库 `aircans-fans`，并设置相同的加密变量 `FAN_ID_SECRET`（至少 32 个字符）。请安全备份该值，替换后原 ID 无法登录。保留寄语与语音原有绑定。无需新增 R2、点位密钥变量或限流表。
- 只有创建空库时才执行一次 [四表初始化脚本](setup/fan-database.sql)。已初始化的库无需再执行。不要在寄语或语音库执行。用户、会话、打卡、用户名规则分别存在 `fan_profiles`、`fan_sessions`、`fan_checkins`、`fan_name_rules`。
- 构建命令沿用 `node scripts/prepare-site.mjs`，输出目录为 `.site`。Pages Functions 从根目录的 `functions/` 构建。勿发布仓库根目录、密钥或 `.letters-local/`。请只对可信分支开放可访问共享库的预览构建。
- [个人主页](https://fan-test.aircansbeta.pages.dev/#me) 和正式站共享数据，两个域名需分别登录。预览的真实扫码会影响正式记录和名次。仅看画面可用[杭州演示](https://fan-test.aircansbeta.pages.dev/events/hangzhou/?demo=1)，不会读写歌迷库。
- 确认杭州三个实际地点后修改 `events/hangzhou/content.json` 的 `place`。在保存原始 `.letters-local/hangzhou-links.txt` 的机器上运行 `node scripts/prepare-fan-setup.mjs`，核对原始链接并生成 `.letters-local/fan-test-links.txt`。只将原始正式域名链接用于二维码和 NFC。固定链接可被转发，仅用于纪念。旧独立站记录不会自动迁移。

## 账号和打卡

1. 登录只需区分大小写的私密 ID。创建时可自填 12～64 个字符或随机生成，另可填写最多 24 个字符的用户名，留空会自动生成，之后可改。请勿分享 ID，丢失后无法找回。服务器使用带密钥的摘要和 PBKDF2 派生查询值，数据库不保存明文登录 ID。当前未启用歌迷登录限流。
2. 用户名在创建和修改时读取启用的规则，匹配会统一全半角和大小写、忽略空格及标点。直接在 D1 管理规则即可，新增规则不会追溯修改历史用户名。例如仅屏蔽完整名称可用 `INSERT INTO fan_name_rules(term,match_mode) VALUES('示例名称','exact');`，若要屏蔽含指定词的名称，使用 `contains`。将对应行的 `enabled` 设为 0 即可停用。
3. 服务器只保存随机会话令牌的摘要。线上 Cookie 使用 HttpOnly、Secure、SameSite=Lax。登录会话有效期 90 天，游客从首次扫码起保留 30 天。退出只撤销当前会话。请在清除 Cookie 前登录合并游客记录。
4. 每个账户每场一行，点位编号对应首次到达的毫秒时间戳。重复打卡不重复计数。游客集齐可看无编号海报，登录合并后分配该场序号。编号按完整记录首次归档的顺序分配。主页和活动页共用海报模板，按需生成 JPEG，无需存图。默认匿名，登录后可在结果页勾选用户名署名。
5. 在 `server/fan-events.mjs` 为新场次增加唯一编号、点位及对应高随机性点位码的 SHA-256 摘要。为该场次发布活动目录、素材和海报模板，更新 `scripts/public-files.mjs` 和 `footprints.js` 的预览逻辑。保留往期配置和素材，活动结束后将 `open` 改为 false 即可停止新增扫码。

## 本机验收

使用 Node 24 运行 `node --test tests/*.test.mjs` 和 `node scripts/prepare-site.mjs`。用 `LETTERS_PORT=4197 node scripts/serve-letters.mjs` 启动本机预览。测试数据保存在忽略目录 `.letters-local/` 的独立 `fans.sqlite`，不会访问云端。

先进入[杭州站](http://127.0.0.1:4197/events/hangzhou/)点击底部任一站，再进入[我的足迹](http://127.0.0.1:4197/#me)创建 ID。在另一浏览器扫码后用同一 ID 登录，检查合并、重复扫码、改名、集齐和保存结果图。本机测试按钮和测试码只在本地服务生效。
