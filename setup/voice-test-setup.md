# 统一后台审核语音（voice-test 分支）

语音入口：https://voice-test.aircansbeta.pages.dev/#messages/voice

正常入口：歌迷寄语 → 我要写寄语 → 另一种表达心意的方式 → 语音留言 → 继续填写。沿用手写信与手绘的 ID、可选附言、公开/匿名设置，语音区域支持录音和上传，附言下面可选上传一张手写签名（JPG/PNG/WebP，最多 0.5 MB）。旧 /voice 地址自动跳转。公开语音位于「大家的寄语」的「语音留言」筛选中。语音投稿独立请求 /api/voice，不依赖文字/图片 DB 和 PHOTOS；后台登录依赖见下文。
审核入口：https://voice-test.aircansbeta.pages.dev/admin/#voice

登录原有寄语工作台后，选择「语音留言」。主管理员和审核员均可试听、收录、不收录、公开、撤下、重新审核、查看操作记录。私人录音不能发布。语音不进入图文 ZIP/PDF；录音和签名共用整条留言的公开权限；签名元数据存入 VOICE_DB 的 voice_signatures，文件与录音一同存入 VOICE_FILES，不依赖 PHOTOS。

原 voice-admin.html 入口会转到统一后台。无需为语音新建 Access 应用或另一套密码。

## Preview 绑定与变量

现有语音绑定保持：
- VOICE_DB → aircans_voice_message（已有数据库会自动增加 voice_signatures 表，保留原录音，无需手动重建）
- VOICE_FILES → aircans-letter-voice-beta（私有，不开启公开 R2 地址）

统一后台还需原后台的资源和登录配置：
- DB：测试用的文字/账号 D1，执行 `setup/cloudflare-new-database.sql` 初始化。
- PHOTOS：测试用图片 R2。
- OWNER_EMAIL：主管理员邮箱。
- RATE_LIMIT_SALT：Secret，至少 32 字节随机值，可用 `openssl rand -hex 32` 生成。
- AUTH_PASSWORD_PEPPER：若原系统使用独立的密码 pepper，测试环境也应明确配置；已有密码哈希必须使用与其创建时相同的值。
- ACCESS_TEAM_DOMAIN、ACCESS_AUD：仅在需要原有邮箱登录/首次创建管理员账号时配置，沿用原系统 Access 登录桥接方式。确保测试域名 `/api/auth/access` 受对应 Access 应用保护，允许 OWNER_EMAIL 登录后进入后台创建测试账号。不要给语音 API 单独加一层会拦截原有密码登录的 Access 登录页。

推荐测试用 DB/PHOTOS 独立于正式站。不要为了共用真实账号直接绑定正式 DB：现有工作台同时提供文字审核、账号修改等写入功能，会实际改动正式数据。使用独立测试数据库时，管理员/审核员账号需在测试后台创建，正式站的登录 Cookie 也不会跨域自动带入。

保存配置后重新部署 voice-test。不要修改 main 或正式域名。将来正式上线时在生产环境添加语音绑定，语音即可由正式站现有账号审核。

## 本地验证

`node scripts/serve-voice.mjs` 启动 http://127.0.0.1:4185/admin/#voice 。只监听本机并校验 Host，测试数据库和文件均在 .voice-local，不使用既有 .letters-local。仅本机注入测试管理员身份，不部署到云端。

`node --test tests/voice.test.mjs tests/letter-voice.test.mjs tests/letters-client.test.mjs tests/voice-client.test.mjs tests/letters.test.mjs tests/password-auth.test.mjs tests/admin-client.test.mjs`

验证手机录音、试听、重录、提交；后台收录后再发布；撤下后公开播放地址返回 404；停用账号、撤销审核员和退出登录后均不能继续读取私人录音或修改审核状态。

## 当前测试版边界

- 每条 5 MiB，浏览器限制 20 秒，每 IP 每小时 10 次提交；服务端限制字节和检查容器签名、时长字段，尚未完整解码校验真实时长。大范围开放前补充完整音频验证及防机器人策略。
- 音频和 D1 无跨服务事务；失败会尝试清理文件，网络故障仍可能留下孤立对象，上线前需对账。
- 测试数据清理需同时清理语音 D1 和对应 R2 音频、签名；有外键约束时先清 voice_signatures 和 voice_audit_log，再清 voice_messages，不能只删消息表。当前没有自动清理操作。
- 录音权限必须在 HTTPS/localhost 获取；微信内置浏览器不支持时可用 Safari/Chrome 或上传音频。

参考：https://developers.cloudflare.com/pages/functions/bindings/
