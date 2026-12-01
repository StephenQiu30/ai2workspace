---
title: 013 · PI 知识库问答实施计划
description: 验证 Go 与 PI 的私有运行边界、知识工具、回答引用、资料变更和用量核对。
---

> **执行者须知**　获得实施授权后可用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans` 逐项执行。

**Goal**　在一个已获授权的知识库中完成可查证的问答，并验证来源换版、撤回后的行为。

**Architecture**　Go 持有业务 API、运行、授权、模型与用量。私有 Node 子进程通过 stdio 执行 Pi Agent Core 问答循环。`search` 与 `read` 消费 RAG 提供的有版本、可复核的来源。

**Tech Stack**　Go、PostgreSQL、TypeScript、Node、Pi Agent Core、Next.js。私有 Node 运行器锁定 Pi Agent Core 1.7.0。

**Spec**　[需求](../requirement/013-制作Agent与任务编排需求记录.md) · [问答 PRD](../prd/012-制作Agent与任务编排产品需求.md) · [PI 运行设计](../design/020-Agent模块组织与执行设计.md) · [检索与来源计划](./012-制作知识库与RAG实施计划.md)

| 计划 ID | 状态 |
| --- | --- |
| `PLAN-learnis-production-agent` | 2026-12-01 已实现 T-01 至 T-04，通过隔离服务和浏览器验收。付费模型质量与真实账单待试点。 |

## Global Constraints

来源版本、授权与索引复用 RAG 专题。业务 API 保持由 Go DTO 和 Swaggo 生成 Swagger，再生成前端调用。下列新增路径为实施建议。测试在独立 `tests/` 目录，默认使用隔离资料、模拟模型与本地 PI 执行器。

## Review Focus

重放同键请求时仅登记一次；跨工作区或撤回资料无法进入模型上下文；PI 退出后 Go 能定位运行；超时后的迟到用量只结算一次；旧回答重新打开时正确隐藏失效内容。

### Task T-01 登记问答并连接私有 PI 执行器

**接口与文件。** 建议在 `backend/internal/agent/application/agent/knowledge_run.go` 受理问题，`backend/internal/agent/adapter/pi/` 管理进程协议，`backend/internal/agent/adapter/pi/runtime/` 放置私有 Node 执行器。使用现有 `backend/internal/agent/module.go` 装配，必要记录统一加入 `backend/schema.sql`。输入包括问题、知识库与请求键，输出为可查询的运行 ID。

- [x] 在 `backend/tests/agent/knowledge_run_test.go` 建立同键同问题、同键内容冲突和子进程中止的回归用例。
- [x] 从 `backend/` 运行 `go test ./tests/agent -run TestKnowledgeRun`。首轮测试因私有 PI 包尚不存在而失败。
- [x] 以受控模型实现一轮 PI 工具请求与模型事件的 stdio 往返。Go 限制消息大小、并发和超时，重放时核对作用域与请求指纹。
- [x] 重跑上述测试，检查仅有一个持久运行，取消或异常退出后子进程已回收。覆盖 AC-02、AC-12。

### Task T-02 提供带可靠出处的知识问答

**接口与文件。** 接 T-01 与[知识库实施计划](./012-制作知识库与RAG实施计划.md)的授权检索。`backend/internal/agent/application/knowledge/` 提供 `search` 和 `read` 的授权结果，PI 工具注册在 T-01 的执行器。扩展 `backend/internal/agent/application/provider/model.go` 与 `adapter/provider/` 处理工具调用事件。前端从知识页调用生成客户端。

- [x] 在 `backend/tests/agent/knowledge_answer_test.go` 定义有据、无据、跨库、无效引用、索引失败五类样本。
- [x] 从 `backend/` 运行 `go test ./tests/agent -run TestKnowledgeAnswer`。已通过有据、无据、权限与来源错误回归。
- [x] 接通受限检索与按版本读取，转换工具调用 ID、参数和结果。Go 在交付前验证回答引用属于本轮实际读过的片段。接入知识页提问和引用跳转。
- [x] 重跑测试并在工作台打开答案的出处，核对预期段落、版本和权限。覆盖 AC-01、AC-11。

### Task T-03 验证来源换版、撤回与历史回看

**接口与文件。** 接 T-02。以 `backend/internal/agent/application/knowledge/knowledge.go` 的来源状态和引用复核能力为基础，在问答用例处理历史回答及后续模型上下文。维护动作复用知识库页面。

- [x] 在 `backend/tests/agent/knowledge_answer_test.go` 添加换版、撤回、成员失权和恢复会话的失败用例。
- [x] 更新来源版本后提问，再撤回来源、打开旧回答和旧链接并追问。记录检索、读取、模型上下文及页面四处的观察结果。
- [x] 补齐模型发送前和读取历史时的授权复核。不能安全区分受限转述时遮蔽整条回答。
- [x] 重跑 `go test ./tests/agent -run TestKnowledgeAnswer` 并核对旧来源标识保留、旧正文受保护、可用新版本可定位。覆盖 AC-02、AC-11、AC-13。

### Task T-04 核对模型费用并回放首批样本

**接口与文件。** 接 T-01 至 T-03。使用 `backend/internal/agent/application/usage/` 和对应 PostgreSQL 适配层，关联运行、尝试、供应商请求及用量。拟将脱敏评测样本置于 `backend/tests/agent/testdata/`。

- [x] 在 `backend/tests/agent/knowledge_answer_test.go` 使用真实预算服务覆盖已知结果、未知结果、取消后迟到和重复回执，断言同一供应商尝试只产生一份结算。
- [x] 实现调用前预占与尝试登记，未知时保留额度待核对，预算不足时在问答页告知原因。
- [x] 从 `backend/` 运行 `go test ./tests/agent`。用同一份样本比较引用版本、依据、越权内容、模型调用次数和用量。
- [ ] 使用已批准的供应商、费用上限及试点资料核对真实模型质量与发票。覆盖 AC-03、AC-12、AC-13。

## 验收覆盖与证据

R-02、R-03、R-05 至 R-07 及 NFR-01 至 NFR-03 分别映射至以上任务。R-01 保留早期制作候选记录。R-04 可在 T-04 样本上按需比较单 Agent 和分工核对引用的结果，两组使用同一权限和总预算。真实试点资料、供应商、费用上限及质量阈值待确认。[方向与待确认问题](../requirement/013-制作Agent与任务编排需求记录.md)

### 2026-12-01 实施与验收

| 项目 | 实际结果 |
| --- | --- |
| PI 与运行 | Go 先以工作区、账号和请求键登记运行，重放时核对 IP、作品、问题与上轮运行。六个并发同键请求仅产生一个运行。子进程只接收 stdio 和只读工具，单进程限制消息 256 KiB、时限 90 秒，每轮最多四次模型请求。超时或退出后保留已发送的尝试，恢复时不重发。 |
| 模型输入与引文 | 每次发送模型输入前、交付答案前以及打开历史时重新授权。检索只返回本轮编号，读取映射到确切版本。交付时逐项验证编号属于已读片段，原文包含引文。固定回放包括有据、无据、虚构引用、未就绪、索引失败、越权以及授权在读取后改变。 |
| 浏览器 | IP 工作台提问“守灯人的名字”，打开 v1 第 1 段。资料换版后旧链接显示历史版，新的回答引用 v2 第 1 段。负责人在素材库撤回 v1 的内部制作许可后，历史回答仅显示原引用编号，旧链接拒绝显示正文。跨工作区访问被拒绝。环境为隔离 PostgreSQL、Milvus 2.6.7、Node 24、Pi 1.7.0 和显式本地模拟模型。 |
| 用量与故障 | 调用前按最多尝试数预占，逐次登记模型、计价版本、供应商请求 ID 和回执。已知用量按供应商返回的输入、输出 token 结算。未知回执保留估算额供管理端核对。取消后迟到回执、重复核对以及进程重启后的未知尝试通过隔离 PostgreSQL 回归。管理员在费用治理页打开最近运行，实际看到两次本地模拟的输入、输出 token 及各自 0 分费用。 |
| 标准后端镜像 | 独立容器以 Node 24.19.0 运行 Pi。关闭网络后，三次模型回环消息依次触发 search、read、带逐字引文的回答。每次请求只含一条带引文规则的系统消息。另用隔离 PostgreSQL 18 和当前 schema 启动 Go 单体，健康检查成功。登录后通过业务 API 向空知识库提问，返回依据不足，管理员审计中两次本地模拟各记 0 分。本地最终构建的镜像 ID 为 `2b626f6b3cf6`，单体收到停止信号后退出码为 0。 |

在 `backend/` 设置隔离的 `TEST_DATABASE_URL` 后运行 `go test -race ./tests/agent -count=1`。若设置 `TEST_MILVUS_URL`，同一测试包也会运行真实 Milvus 的索引验收。Pi 测试使用包锁安装的 SDK 和回环 Chat Completions 模型，并检查供应商端收到的首条系统消息含有引文规则。回环端点为每次请求返回 70 个输入 token、20 个输出 token。有据、无据、虚构引用样本分别调用 3、2、3 次。数据库记录的费用按测试费率分别为 6、4、6 分。这些数字仅用于核对回执入账。显式本地模拟在管理台标为“本地模拟”，外部费用记为 0。
