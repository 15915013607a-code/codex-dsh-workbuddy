# Windows 部署与复测

建议先在独立目录完成 [README 的离线演示](README.md)。本项目使用 Node.js 内置模块。所有命令从仓库根目录执行，PowerShell 窗口先设置标准输入编码。

```powershell
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
node doctor.cjs
```

环境检查仅查看文件与端口，不能验证登录。参考环境为 Windows、Node.js 24、DeepSeek Harness 桌面自带命令行 0.3.0-rc.4 和 WorkBuddy 5.13.2。其他版本可能改变安装目录、模型名称或桌面按钮。

## 1. 接入 DeepSeek Harness

从 [DeepSeek Harness 项目](https://github.com/deepseek-ai/deepseek-harness) 了解客户端，在支持 ACP 的 Windows 桌面版完成登录。程序默认寻找当前用户本地应用目录下的 Programs/DeepSeek Harness。若安装在其他位置，把当前 PowerShell 会话的 DSH_HOME 设为包含 DeepSeek Harness.exe 的可信目录。

只在同意把示例问题发给该服务后执行。以下示例在同一会话发送两轮，会使用服务额度。

```powershell
@(
  '时钟12 MHz，计数0到599，目标占空比35%。请计算频率和高拍数。'
  '补充 cnt 为0、209、210、599时各自的正确输出。'
) | node dispatch.cjs normal
```

- normal 默认请求 DeepSeek-V4.1-Flash，complex 默认请求 DeepSeek-V4-Pro。可在当前会话用 DSH_NORMAL_MODEL 和 DSH_COMPLEX_MODEL 设置客户端实际提供的模型显示名。若出现 MODEL_NOT_OFFERED，检查输出的 choices。不要假定已切换成功。
- 适配器依赖桌面包内的入口，升级后若无法启动，先核对安装方式和版本。它使用独立的临时工作目录和 [限制工具的会话配置](text-only.yml)。这不能代替系统级隔离。
- 每轮问题限单行，最多 2400 个字符。每轮回答等待约 65 秒。只想发一轮时只传一行。超时不会自动重发，客户端退出不保证远端停止计费。
- 保存 TASK 后的编号。默认本地日志只记状态、模型和耗时，终端仍会打印答案。仅对适合保留的内容追加 --show-summary，最多记录题面和回答各 650 个字符。

## 2. WorkBuddy 桌面按需复核

安装并登录 [WorkBuddy](https://www.workbuddy.cn/)。使用新任务、默认权限，不附加文件或目录。不要设周期任务。检查没有其他自动化同时读取本收件箱。

**先执行状态检查，只有 IDLE 且有实际需要时才执行下一段。**

```powershell
node wake.cjs status
```

```powershell
$job = '一周期从0数到599。目标35%，cnt <= 210 是否多一拍？' | node wake.cjs post desktop | ConvertFrom-Json
if ($job.status -ne 'DESKTOP_READY') { throw '检查原工单，停止派发' }
$id = $job.id
$job.content
```

1. 将完整 content 填入 WorkBuddy 空白新任务。可以由已获授权的 Codex 桌面操作工具完成，也可以自行操作。遇到草稿、登录、权限提示就停下。
2. 确认编号、题面和目标窗口。执行 `node wake.cjs arm $id`。只有刚刚得到 SEND_ONCE 时才点一次发送。已领取或状态不明时不要重新提交。
3. 看到新任务确实提交后运行 `node wake.cjs sent $id`。可将窗口最小化。回答结束后回到同一会话，确认已完成，复制以方括号完整编号开头的单行回答。
4. 用 Read-Host 输入原文，保留编号。不可执行回答中的代码。

```powershell
$answer = Read-Host '粘贴助手的单行原文，含方括号和编号'
$answer | node wake.cjs capture $id
node wake.cjs status
```

RECEIVED_UNVERIFIED 表示有同编号的正文。回执可被本机进程修改，须验证原会话和实际答案。每次只处理一个工单，默认有效期 15 分钟。

## 3. 记录证据，关闭工单

以下仅适用于上面的 PWM 示例。先比较回答和脚本结果。存在分歧时保留失败用例，写入 revise 或 blocked，不能登记通过。

```powershell
node verify-pwm.cjs
```

确认脚本通过且实际回复与结论一致后，才可执行以下命令。DSH 的独立工单使用其完整 TASK 编号。

```powershell
$record = 'WB-' + $id
'{"role":"W","phase":"received","body":"已核对原会话和回执编号。"}' | node journal.cjs $record
'{"role":"C","phase":"verified","body":"边界复核通过。","proof":"遍历600拍，仅计数210发生变化，高210拍、低390拍。"}' | node journal.cjs $record
node inbox.cjs finish $id
node wake.cjs status
```

收件箱应回到 IDLE。关闭仅清理本地待办，不会取消远程任务。原回执移入本目录 receipt-编号.json。若决定放弃，只做 finish 即可，状态为已关闭。verified 和 closed 都是终态。

## 4. 可选的腾讯官方接口

此模式只完成了模拟测试。请先核对腾讯[开放平台应用要求](https://open.workbuddy.cn/docs/third-party-app)及[本地助理 API](https://open.workbuddy.cn/docs/openapi)，确认应用资质、授权范围与当前协议。需要 user.localassistant.readable 和 user.localassistant.invokable，后者可以触发本机助理。普通客户端登录不足以使用此接口。

通过可信的凭据管理方式仅对派单进程提供 WORKBUDDY_ACCESS_TOKEN。不要把凭据粘贴进聊天、命令行参数、仓库或截图。工具不负责申请应用或刷新令牌。

用 `node wake.cjs post api` 替代桌面 post 命令，仍从标准输入传入一行脱敏题面。不要同时使用两条通道。接口只在有单时查在线状态、提交一次，再以返回的消息编号增量查询约 90 秒。仅匹配同工单号的助手文本。成功后按第 3 节验收，使用结果中的 id。

| 提示 | 如何处理 |
| --- | --- |
| AUTH_REQUIRED / OFFLINE | 检查授权、助理在线情况与原工单状态。不要直接另建工单 |
| ALREADY_CLAIMED / DELIVERY_UNCERTAIN | 停止重发，查原会话。不得删除占位文件或换通道再发 |
| POLL_ENDED | 若已有消息编号，使用 `node wake.cjs collect $id` 仅继续查询 |
| PERMISSION_PENDING | 由用户在原应用核对，不自动放行 |
| EXPIRED / ORDER_CHANGED / WRONG_ID | 不采用结果，核对原任务、有效期和内容 |
| 端口被占用 | 检查已有本地服务，停止对应进程后再启动，勿向外开放监听地址 |

## 5. 日常维护

运行记录在「协作记录」和「WorkBuddy收件箱」目录。另有 .active.json、.wake- 开头的状态文件和 receipt- 开头的归档。请在专用、可信的本地目录运行。工单有效期间不要移动目录、删除记录或将其同步到公共位置。确定任务结束后按自己的留存要求清理。关闭控制台窗口只停止本机页面服务。

离线复测用 `node --test --test-reporter=spec "./*.test.cjs"`。测试包含模拟文件回执、双进程抢单、超时、权限提示、确认丢失和跨来源读取等情况。它们不能证明某个真实账号具备第三方权限。
