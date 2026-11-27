# 语音留言测试

只部署 `voice-test` 分支；不要合并 main 或修改正式域名。

## Cloudflare Preview 配置

绑定：
- VOICE_DB → aircans_voice_message
- VOICE_FILES → aircans-letter-voice-beta（保持私有，不开启 r2.dev/公开域名）

在新的语音 D1 数据库执行 `setup/cloudflare-voice-database.sql` 一次。不要在文字留言数据库执行。

Preview → 变量和密钥：
- RATE_LIMIT_SALT：Secret，至少 32 字节随机值；可在本机终端运行 `openssl rand -hex 32` 生成，勿提交 Git。
- OWNER_EMAIL：唯一语音管理员邮箱。
- ACCESS_TEAM_DOMAIN：团队域名，例如 your-team.cloudflareaccess.com，不带 https://。
- ACCESS_AUD：下面语音管理 Access 应用的 Application Audience (AUD) Tag。

上传只依赖第一项密钥；审核需要后三项。保存后重新部署 voice-test，现有部署不会自动获得新配置。

## 管理员登录

Cloudflare Zero Trust → Access → Applications，新建 Self-hosted 应用；同一个应用添加两个公共访问路径：

- voice-test.aircansbeta.pages.dev/voice-admin.html
- voice-test.aircansbeta.pages.dev/api/voice/admin/*

Allow 策略只包含 OWNER_EMAIL 对应邮箱。不要增加 Everyone/Bypass 策略。页面和 API 必须在同一个应用里，使用同一 AUD。用邮箱验证码或已有身份源登录。后端也校验 Access 签名、有效期、AUD 和邮箱；绕过页面直接访问 API 不能取得私人录音。

Pages 可能将 .html 重定向成无后缀路径：同一 Access 应用也加入 `voice-test.aircansbeta.pages.dev/voice-admin`。

## 测试入口

- https://voice-test.aircansbeta.pages.dev/voice.html
- https://voice-test.aircansbeta.pages.dev/voice-admin.html
- https://voice-test.aircansbeta.pages.dev/api/voice/config （只返回配置是否存在，不返回密钥）

手机浏览器必须使用 HTTPS；微信内置浏览器不支持录音时改用 Safari/Chrome，或上传录音文件。

验收：录音→停止→试听→重录→提交；默认私人；管理员收录后，用户勾选允许公开的录音才可再发布；撤下后刷新公开页及旧音频地址验证失效。已下载的声音无法追回。

## 实现范围

- 独立 API、D1、私有 R2；不依赖原文字 DB/PHOTOS。
- 每条 5 MiB、浏览器限制 60 秒；每 IP 每小时 10 次提交，IP 经加盐散列存储。
- 服务端限制请求体和文件字节，检查容器签名与时长字段；尚未服务端完整解码核验真实时长。此阶段是小范围功能测试，不是开放投稿版本；公开开放前应补完整音频校验及防机器人策略。
- 审核动作有版本冲突保护与审计记录。公共播放按当前发布权限鉴权，支持 Range 拖动，不缓存私人音频。
- 音频文件和 D1 无跨服务事务；插入失败会尝试清理文件，网络故障仍可能留下孤立对象。正式上线前应对账清理。
- 本地预览 `node scripts/serve-voice.mjs` 仅绑定 127.0.0.1，使用独立 .voice-local 数据及本地管理身份；不会上传本地数据。
- 测试数据清理需同时清理语音 D1 中的审计/消息/限流记录与对应 R2 对象，不能只清数据库。当前没有自动清理或删除操作，避免误删。

官方文档：
- https://developers.cloudflare.com/pages/functions/bindings/
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
