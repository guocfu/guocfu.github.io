---
tag:
  - Claude Code
  - Agent
  - 工具调用
---

# Claude‑Code 流式Agent工具调用逻辑

核心主题：**为什么 Claude‑Code 不使用** `stop_reason` **作为Agent循环继续的唯一判断条件，改用** `needsFollowUp` **标记**

> [https://learn.shareai.run/zh/s01/](https://learn.shareai.run/zh/s01/)

## 1、教学Demo版本（非流式）

简单逻辑：拿到完整响应，判断 `response.stop_reason === "tool_use"`，就执行工具、继续Agent循环。

> 前提假设：网络理想，`stop_reason` 和 `tool_use` 块同时拿到。

## 2、流式API带来的核心时序问题

Anthropic SSE流式：

1. `tool_use` 工具调用的结构化内容块，会在中间分片就逐步输出；
2. `stop_reason` **只存在流的最后一条结束分片，会滞后到达**。

理论想法：**逐块流式输出给用户，全部消费完流，再读取末尾**`stop_reason`**决定是否调用工具**。

- 优点：能保留流式展示，代码简单，Demo可用。
- 缺陷：
  1. 即便`tool_use`已经拼装完整，仍要等待后续全部token接收完毕才能启动工具，带来额外时延；
  2. 网络异常、流截断时，末尾携带`stop_reason`的分片可能丢失，此时明明有`tool_use`，却识别不到工具调用，Agent失效。

> 注意：SSE不能中途粗暴断开，剩余字节必须消费，避免连接泄露、计费异常。



## 3、Claude‑Code（CC）生产方案

1. **不把** `stop_reason` **作为query‑loop循环继续的依据**

`QueryEngine.ts`依旧捕获`message_delta`里真实的`stop_reason`，仅用于日志、埋点、异常统计，不控制主循环。

1. **引入** `needsFollowUp` **布尔标志（query.ts:830‑834）**

流式消费每一个delta分片，**只要增量拼装出完整有效的**`tool_use`**块，立刻置** `needsFollowUp = true`。

> 数据源来自模型实际输出的内容块，而不是服务端末尾的标记字段。

1. `needsFollowUp`作用：**流全部消费完成后，控制外层query‑loop大循环**

- `true`：继续会话，执行工具，把工具结果回传给模型，发起下一轮请求；
- `false`：会话结束。

1. 可选优化：`StreamingToolExecutor`

开启后：一旦流中拼装完成`tool_use`，工具就**后台并行执行**，和继续接收剩余SSE分片互不阻塞，降低端到端时延。

> 关闭该特性时，CC也会等流结束才跑工具，但循环判断条件依旧是`needsFollowUp`而非`stop_reason`，保障网络容错。



## 4、核心结论

1. `stop_reason`：是服务端附加的停止原因注解，不可100%信任，不能作为Agent循环的真值来源；
2. `tool_use`内容块：模型真实意图本体，Claude‑Code基于它生成`needsFollowUp`；
3. `needsFollowUp`：决定要不要开启下一轮模型对话；
4. `StreamingToolExecutor`：可选性能优化，实现工具与流消费并发。

本质：**教学示例依赖理想的配套字段；生产Agent优先信任模型输出的实际内容，防御网络异常与时序错位**。
