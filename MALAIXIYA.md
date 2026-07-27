# 大马华人圈 Rhex 维护说明

这个私有仓库保存 `malaixiya.my` 实际使用的 Rhex 源码版本。通用修复先提交到公开 fork，再向官方仓库发起 Pull Request；本站专属改动只保留在这里。

## 仓库关系

- `origin`: `https://github.com/Guyi888/rhex-miya.git`
- `upstream`: `https://github.com/lovedevpanda/Rhex.git`
- 公开贡献仓库: `https://github.com/Guyi888/Rhex.git`

## 维护原则

1. 站点设置、栏目、用户和内容保存在数据库，不提交到 Git。
2. 优先使用 Rhex 原生功能和原生插件；插件能够实现时不修改核心源码。
3. 通用 Bug 修复独立提交，并优先贡献给上游。
4. 本站专属源码改动保持小而独立，便于后续同步官方更新。
5. `.env`、数据库、上传、备份、运行时插件数据和凭据不进入仓库。

## 同步上游

```bash
git fetch upstream --tags
git checkout main
git rebase upstream/main
pnpm install --frozen-lockfile
pnpm run prisma:generate
pnpm run typecheck
pnpm run lint
pnpm run test
pnpm run build
git push origin main --force-with-lease
```

出现冲突时逐项核对本站提交，不直接覆盖上游文件。通用修复被官方合并后，应在同步时删除对应的重复提交。

## 版本与镜像

正式部署使用不可变版本标签，例如 `v1.1.0-miya.1`。推送标签后，GitHub Actions 会构建 `ghcr.io/guyi888/rhex-miya:<tag>`；不要覆盖已经上线的版本标签。

当前线上容器仍使用服务器本地镜像。切换到 GHCR 前，先给服务器配置只读拉取凭据，再通过单独的发布步骤更新镜像标签并验证回滚。
