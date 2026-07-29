# OSS 视频上传

作者：Miya

为 Rhex 原生帖子和评论编辑器增加 MP4 上传入口。插件不实现存储、不保存云密钥，也不修改 Rhex 核心源码。

## 工作方式

1. 浏览器先校验 MP4 文件大小和视频时长。
2. 文件通过 Rhex 原生 `/api/attachments/upload` 接口上传，因此沿用站点的登录、等级、VIP、扩展名、文件大小、频率和每日配额规则。
3. 插件只核验上传记录归属并读取 Rhex 生成的 `urlPath`。
4. 编辑器插入 `MEDIA::video::<URL>`，由 Rhex 原生 Markdown 渲染器输出 HTML5 视频播放器。
5. 帖子或评论正文保留完整 OSS URL，Rhex 附件引用扫描可正常识别，发布后的文件不会被当作孤儿附件清理。

## 默认限制

- 格式：MP4
- 文件大小、上传等级和每日配额：跟随 Rhex 后台设置

## 权限

- `api:public`：提供配置读取和上传记录解析接口
- `provider:register`：注册原生编辑器工具栏按钮
- `database:orm`：只读查询当前用户自己的上传记录
