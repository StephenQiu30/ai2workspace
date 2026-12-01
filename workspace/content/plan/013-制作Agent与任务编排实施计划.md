---
title: 013 · PI 知识库问答实施计划
description: 验证 Go 与 PI 的私有运行边界、知识工具、回答引用、资料变更和用量核对。
---

> **执行者须知**　获得实施授权后可用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans` 逐项执行。

**Goal**　在一个已获授权的知识库中完成可查证的问答，并验证来源换版、撤回后的行为。

**Architecture**　Go 持有业务 API、运行、授权、模型与用量。私有 Node 子进程通过 stdio 执行 Pi Agent Core 问答循环。`search` 与 `read` 消费 RAG 提供的有版本、可复核的来源。

**Tech Stack**　Go、PostgreSQL、TypeScript、Node、Pi Agent Core、Next.js。具体 PI 版本以接入时通过协议验证的锁文件为准。

**Spec**　[需求](../requirement/013-制作Agent与任务编排需求记录.md) · [问答 PRD](../prd/012-制作Agent与任务编排产品需求.md) · [PI 运行设计](../design/020-Agent模块组织与执行设计.md) · [检索与来源计划](./012-制作知识库与RAG实施计划.md)

| 计划 ID | 状态 |
| --- | --- |
| `PLAN-learnis-production-agent` | 首版草案。T-01 至 T-04 未开始；历史编剧、分镜计划由本次知识问答范围取代。 |

## Global Constraints

来源版本、授权与索引复用 RAG 专题。业务 API 保持由 Go DTO 和 Swaggo 生成 Swagger，再生成前端调用。下列新增路径为实施建议。测试在独立 `tests/` 目录，默认使用隔离资料、模拟模型与本地 PI 执行器。

## Review Focus

重放同键请求时仅登记一次；跨工作区或撤回资料无法进入模型上下文；PI 退出后 Go 能定位运行；超时后的迟到用量只结算一次；旧回答重新打开时正确隐藏失效内容。

### Task T-01 登记问答并连接私有 PI 执行器

**接口与文件。** 建议在 `backend/internal/agent/application/agent/knowledge_run.go` 受理问题，`backend/internal/agent/adapter/pi/` 管理进程协议，`backend/internal/agent/adapter/pi/runtime/` 放置私有 Node 执行器。使用现有 `backend/internal/agent/module.go` 装配，必要记录统一加入 `backend/schema.sql`。输入包括问题、知识库与请求键，输出为可查询的运行 ID。

- [ ] 在拟新增的 `backend/tests/agent/knowledge_run_test.go` 建立同键同问题、同键内容冲突和子进程中止三个失败用例。
- [ ] 从 `backend/` 运行 `go test ./tests/agent -run TestKnowledgeRun`，确认用例能检出当前缺失的运行能力。
- [ ] 以受控模型实现一轮 PI 工具请求与模型事件的 stdio 往返。Go 限制消息大小、并发和超时，重放时核对作用域与请求指纹。
- [ ] 重跑上述测试，检查仅有一个持久运行，取消或异常退出后子进程已回收。覆盖 AC-02、AC-12。

### Task T-02 提供带可靠出处的知识问答

**接口与文件。** 接 T-01 与[知识库实施计划](./012-制作知识库与RAG实施计划.md)的授权检索。`backend/internal/agent/application/knowledge/` 提供 `search` 和 `read` 的授权结果，PI 工具注册在 T-01 的执行器。扩展 `backend/internal/agent/application/provider/model.go` 与 `adapter/provider/` 处理工具调用事件。前端从知识页调用生成客户端。

- [ ] 在拟新增的 `backend/tests/agent/knowledge_answer_test.go` 定义有据、无据、跨库、无效引用、索引失败五类样本。
- [ ] 从 `backend/` 运行 `go test ./tests/agent -run TestKnowledgeAnswer`，确认现有实现未能满足新断言。
- [ ] 接通受限检索与按版本读取，转换工具调用 ID、参数和结果。Go 在交付前验证回答引用属于本轮实际读过的片段。接入知识页提问和引用跳转。
- [ ] 重跑测试并在工作台打开答案的出处，核对预期段落、版本和权限。覆盖 AC-01、AC-11。

### Task T-03 验证来源换版、撤回与历史回看

**接口与文件。** 接 T-02。以 `backend/internal/agent/application/knowledge/knowledge.go` 的来源状态和引用复核能力为基础，在问答用例处理历史回答及后续模型上下文。维护动作复用知识库页面。

- [ ] 在 `backend/tests/agent/knowledge_answer_test.go` 添加换版、撤回、成员失权和恢复会话的失败用例。
- [ ] 更新来源版本后提问，再撤回来源、打开旧回答和旧链接并追问。记录检索、读取、模型上下文及页面四处的观察结果。
- [ ] 补齐模型发送前和读取历史时的授权复核。不能安全区分受限转述时遮蔽整条回答。
- [ ] 重跑 `go test ./tests/agent -run TestKnowledgeAnswer` 并核对旧来源标识保留、旧正文受保护、可用新版本可定位。覆盖 AC-02、AC-11、AC-13。

### Task T-04 核对模型费用并回放首批样本

**接口与文件。** 接 T-01 至 T-03。使用 `backend/internal/agent/application/usage/` 和对应 PostgreSQL 适配层，关联运行、尝试、供应商请求及用量。拟将脱敏评测样本置于 `backend/tests/agent/testdata/`。

- [ ] 在 `backend/tests/agent/budget_test.go` 增加已知结果、未知结果、取消后迟到和重复回执的失败用例，断言同一供应商尝试只产生一份结算。
- [ ] 实现调用前预占与尝试登记，未知时保留额度待核对，预算不足时在问答页告知原因。
- [ ] 从 `backend/` 运行 `go test ./tests/agent`。用同一份样本比较引用版本、依据、越权内容、模型调用次数和用量，另按实际授权开展真实模型验收。覆盖 AC-03、AC-12、AC-13。

## 验收覆盖与证据

R-02、R-03、R-05 至 R-07 及 NFR-01 至 NFR-03 分别映射至以上任务。R-01 保留早期制作候选记录。R-04 可在 T-04 样本上按需比较单 Agent 和分工核对引用的结果，两组使用同一权限和总预算。试点资料、模型、预算、工具调用协议兼容性及各任务的执行证据均待验证。[方向与待确认问题](../requirement/013-制作Agent与任务编排需求记录.md)
