---
tag:
  - Agent
  - 回调
---

# Agent 开发中的回调（Callback）学习文档

> 回调是 agent 开发中最实用的模式之一。本文从概念到实战，讲清楚回调是什么、为什么用、怎么用、什么时候要 await。

---

## 1. 回调是什么

回调是 **"你把一个函数交给另一段代码，让它在某个时机调用这个函数"**。整个过程是同一个线程、同一个执行流里的普通函数调用——代码执行到那个时机，就调用你传进去的函数，函数执行完，继续往下。

```python
def do_something(callback):
    print("做事中...")
    callback("做完了")      # ← 事情做完，调用你给的函数
    print("继续干别的")

def notify(msg):
    print(f"通知：{msg}")

do_something(notify)
# 输出：
# 做事中...
# 通知：做完了
# 继续干别的
```

**回调就是普通的函数调用**，不是线程切换。代码走到那一行 → 调用你传进来的函数 → 函数执行完 return → 继续往下。和你调 `print()` 没有本质区别，只不过这个函数是当参数传进来的。

---



## 2. 为什么 agent 开发需要回调

agent 开发中大量存在 **"你不知道什么时候完成"** 的场景：

- LLM 流式输出：token 一个一个到，不知道下一个什么时候来
- 工具调用：不知道工具什么时候执行完
- 多 agent 协作：一个 agent 完成后才能触发下一个
- 长任务进度：多步推理，不知道每步什么时候完成

这些场景的共同点：**你想介入"过程中"，而不是只等"最终结果"**。`await` 只能拿最终结果，回调能让你在中间环节介入。

---



## 3. 四个典型场景

> **约定说明**：下面示例中，只做同步操作（打印、记日志）的回调用普通 `def`，调用时不 `await`；涉及异步操作（存数据库、调 LLM、调另一个 agent）的回调用 `async def`，调用时要 `await`。完整规则见第 4 节。



### 3.1 流式输出（最常见）

LLM 生成 token 是一个一个来的。用回调可以在每个 token 到达时立刻处理（打印、转发前端、存数据库）。

```python
async def call_agent(prompt, on_token=None, on_done=None):
    """调用 LLM，流式输出。约定 on_token 同步、on_done 异步"""
    stream = await client.chat.completions.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        stream=True,
    )
    full_text = ""
    async for chunk in stream:
        token = chunk.choices[0].delta.content
        if token:
            full_text += token
            if on_token:
                on_token(token)          # ← 同步回调，不 await
    if on_done:
        await on_done(full_text)         # ← 异步回调，要 await
    return full_text

# 使用
def print_token(token):                 # 同步回调：只打印
    print(token, end="", flush=True)

async def save_result(text):             # 异步回调：存数据库
    await db.insert(text)
    print(f"\n完整结果已保存，共 {len(text)} 字")

await call_agent(
    "讲个故事",
    on_token=print_token,                # 同步回调
    on_done=save_result,                  # 异步回调
)
```

**为什么用回调而不是 await**：`await` 只能拿到最终完整文本，回调能让你在每个 token 到达时就介入处理。

### 3.2 工具调用回调

agent 调用工具时，用回调记录"什么时候开始调""调了多久""结果是什么"，用于日志、监控、UI 显示。

```python
async def agent_with_tools(prompt, on_tool_start=None, on_tool_end=None):
    """带工具的 agent，工具调用前后触发回调"""
    response = await client.chat.completions.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        tools=[t["schema"] for t in tools],
    )

    tool_call = response.choices[0].message.tool_calls[0]
    tool_name = tool_call.function.name
    tool_args = json.loads(tool_call.function.arguments)

    if on_tool_start:
        on_tool_start(tool_name, tool_args)    # ← 调用工具前触发回调

    result = await execute_tool(tool_name, tool_args)

    if on_tool_end:
        on_tool_end(tool_name, result)         # ← 调用工具后触发回调

    return result

# 使用：记录工具调用日志
def log_tool_start(name, args):
    print(f"[工具开始] {name}，参数：{args}")

def log_tool_end(name, result):
    print(f"[工具完成] {name}，结果：{result[:50]}...")

await agent_with_tools(
    "今天北京天气怎么样",
    on_tool_start=log_tool_start,
    on_tool_end=log_tool_end,
)
# 输出：
# [工具开始] search，参数：{"query": "北京今天天气"}
# [工具完成] search，结果：北京今天晴，最高温 25 度...
```



### 3.3 多 agent 协作的消息传递

一个 agent 完成后通过回调触发另一个 agent 继续。回调让"完成后干什么"可灵活配置。

```python
async def researcher_agent(query, on_complete=None):
    """研究 agent，查完资料后通过回调触发下一步"""
    findings = await search_and_summarize(query)
    if on_complete:
        await on_complete(findings)    # ← 注意 await（writer_agent 是 async def）

async def writer_agent(research):
    """写作 agent，拿到研究结果后写文章"""
    article = await call_agent(f"根据以下资料写文章：{research}")
    return article

async def main():
    # researcher 查完 → 回调触发 → writer 开始写
    result = await researcher_agent(
        "AI 发展趋势",
        on_complete=writer_agent,   # ← 查完自动调 writer
    )
    print(result)
```

**为什么用回调**：researcher 不知道自己完成后该交给谁，调用方通过回调决定"查完之后干什么"。这让 researcher 可复用——查完给 writer、给 reviewer、给 translator 都行，只换回调函数。

### 3.4 进度和状态回调

长时间运行的 agent（多轮思考、多步规划），用回调报告进度，让用户知道在干什么。

```python
async def reasoning_agent(prompt, on_step=None):
    """多步推理 agent，每一步都报告进度"""
    steps = await plan_steps(prompt)

    for i, step in enumerate(steps):
        if on_step:
            on_step(i + 1, len(steps), step)   # ← 报告当前进度
        result = await execute_step(step)

def show_progress(current, total, step_desc):
    print(f"[{current}/{total}] 正在执行：{step_desc}")

await reasoning_agent("分析这份报告", on_step=show_progress)
# 输出：
# [1/5] 正在执行：阅读报告
# [2/5] 正在执行：提取关键信息
# [3/5] 正在执行：分析数据
```

---



## 4. 同步回调 vs 异步回调：什么时候要 await

这是最容易踩的坑。**判断规则：看回调函数的定义那一行。**


| 回调定义是       | 调用时         | 要 await 吗   |
| ----------- | ----------- | ----------- |
| 普通 `def`    | 直接执行，返回结果   | **不要**      |
| `async def` | 返回协程对象（没执行） | **要 await** |


```python
# 同步回调：普通 def，调用时不 await
def print_token(token):
    print(token, end="", flush=True)
on_token(token)            # 不 await

# 异步回调：async def，调用时要 await（回调里有 await 操作）
async def save_token(token):
    await db.insert(token)
await on_token(token)      # 要 await！
```



### 漏 await 的后果

```python
async def writer_agent(research):    # async def
    article = await call_agent(...)
    return article

async def researcher_agent(query, on_complete=None):
    findings = await search_and_summarize(query)
    if on_complete:
        on_complete(findings)    # ← 错！没 await，writer_agent 没执行
```

`writer_agent` 是 `async def`，`on_complete(findings)` 返回的是协程对象，**不会执行**。Python 会报：

```
RuntimeWarning: coroutine 'writer_agent' was never awaited
```

正确写法：`await on_complete(findings)`。

### 设计建议：约定回调类型

`researcher_agent` 怎么知道传进来的回调是同步还是异步？**约定好类型**，不混用：

- **约定回调都是** `async def`（agent 开发推荐）：回调常涉及异步操作（调 LLM、存数据库），统一 async 最省心
- **约定回调都是普通** `def`：回调只做简单同步操作（打印、记日志）时用

实际开发中一般**约定好类型**，不混用，省得判断。

---



## 5. 回调的写法演进



### 5.1 原始回调：函数当参数传

```python
await call_agent(prompt, on_token=print_token)
```

简单，但回调多了参数列表会很长。

### 5.2 回调类：把多个回调打包

```python
class AgentCallbacks:
    def on_token(self, token): ...
    def on_tool_start(self, name, args): ...
    def on_tool_end(self, name, result): ...
    def on_done(self, full_text): ...

await call_agent(prompt, callbacks=AgentCallbacks())
```

更整洁，LangChain 的 callbacks 就是这种模式。

### 5.3 LangChain 中的回调（实战常见）

继承 `BaseCallbackHandler`，LangChain 在 agent 执行的各阶段自动调用对应方法：

```python
from langchain_core.callbacks import BaseCallbackHandler

class MyHandler(BaseCallbackHandler):
    def on_llm_start(self, serialized, prompts, **kwargs):
        print("LLM 开始调用")

    def on_llm_new_token(self, token, **kwargs):
        print(token, end="", flush=True)   # 流式输出

    def on_tool_start(self, tool, input_str, **kwargs):
        print(f"工具开始：{tool}")

    def on_tool_end(self, output, **kwargs):
        print(f"工具完成：{output}")

# 使用
agent = create_react_agent(llm, tools, callbacks=[MyHandler()])
await agent.ainvoke({"input": "今天天气怎么样"})
```

你不用手动触发回调，LangChain 在 agent 执行的各个阶段自动调用对应方法。

---



## 6. 回调与 await 的关系：互补而非二选一

回调 和 await 不是对立关系，而是**互补**的，经常一起用：

- **await**：用于等待异步操作完成并拿结果（线性流程）
- **回调**：用于在过程的特定时机介入处理（流式、进度、日志、通知）

一个函数里可以同时用两者：

```python
async def call_agent(prompt, on_token=None, on_done=None):
    # await：等 LLM 返回流
    stream = await client.chat.completions.create(..., stream=True)

    async for chunk in stream:
        token = chunk.choices[0].delta.content
        if token and on_token:
            on_token(token)          # 回调：介入每个 token

    # await + 回调：await 异步回调完成
    if on_done:
        await on_done(full_text)
```

这里 `await` 负责等 LLM 响应，回调负责在 token 到达时介入——两者各管各的事，不冲突。

### 各自擅长什么

| | await | 回调 |
|---|---|---|
| 拿最终结果 | ✓ 适合 | 也行但多余 |
| 介入中间过程（每个 token、每一步） | ✗ 拿不到 | ✓ 适合 |
| 让"完成后干什么"可灵活配置 | 调用方写死 await | 回调可灵活替换 |
| 代码可读性 | 好（线性） | 稍差（要跳转看回调函数） |

### 简单原则

- 只关心最终结果 → `await` 就够
- 想介入中间过程（流式、进度、日志）→ **加回调**
- 想让"完成后干什么"可灵活配置 → **用回调**
- 两者不冲突，按需组合

---



## 7. 常见陷阱



### 7.1 异步回调漏 await

```python
# 错：async def 回调没 await，不执行
async def writer_agent(research): ...
on_complete(findings)    # ← 漏 await，writer_agent 没跑

# 对
await on_complete(findings)
```



### 7.2 同步回调加了多余的 await

```python
# 错：普通 def 回调不能 await
def print_token(token): ...
await on_token(token)    # ← 报错，普通函数不返回协程对象

# 对
on_token(token)
```



### 7.3 回调里做耗时阻塞操作

```python
# 错：回调里用 time.sleep，卡死事件循环
def on_token(token):
    time.sleep(1)        # ← 阻塞整个线程
    print(token)

# 对：用 asyncio.sleep（但回调得是 async def）
async def on_token(token):
    await asyncio.sleep(1)
    print(token)
# 调用处：await on_token(token)
```



### 7.4 回调里抛异常没处理

回调就是普通的函数调用，回调里抛异常会**沿调用链向上冒泡**，中断调用它的 `call_agent`：

```python
async def call_agent(prompt, on_token=None):
    async for chunk in stream:
        token = chunk.choices[0].delta.content
        if token and on_token:
            on_token(token)      # ← 回调在这里抛异常
        # 异常冒泡，call_agent 后面的代码不执行了
    return full_text              # ← 到不了这里

def on_token(token):
    raise ValueError("出错了")    # ← 异常从这里抛出

await call_agent("...", on_token=on_token)
# → ValueError 直接冒泡到 main()，call_agent 中途中断
```

**两种处理方式：**

**方式 1：回调内部自己 try/except**（回调自己负责不抛异常）

```python
def on_token(token):
    try:
        print(token)             # 可能出错的操作
    except Exception as e:
        print(f"回调出错：{e}")   # 自己吞掉，不影响 call_agent
```

**方式 2：调用方包一层 try/except**（call_agent 负责兜底）

```python
async def call_agent(prompt, on_token=None):
    async for chunk in stream:
        token = chunk.choices[0].delta.content
        if token and on_token:
            try:
                on_token(token)
            except Exception as e:
                print(f"回调出错：{e}")   # 兜底，继续跑下一个 token
    return full_text
```

**怎么选**：回调是别人传进来的、不可控 → 方式 2（调用方兜底更安全）；回调是自己写的 → 方式 1（自己处理就行）。

---



## 8. 速查表



### 8.1 回调类型与 await


| 回调定义        | 调用方式                | 漏了会怎样                         |
| ----------- | ------------------- | ----------------------------- |
| `def`       | `on_xxx(...)`       | 加 await 会报错                   |
| `async def` | `await on_xxx(...)` | 不加 await 不执行，报 RuntimeWarning |




### 8.2 四个场景速查


| 场景         | 回调名                 | 用途                |
| ---------- | ------------------- | ----------------- |
| 流式输出       | `on_token`          | 每个 token 到达时处理    |
| 工具调用       | `on_tool_start/end` | 工具调用前后记日志/监控      |
| 多 agent 协作 | `on_complete`       | 一个 agent 完成后触发下一个 |
| 进度报告       | `on_step`           | 每步完成时报告进度         |




### 8.3 一句话理解

> 回调是 **"在特定时机调用你预先给的函数"**，解决"想介入中间过程而非只等结果"的需求。判断要不要 await，看回调定义那一行：`async def` 就 await，`def` 就不 await。只关心结果用 await，想介入过程用回调。
