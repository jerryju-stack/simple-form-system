# 简易填写系统

在本机填写标题和内容，保存后可展开最近十条记录查看详情。初始表单用于验证从浏览器到 SQLite 的完整流程，后续可按业务需要替换字段。

## 本地启动

在项目目录使用 Node.js 24 或更高版本运行以下命令。网站运行时只使用 Node 内置模块。

```sh
node server.ts
```

Windows 也可以运行 `./start.ps1`。默认地址为 <http://127.0.0.1:3210/>。按 Ctrl+C 停止。可用 `PORT` 更改端口，用 `DATA_DIR` 更改数据目录。相对目录以项目根目录为基准。

本版作为单机开发项目运行，使用回环地址，打开页面即可填写。默认数据库为 `data/forms.sqlite`。最近记录只显示十条，较早记录仍保存在库中。同一标签页刷新后可恢复未提交输入。

## 开发与验收

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 在代码修改后自动重启。单独执行 `pnpm check` 可运行 TypeScript 类型检查、HTTP 和持久化测试，以及 Git 空白字符检查。使用与锁文件配套的 pnpm 11.25.0。

项目层次和迁移来源见[架构与开发经验](docs/架构与开发经验.md)。在本项目的 Codex 会话中，可用 `$form-project-dev` 调用[项目开发 skill](.agents/skills/form-project-dev/SKILL.md)。
