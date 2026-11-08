# 粉丝寄语：本地预览与 Cloudflare 配置

当前新增功能：站内 `#messages`、最多 1000 字＋1 张选填照片、四个文字章节和独立的手写信与手绘入口、按章节显示填写提示、选择是否公开及昵称/匿名署名、填写后直接提交、待审核提交、审核后公开、图片权限检查、多人审核、操作记录、主管理员管理审核员与导出文字、图片 ZIP / 记录 JSON。

本仓库为内测版代码。D1/R2/Access 资源需在自己的 Cloudflare 账号中创建和绑定，Turnstile 为可选项。参考站的真实投稿、图片、账号与 PDF 没有迁入；当前支持管理员生成图文 PDF，不包含点赞、回复或粉丝账号。

## 本地体验

在正式仓库目录，用 Node 24（使用内置 SQLite，无需安装依赖）：

```sh
node scripts/serve-letters.mjs
```

- 粉丝入口：`http://127.0.0.1:4178/#messages`
- 管理入口：`http://127.0.0.1:4178/admin/`
- 本地测试身份：`owner@aircans.test`，无真实登录，只监听本机。
- 测试数据保存在 `.letters-local/letters.sqlite`，照片在 `.letters-local/photos/`。此目录已忽略，不能上传。
- 本地启动时自动应用尚未执行的章节迁移，保留原测试留言。
- 本地与线上使用同一份 API 逻辑；本地启动器注入测试身份并跳过 Turnstile；线上是否启用 Turnstile 由服务端密钥配置决定。线上入口不读取任何本地登录开关，也不信任邮箱请求头。
- 普通 `python3 -m http.server` 只能查看前端，不能提交或审核。

## 朋友内测：建议单独的 Pages 项目

GitHub 保存代码；Pages 提供朋友能打开的链接并运行 Functions；D1 保存留言/审核状态；R2 保存图片。GitHub 仓库可以保持私有，朋友不需要 GitHub 账号。不要使用 GitHub Pages 代替这里的 Pages Functions。

1. 内测代码使用独立仓库 `https://github.com/ywqqwq/aircansbeta`，默认部署分支为 `main`。不要把 `.letters-local/`、密钥或本地照片上传。
2. GitHub Settings → Applications → Installed GitHub Apps → Cloudflare Workers and Pages → Configure，在 Only select repositories 中加入 `aircansbeta` 并保存。回到 Cloudflare Workers & Pages → Create application → Pages → Connect to Git，选择 `ywqqwq/aircansbeta`；新项目建议名 `aircans-beta`，Production branch 选 `main`。这里的 Production 只是独立内测项目的默认部署。
3. Framework preset 选 None，Build command 填 `node scripts/prepare-site.mjs`，Build output directory 填 `.site`。根目录为这个仓库根。不能用控制台拖拽静态文件代替 Git 构建 Functions。
4. D1 SQL database → Create database，建议名 `aircans-letters-beta`。打开新库 → Console，复制 `setup/cloudflare-new-database.sql` 的全部内容，Execute 一次。它仅用于空库，创建全部表/索引/触发器并登记 0001～0003。不要再重复执行这些旧迁移。可执行 `SELECT name FROM d1_migrations ORDER BY id;` 检查三条记录。
5. R2 Object Storage → Create bucket，建议名 `aircans-letter-photos-beta`，保持私有，不启用 r2.dev 或公开域名。
6. 测试 Pages 项目 Settings → Bindings → 选 Production 环境，添加 D1 binding：变量名 `DB`，选择测试数据库；添加 R2 binding：变量名 `PHOTOS`，选择测试桶。大小写必须一致。修改后重新部署。
7. 在 Pages 的 Variables and Secrets 添加 `RATE_LIMIT_SALT`，使用随机长字符串并设为加密 Secret。内测可以先不创建 Turnstile，两项 `TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY` 都不填写即可直接投稿。以后需要启用时，在 Turnstile 创建 Managed 组件、允许实际网站域名，同时填入两项密钥并重新部署；只填一项会提示配置不完整。频率限制、同源校验、图片限制和管理员审核始终保留。
8. 只保护后台，前台保持公开：在同一个 Access 自托管应用中加入实际域名的 `/admin`、`/admin/*`、`/api/admin`、`/api/admin/*` 四条路径，设置 Allow 邮箱名单。不要添加不带路径的整个生产域名。填写该应用的 `ACCESS_AUD`、团队域名 `ACCESS_TEAM_DOMAIN` 和你的 `OWNER_EMAIL`。朋友需同时加入 Access 邮箱名单和后台「共同管理」才能审核。
9. 重新部署成功后，将实际测试域名加 `/#messages` 发给朋友；任何拿到链接的人都可以投稿，管理入口为同一域名 `/admin/`，仅管理员登录后可使用。
10. 用一条测试留言验证：提交成功、后台待审核、公开且通过后寄语墙可见、不公开且通过后仍不可见。旧本地测试数据不会自动进入线上数据库。

如果不新建项目，也可以使用原项目的非主分支 Preview deployment，但必须在 Preview 环境绑定独立测试 D1/R2，并配置 Access；启用 Turnstile 时还需允许预览域名。单独项目的固定地址更便于朋友内测。

手动建库文件与正常迁移两条初始化路径二选一；已有数据库只能根据实际迁移记录升级。该 SQL 未在你的 Cloudflare 账户执行，需你手动操作。

## 第一次上线

先核实 Cloudflare Pages 实际项目名称、Git 集成、分支和域名。不要把旧 ZIP 上传说明当作当前配置。

1. 在自己的 Cloudflare 账号创建 D1 数据库（建议 `aircans-letters`）；使用 Wrangler 迁移运行器按顺序应用 `migrations/`：`npx wrangler d1 migrations apply aircans-letters --remote`（先配置对应数据库名/ID）。若此前手动执行过部分迁移，则先核实迁移记录，只补齐后续未执行的迁移，避免重复重建；0002 需在一个事务内完成，保留已有留言与审核记录。
2. 创建 R2 标准存储桶（建议 `aircans-letter-photos`），关闭公开访问、r2.dev 和公开自定义域名。仅通过 Functions 读取照片。
3. 在 Pages 生产环境绑定 D1 为 `DB`、R2 为 `PHOTOS`。
4. 设置 `RATE_LIMIT_SALT`。Turnstile 可选：两项密钥都留空时不要求人机验证；同时配置时自动启用，允许实际提交域名，例如 `aircans.top`，且不用测试 key。
5. 配置 Cloudflare Access，使用邮箱验证码或已有身份提供方，只允许主管理员和指定朋友邮箱。使用同一个自托管应用覆盖 `aircans.top/admin`、`aircans.top/admin/*`、`aircans.top/api/admin/*`，根据控制台路径配置实际测试。保存该应用的 AUD。若用多应用，各 AUD 必须调整服务端支持；当前只接受一个 AUD。
6. 在 Access 身份层允许朋友邮箱后，由主管理员进入后台“共同管理”添加同一邮箱。两层都通过才能审核。后台撤销权限后，仍存续的 Access 登录也无法继续操作。
7. Pages 构建命令：`node scripts/prepare-site.mjs`；输出目录：`.site`；仓库根目录保持正式项目根。Functions 位于根目录 `functions/`，由 Pages Git 构建打包。
8. 预览环境必须使用独立 D1、R2 和测试密钥，或不配置（接口会关闭）。不要把生产绑定复制给任意 PR 预览。
9. 提交推送后验证正式域名的部署结果，不把 Git 成功当作上线成功。

| 变量 | 内容 | 类型 |
| --- | --- | --- |
| `OWNER_EMAIL` | 主管理员邮箱，小写 | 环境变量（后端） |
| `ACCESS_TEAM_DOMAIN` | `团队名.cloudflareaccess.com`，不含协议或路径 | 环境变量 |
| `ACCESS_AUD` | 上述 Access 应用的 audience tag | 环境变量 |
| `TURNSTILE_SITE_KEY` | 可选，启用验证时与 secret 成对配置 | 环境变量，可返回给前端 |
| `TURNSTILE_SECRET_KEY` | 可选，启用验证时与 site key 成对配置 | 加密 secret |
| `RATE_LIMIT_SALT` | 随机高强度字符串，用于匿名化限流标识 | 加密 secret |

密钥只在 Cloudflare 控制台配置，不能写进网页、Git 或本说明。D1/R2/变量修改后重新部署，使绑定生效。原 Pages 域名和其他域名不一定触发 Access 登录界面，但所有管理 API 都会验证签名、issuer、AUD、有效期与当前角色，不能绕过权限读取内容。用于管理的域名必须正确配置 Access。

## 界面与章节

寄语页按用户提供的截图使用浅蓝色背景、海蓝色按钮、左文右封面和爱心标识，复用 aircans 顶部导航；底色混合原海洋背景的低透明度图层，仅寄语页隐藏水母。封面原图保存在 `assets/letters/cover.png`，图标保存在 `assets/letters/logo-heart.svg`。

文字章节：同频共振的音乐、满怀期待的相遇、关于你、系一只心愿气球；另设「手写信与手绘」入口，ID 和一张图片必填，附言选填（最多 1000 字）。流程为封面 → 选择章节 → 填写并直接提交 → 成功弹窗与可下载 JPG 信笺 → 等待审核；图片可为照片或手写签名，合计一张。

## 公开意愿与署名

- 提交前勾选「将留言公开到平台」，默认不勾选、仅管理员可见；勾选后才显示「匿名展示」。公开意愿独立于审核状态保存。文字列表、数量、分页与图片 GET/HEAD 接口都只对外提供 `approved` 且 `visibility=public` 的记录。
- 不公开投稿在后台使用「通过并收录」，审核通过仍然私有；管理员审核接口不能覆盖投稿者的公开意愿。
- 昵称始终必填（1～30 字），并保存在现有 nickname 字段供管理员查看。公开时可选择展示昵称或统一署名「热气球」；公开接口对匿名投稿隐藏填写的昵称，审核后台显示填写的昵称及公开署名方式。历史匿名投稿没有保存原昵称，继续显示「热气球」，无需迁移或重新建表。正文和图片内的身份信息不自动去除。
- 已移除单独的授权勾选框；点击提交保存所选公开方式和署名方式。后端不要求或伪造 `consent=yes`。历史字段 `consent_version` 对新投稿记录为 `2026-11-08-submit-v6`，表示提交界面版本，不表示勾选过旧授权文案。既有投稿保留原设置。
- 新增迁移 `0003_letter_privacy.sql`，应在 0001、0002 之后执行；本地启动自动应用并保留既有记录。
- 大家的寄语按时间统一展示，不再显示章节筛选；章节仍用于投稿引导与后台整理。

## 产品规则

- 昵称 1～30 个 Unicode 码点，寄语 1～300 个码点；不按 UTF-16 长度误算中文扩展字和单个 emoji。多码点组合 emoji 按多个码点计数。
- 每次最多一张图；前端支持 JPG/PNG/WebP，原图最多 12 MB、4000 万像素，压缩到最长边 1600px、JPEG 不超过 1 MB，并通过 Canvas 重编码移除原始 EXIF 元数据。HEIC 需要先转格式。
- 后端独立校验大小、文件签名、类型、字数、公开意愿和署名、启用时的 Turnstile hostname/action、同源请求与每 IP 每小时 10 次提交尝试。文字按纯文本展示。
- 免登录只能限制每条，不能严格保证一人一次。确认失败时同一个请求标识可重试，避免网络超时导致重复投稿。
- 本轮上限为 1000 条投稿（含无照片和被拒绝的投稿），数据库触发器负责并发保护。满额会明确提示，之后需要主管理员决定下一轮规则。
- 待审核 → 已通过 / 已拒绝；已通过 → 已下架；已拒绝 / 已下架 → 待审核。恢复展示须重新审核。
- 图片桶保持私有；公开图片每次检查当前审核状态与投稿者的公开意愿并使用 `no-store`，待审核/拒绝/下架返回 404。不要给 `/api/*` 添加 CDN 强缓存规则。已被访客下载或截图的内容无法追回。
- 主管理员可以管理审核员、导出数据；审核员可以看全部状态、审核、下架、查看操作记录，无永久删除或导出权限。
- 没有自动删除拒绝投稿，避免误删。上线后根据实际需求决定留存时间和清理策略。存储故障可能留下无数据库归属的 R2 对象；定期对照导出进行孤立对象巡检，不能仅靠公开状态判断删除。

## 发布文件边界

必须使用 `.site` 输出，不能发布仓库根目录。准备脚本只复制明确的网页文件、寄语封面/爱心图标和 Git 已跟踪图片；本地 SQLite、照片、脚本、迁移、Git 信息与密钥不会进入输出。

`_routes.json` 只把 `/api/*` 送给 Functions，原网站资源继续走静态 Pages。`_headers` 的静态规则不会代替 API 的鉴权与缓存响应头。

## 验证与备份

```sh
node --test tests/letters.test.mjs
node scripts/prepare-site.mjs
git diff --check
```

上线验收：真实邮箱登录、未授权邮箱拒绝、朋友审核员角色、撤销后失效、真实手机照片压缩/上传、未配置 Turnstile 可提交 / 配齐后验证生效、审核前文字和照片均不可公开访问、审核后展示、下架后图片 404、两名管理员同时操作冲突、失败重试不重复保存。浏览器中的访问体验不能仅凭接口测试认定通过。

后台「导出文字和图片 ZIP」包含所有审核状态和非公开寄语，以每 50 条一包下载。解压整个 ZIP 后打开 index.html 可离线查看寄语与对应图片；letters/ 下每条寄语独立保存 letter.txt 和 photo 图片，letters.json 保留字段及相对路径。图片下载失败时整包提示重试，不输出缺图备份。请保存所有分包。

ZIP 使用网站存储的投稿图片（上传时已压缩），不是上传前原始大图；JSON 单独导出不含图片文件。两种导出都不会删除数据。ZIP 是寄语内容备份，不含审核员名单、完整操作日志等数据库表；系统恢复仍建议定期导出完整 D1 并备份 R2。当前版本未创建自动备份任务。

官方资料：
- https://developers.cloudflare.com/pages/functions/bindings/
- https://developers.cloudflare.com/pages/functions/get-started/
- https://developers.cloudflare.com/d1/worker-api/d1-database/
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

信笺 JPG 在浏览器中生成，包含本次提交的署名、章节、正文及可用附图；不额外上传图片副本。提交成功不代表已公开；弹窗保留审核与公开状态说明。

内测参考：[D1 控制台建表](https://developers.cloudflare.com/d1/get-started/)、[Pages Git 集成](https://developers.cloudflare.com/pages/configuration/git-integration/)、[保护固定 pages.dev 域名](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain)。

## 到哪里查看和审核留言

- 内测网址为 `https://aircansbeta.pages.dev/`，投稿入口为 `/#messages`，管理入口为 `/admin/`。
- D1/R2 建好并绑定、数据库已初始化后，还需要 `RATE_LIMIT_SALT` 才能投稿；Turnstile 两项密钥现在可都留空。
- 后台在线登录需完成 Access 配置，以及 `OWNER_EMAIL`、`ACCESS_TEAM_DOMAIN`、`ACCESS_AUD` 三项变量。进入后台会默认显示「待审核」，可看文字和照片，点击「通过并公开」或「拒绝」。不公开投稿显示「通过并收录」，审核后仍不会公开。
- 将管理入口加入浏览器书签或手机主屏幕，就能直接进入审核。朋友一起审核需先加入 Access 邮箱允许名单，再由主管理员在「共同管理」中添加邮箱。
- 暂未配置后台登录时，可在 Cloudflare 的 D1 数据库 → Tables → letters 查看已收到的文字和状态；图片保存在私有 R2。日常审核应使用网站后台，让操作记录和并发检查正常执行。

前端进入填写页时重新读取投稿配置；关闭 Turnstile 时不加载或渲染验证组件，开启时只接受非空字符串公钥。加载失败可重试，过时的异步任务不会覆盖新配置。

成功弹窗不显示投稿编号；数据库内部标识仍用于审核、图片关联和防重复提交。寄语页共用导航在此板块使用浅蓝色半透明底色，与蓝色海洋背景衔接。后台提供「导出文字和图片 ZIP」及「仅导出记录 JSON」；ZIP 含对应图片，JSON 仅含记录与图片存储标识，两者均不会删除 R2 图片。

## 图文 PDF 寄语册

主管理员进入 `/admin/`，在导出区域选择 PDF 收录范围，点击「生成图文 PDF」。完成后可预览或下载一个包含封面、页码、全部所选寄语及对应照片的 A4 PDF。文字过长或换行较多时自动续页，照片保持比例。

- 默认「全部投稿」包含待审核、已通过、已拒绝、已下架和非公开投稿，仅供管理员留存。
- 「仅已通过且允许公开」同时要求 `status=approved` 和 `visibility=public`。
- PDF 按所选署名展示，匿名统一使用「热气球」，不写入原昵称或审核操作人员邮箱。原始昵称仍可在管理员后台及 JSON / ZIP 备份中查看。
- 页面由浏览器本地排版后嵌入 PDF，中文、表情及图片随文件保存；文字为图像，不能直接选中复制，也不提供全文搜索或屏幕阅读器文本层。可编辑文字及独立图片请使用 JSON / ZIP 导出。
- 逐张获取受保护的图片、逐页生成，支持进度提示和取消；缺图、失效登录或解码失败会终止，不生成不完整 PDF。浏览器内存保护上限为 250 MB，超出时可缩小收录范围或使用 ZIP 分包。大量投稿建议用电脑。
- 不新增云端存储、数据库迁移或第三方服务，不修改任何寄语状态。仍沿用仅主管理员可导出的权限。

## 2026-11-08：地区、时间与蓝色主题

投稿上限改为 1000 个 Unicode 码点，前后端一致；服务端统一换行符，避免 multipart 的 CRLF 让边界长度误超限。投稿时间由服务端生成，详情与后台以北京时间显示。所在地选填，国内省级地区 / 海外国家地区列表由服务端提供并校验，明确标注「自选」，不进行 IP 地理定位。公开投稿的所选地区随寄语公开，私有投稿仍只供管理员查看。旧投稿保留原时间，所在地留空。

新版 API 首次使用每个数据库绑定时检查 `letters.region`，若不存在，仅执行 `ALTER TABLE letters ADD COLUMN region TEXT NOT NULL DEFAULT ''`。此兼容升级不重建表、不修改旧寄语或图片；并发实例重复执行时会重新检查列是否已存在，失败会重试，不缓存失败结果。新库初始化脚本已含该列，无需额外手动操作。

图文 ZIP、JSON、PDF 同步包含所在地；匿名署名规则保持不变。寄语墙以摘要展示，点击「阅读完整寄语」查看完整文字、时间、地区与照片。信笺及 PDF 延续淡蓝、海蓝配色。


## 四个文字章节与手写作品

旧「值得纪念的时刻」和「巡演过程中想说的话」统一展示为「满怀期待的相遇」；旧「自由发言」展示为「系一只心愿气球」。原正文、图片、状态及审核日志保留。

服务端首次使用数据库绑定时自动补充 `submission_type` 列，默认 `letter`；新库初始化脚本也已包含，无需重新建表或重复执行旧迁移。作品以 `submission_type=artwork` 保存，内部 `category=free` 兼容既有约束；API、后台及导出统一将其章节标记为 `artwork`。旧 `tour` 记录保留原存储值，对外映射为 `moments`，合并查询同时包含这两个历史值。

手写作品必须填写 ID（保存于 nickname 字段）及上传一张图片，附言允许留空，不采集所在地。图片沿用格式验证、压缩和权限检查；所有有效投稿先存储为待审核，仅「审核通过且同意公开」才会公开。匿名作品公开署名为「热气球」，原 ID 仅后台和管理员原始备份可见。作品及对应图片同时纳入 PDF、ZIP 和 JSON 记录导出。

将 `aircans.top` 绑定到这个 Pages 项目后，在现有 Access 应用中追加 `aircans.top/admin`、`aircans.top/admin/*`、`aircans.top/api/admin`、`aircans.top/api/admin/*`，保留旧域名规则和原邮箱策略。同一应用的 AUD、团队域名与主管理员变量无需修改；如使用 `www.aircans.top` 访问后台，也为该主机名补齐路径。


## 2026-11-08：收录与公开分开、制作素材包、清晰版与预览图

- 用户的 `visibility` 表示公开意愿；`published` 表示管理员是否公开；`status=approved` 表示已收录。只有已收录、用户允许公开、管理员确认公开三项同时成立，文字和图片才能对外展示。取消公开不取消收录；不收录会停止公开，但保留后台记录。
- （历史方案，已由下方“先收录，再管理公开”替代）新投稿界面说明文字与图片用于送给艾热的小册子，提交时记录 `booklet_consent=1` 及 `2026-11-08-booklet-v1`。旧投稿默认为用途待确认，包括旧私密投稿，不自动进入制作导出。管理员确实向投稿人确认后，可在审核对话框或「确认入册用途」操作中登记，记录操作人员与时间。
- 自动补充 `published`、`booklet_consent`、`preview_key`、`preview_type`，不重建旧表，不覆盖历史审核记录。旧 `published=NULL` 按原状态与用户意愿维持已有公开行为；新投稿显式设为 0。新增同状态公开/用途变化的审计触发器。无需重新建表或新建 Cloudflare 资源。
- （历史方案）管理后台默认素材包及 PDF 只选择已收录且确认入册的投稿，包含允许入册但不在网站公开的内容。待审核、不收录及旧用途待确认的投稿不进入默认制作稿。全部投稿 ZIP / JSON / PDF 备份仍单独可选，仅主管理员导出。
- 制作 ZIP 按四个文字章节加手写作品分目录，每份投稿配对 `letter.txt` 与清晰版 `photo.jpg`，并提供离线 `index.html` 与结构化 `letters.json`。每 20 条一包；匿名记录在制作素材中统一署名热气球，不带原 ID、审核员邮箱等管理字段。备份模式仍保留原始字段。
- 上传源文件最多 12 MB、4000 万像素。浏览器保留像素尺寸并重新编码为清晰版 JPEG（最高 8 MB），另生成最长边 900 像素、最多 256 KB 的预览图。重新编码去除原文件元数据；这是清晰留存版，不是原文件的逐字节副本，JPEG 有损压缩；图片过大而无法满足上限时会提示重选。
- R2 中 `letters/<id>` 保存清晰版，`letters/<id>-preview` 保存预览版。服务端分别校验大小/格式，提交失败清理无主图片，重试不重复保存。列表请求预览版，点开及导出使用清晰版；两种尺寸都检查当前状态和公开意愿，图片接口仍不允许公共长缓存。旧图片没有预览版时回退到已有图；旧压缩图片无法恢复丢失的细节。
- 手写作品在寄语墙按完整比例显示，取消 270 像素高度限制，图片仍懒加载。点击可加载清晰版；文字寄语继续使用摘要。

## 表单文案与所在地搜索

所在地改为「不填写 / 国内省份地区 / 海外国家地区」分级选择。海外初始显示常用地区，可按中文名称或代码搜索完整列表；搜索不覆盖已选值，切换分组或不填写会清空旧地区。API 的地区格式、校验与历史数据不变。

（本节记录上次修改；管理员确认入册步骤已由后续“先收录，再管理公开”取消。）按站点负责人要求，移除表单的小册子说明和成功弹窗中的审核/入册长提示。公开选项提示固定为「允许管理员审核后公开留言和图片」，公开意愿仍以复选框是否勾选为准。新前端不再发送 `bookletConsent=yes`，新投稿保留管理员确认入册步骤，避免将没有看到用途说明的提交标记为已确认。管理员确认流程不变，状态文案统一为「入册用途待确认」，不再仅称为旧投稿。

图片上限仍为源文件 12 MB / 4000 万像素、清晰版 8 MB、预览图 256 KB，上传提示已明确标注。保存清晰版时保留像素尺寸但重新编码为 JPEG，并非逐字节保存原文件。手写作品表单顺序、后台审核布局与流程本次不调整。

所在地控件现移至公开/匿名设置之后、提交按钮之前。只保留分组下拉框和一个带候选建议的地区输入框；输入完整名称或代码会匹配已有地区编码，部分名称需选择完整候选，不匹配时提示修正或留空。移除了 IP 定位与系统记录时间的说明。历史地区数据与服务端校验不变。


## 2026-11-08：先收录，再管理公开

- 手写信与手绘的填写顺序改为 ID → 作品图片 → 附言 → 公开设置；普通寄语仍先填写文字。
- 后台主入口为待审核、已收录、不收录；待审核只提供收录或不收录。已收录中可按待公开、已公开、已下架、不公开筛选。
- 仅投稿人允许公开的已收录内容提供公开按钮，下架保留收录，可重新公开；不收录可移回待审核。旧版 hidden 记录保留在历史下架入口重新审核，不自动改变旧审核结果。
- 收录即进入制作素材范围，不再以 booklet_consent 作为额外导出条件，也不再提供确认入册用途按钮。原有历史字段及记录保留，不伪造用户同意。已收录的私密、匿名与下架投稿均可导出；匿名制作素材仍署名热气球。全部投稿备份范围不变。
- 新增 ever_published 字段以区别从未公开和已下架。现有数据库由服务自动补列，从当前公开状态及已有操作记录恢复；无需手动建表。新数据库初始化 SQL 同步。现有旧版审核 API 保持兼容，新后台通过两步操作完成收录与公开。


## 2026-11-08：双栏工作台、PDF 翻页预览与独立账号

后台采用左侧审核、右侧寄语合集预览。选定 PDF 范围后点击“生成预览”，可翻页、输入页码、打开 PDF 或下载。预览页使用 PDF 的同一份页面图像；审核变更会使当前预览过期，需重新生成。PDF/ZIP/JSON 仍仅主管理员可用，审核员只处理投稿。手机按上下布局展示。

### 启用账号密码登录（保留邮箱作为备用入口）

1. 先按现有邮箱方式进入 `/admin/`。展开“共同管理”，在“账号密码”中先为 `OWNER_EMAIL` 对应邮箱创建自己的登录账号。
2. 朋友先加入“审核员名单”，再为相同邮箱创建独立登录账号，手动将初始密码告知本人。密码至少 15 个字符，朋友首次密码登录必须改密；系统不会发送密码邮件。重设密码、停用账号、撤销审核员权限都会撤销相应旧密码会话。
3. 在现有 Cloudflare Access 应用的公共主机名规则中，先添加该站点的 `/api/auth/access` 路径。使用当前应用即可，不要改变 `ACCESS_AUD`。若有多个域名，分别添加。
4. 将该应用原来覆盖的 `/admin`、`/admin/*`、`/api/admin`、`/api/admin/*` 规则移除，并确认没有其他整站或通配规则继续拦截这些路径。不要删除应用，保留 `/api/auth/access` 的邮箱 Allow 策略。现在后台 API 由服务器验证 HttpOnly 会话，未登录访问无法读取、审核或导出。
5. 打开 `/login.html` 使用独立账号密码登录。无需将密码登录的朋友加入 Access 邮箱名单；若希望他也能用邮箱备用登录，则仍需加入 Access 允许名单。邮箱备用登录按钮访问 `/api/auth/access`，通过 Access JWT 校验后进入后台。

数据库自动新增 `admin_accounts`、`admin_sessions`、`admin_access_sessions`、`admin_account_audit`，无需手动执行 SQL。没有默认账号、公开注册或默认密码。新的公开静态文件仅为登录表单、样式和后台界面，不含投稿数据或凭据。

密码会话固定 12 小时（不自动续期），退出登录立即撤销当前会话。邮箱桥接会话为 1 小时，仍可从备用邮箱入口重新登录。审核员权限每次请求都会复查，撤销后不允许继续操作。停用“密码账号”不改变独立的邮箱审核员授权；要同时撤销两种登录权限，请在审核员名单中撤销。

密码使用每账号随机盐 + PBKDF2-SHA256（100,000 次，适配 Workers 的单次迭代限制）+ 数据库外的 HMAC pepper；未保存明文。优先使用 Secret `AUTH_PASSWORD_PEPPER`，未提供时使用已配置的 `RATE_LIMIT_SALT`，并做认证用途域隔离。创建首个账号前可设置独立随机 pepper；已有账号后请勿随意更改所用 pepper，否则需通过邮箱入口为账号重设密码。会话 token 以 SHA-256 摘要保存于 D1，浏览器使用 Secure / HttpOnly / SameSite=Strict Cookie。登录按来源与账号分别限流，状态变更校验 Origin 与自定义请求头。

参考：[Cloudflare Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/)；[Workers PBKDF2 限制](https://github.com/cloudflare/workerd/issues/1346)；[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)。100,000 次低于 OWASP 单独使用 PBKDF2 的推荐工作因子，因平台上限使用额外服务端 pepper、长密码和在线限流；后续可迁移到专用身份服务。

## 2026-11-08：分页面审核、章节目录与签名限制

- 后台改为“待收录 / 已收录 / 不收录 / PDF”手动切换，PDF 不再与审核列表并排。PDF 页仍仅主管理员可用；切换页面保留已生成预览，审核变动后提示重新生成。
- PDF 采用封面 → 章节目录 → 分章正文。顺序为同频共振的音乐、满怀期待的相遇、关于你、系一只心愿气球、手写信与手绘；历史 tour 归入相遇章节。章内按投稿时间排列，目录显示含续页和图片页的实际页码范围，与 PDF 阅读器一致。
- 四个文字章节仅提供可选“手写签名”，原始选图和服务端接收文件均不超过 512 KiB（界面标注 0.5 MB），超限提示先裁剪。切换作品与文字类型时清除已选图，避免沿用不符合限制的作品图。
- 手写信与手绘仍使用原有作品图片规则（原始选图 12 MB，保存清晰版最大 8 MB），历史图片、寄语及导出不受新签名限制影响。无需数据库迁移或新增配置。
