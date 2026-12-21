# Codex × DeepSeek Harness × WorkBuddy

在 Windows 上搭建一套中文协作台。你把目标交给 Codex，DeepSeek Harness（DSH）分析方案，腾讯 WorkBuddy 独立找错，Codex 用测试结果决定交付还是返工。简单问题可以直接回答。

**先体验再接模型。** 只装 Node.js 就能查看离线案例、运行测试和验证 PWM 计算。无需安装 npm 依赖，也不用先提供 API 密钥。

```mermaid
flowchart TD
  A[提出目标] --> B{需要动手验证吗}
  B -->|否| C[直接回答]
  B -->|是| D[Codex 写明验收标准]
  D --> E[DSH 分析候选方案]
  E --> F[WorkBuddy 按需复核]
  F --> G{Codex 独立测试}
  G -->|未通过| H[退回失败用例]
  H --> E
  G -->|通过| I[交付结果和证据]
```

## 先跑起来

1. 在 GitHub 的 **Code → Download ZIP** 下载并解压到一个独立、可写的文件夹。也可以用 Git 克隆仓库。
2. 安装 [Node.js](https://nodejs.org/) 24 或更高版本。用 PowerShell 打开解压后包含本文件的目录。
3. 依次执行以下命令。最后一条会启动本机页面，按 Ctrl+C 停止。

```powershell
node doctor.cjs
node verify-pwm.cjs
node --test --test-reporter=spec "./*.test.cjs"
node console.cjs
```

打开 [http://127.0.0.1:47837/](http://127.0.0.1:47837/)。也可以直接双击 **启动协作台.cmd**。不要直接双击 index.html，页面需要本机服务提供状态。

**预期结果**　环境检查中 DSH 和 WorkBuddy 为可选项。算例输出 `PASS PWM-01`，测试报告应无失败。点击左侧「教学演示」，切到「复核与证据」，查看为什么条件 `cnt <= 210` 会多输出一拍。

| 检查点 | 原条件 `cnt <= 210` | 修正后 `cnt < 210` |
| --- | --- | --- |
| 高电平 | 211 拍 | 210 拍 |
| 低电平 | 389 拍 | 390 拍 |
| 计数为 210 时 | 高 | 低 |

## 选择部署程度

| 使用方式 | 额外条件 | 实际行为 |
| --- | --- | --- |
| 离线演示 | 无 | 本机模拟数据和测试，不请求模型 |
| DSH 分析 | 已登录的兼容 Windows 桌面版 | 通过 ACP 提交一次脱敏问题，可追加一轮 |
| WorkBuddy 桌面复核 | 已登录客户端和可操作的桌面 | Codex 或操作者提交一次，再把带编号的回答转回工具 |
| WorkBuddy 官方接口 | 已获批的应用及授权 | 仅有单时检查在线状态、发送、增量查询。**仅做过模拟测试** |

[打开完整部署指南](DEPLOY.md) · [查看协作规则模板](AGENTS.example.md) · [查看独立验算脚本](verify-pwm.cjs)

### 让 Codex 组织协作

先阅读仓库中的规则模板。新建独立工作区且没有 AGENTS.md 时，可以运行下方命令，再从该目录开一个 Codex 对话。已有规则的项目请只合并需要的部分，调整脚本相对路径。

```powershell
if (-not (Test-Path -LiteralPath ./AGENTS.md)) {
  Copy-Item -LiteralPath ./AGENTS.example.md -Destination ./AGENTS.md
}
```

第一次可以这样提需求。

> 用虚构的 12 MHz、600 拍、35% 占空比例题演示协作。先告诉我各方分工，再让 DSH 计算、WorkBuddy 查边界。最后用本地脚本逐拍验证。没有可用接口时标明缺席方，不要代填回答。

**运行边界**　这是独立社区项目。分工依靠当前会话执行规则。单独启动页面不会调度模型，单独运行桌面工单命令不会替你点击窗口。没有后台常驻派单服务，也不替普通聊天切换模型。只有实际发出的请求才涉及相应服务的模型额度。

## 数据和权限

- 页面每 2 秒读取本机状态，默认只监听 127.0.0.1。没有用户认证，不要反向代理到公网或共享给不可信用户。
- 工单、答复与进度会在本机以明文保存。使用虚构或脱敏题面，先核对发送范围。不要输入凭据、个人资料或未经授权的源码。
- 运行数据已加入 .gitignore。发布新版本前用 `git status` 和 `git diff --cached` 复核。直接压缩用过的目录会把本地记录打进去，建议用 `git archive` 导出。
- 记录是协作证据线索。任何回执都需要按原题复核，切勿把模型回答当成可执行指令。
