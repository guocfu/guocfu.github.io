---
tag:
  - Agent
  - HITL
---

# Agent 开发中的 Human in the Loop（HITL）学习文档

> Human in the Loop = agent 自动跑到关键节点，暂停问人，人确认/修改后再继续。本文讲清楚为什么需要、怎么实现、和 asyncio 怎么配合。

---

## 1. HITL 是什么

Human in the Loop（HITL）= **agent 在执行过程中，关键节点暂停，等人类确认/修改/批准后，再继续往下跑。**

不是全程自动，也不是全程人工，而是 **自动 + 关键节点人工把关**。

```
agent 自动跑 → 到关键节点 → 暂停问人 → 人确认/修改 → agent 继续
```

## 2. 为什么需要

agent 全自动有风险：

- 调用工具可能产生副作用（发邮件、删数据、下单）
- LLM 可能幻觉，生成错误内容
- 涉及敏感操作时，人需要兜底

所以让 agent 自己跑到"危险动作前"停下来，问人一句"这样行吗"，人说行才继续。

---

## 3. 三个典型场景

### 3.1 工具调用前审批（最常见）

agent 想调工具（比如发邮件、删数据），先让人确认。

```python
async def agent_with_approval(prompt, on_tool_call=None):
    """agent 调工具前，通过回调问人要不要执行"""
    response = await client.chat.completions.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        tools=[send_email_tool, delete_data_tool],
    )

    tool_call = response.choices[0].message.tool_calls[0]
    tool_name = tool_call.function.name
    tool_args = json.loads(tool_call.function.arguments)

    # 关键：调工具前问人
    if on_tool_call:
        approved = await on_tool_call(tool_name, tool_args)
        if not approved:
            return "用户拒绝了工具调用"

    # 人同意了，才执行
    result = await execute_tool(tool_name, tool_args)
    return result

# 回调：问人要不要执行
async def ask_human(tool_name, tool_args):
    print(f"\nagent 想调用工具：{tool_name}")
    print(f"参数：{tool_args}")
    answer = input("同意执行吗？(y/n): ")
    return answer.lower() == "y"

await agent_with_approval(
    "帮我给张三发邮件说项目延期了",
    on_tool_call=ask_human,
)
# 输出：
# agent 想调用工具：send_email
# 参数：{"to": "zhangsan@...", "subject": "项目延期", ...}
# 同意执行吗？(y/n): y
# （邮件发出）
```

**关键点**：`on_tool_call` 是异步回调——因为问人这个动作本身可能要等（CLI 等输入、Web 等点击），用 `await on_tool_call(...)` 等人确认。人返回 `True/False`，agent 据此决定是否执行。

### 3.2 生成内容后人工审核

agent 写完内容，发出去前让人看一眼、改一改。

```python
async def draft_and_review(prompt, on_review=None):
    """agent 写草稿，人审核后再定稿"""
    draft = await call_agent(prompt)

    if on_review:
        final = await on_review(draft)    # 把草稿给人看
        return final                      # 人可能改了内容
    return draft

# 回调：人看草稿，可以修改
async def human_review(draft):
    print(f"\n草稿：\n{draft}\n")
    print("1. 直接发送  2. 修改后发送  3. 打回重写")
    choice = input("选择：")

    if choice == "1":
        return draft                      # 不改，直接用
    elif choice == "2":
        edited = input("输入修改后的内容：")
        return edited                     # 人改的内容
    else:
        return None                       # 打回，让 agent 重写

result = await draft_and_review("写一封项目延期通知邮件", on_review=human_review)
```

**关键点**：人不仅是"批准/拒绝"，还能**修改内容**。回调返回修改后的结果，agent 用人改的版本继续。

### 3.3 多步任务中途介入

agent 做多步任务，每步完成后让人看一眼，决定继续、调整还是停。

```python
async def multi_step_agent(goal, on_step_review=None):
    """多步推理 agent，每步完成后人审查"""
    steps = await plan_steps(goal)

    results = []
    i = 0
    while i < len(steps):
        step = steps[i]
        print(f"\n[{i+1}/{len(steps)}] 计划执行：{step}")

        # 执行前让人审查这一步
        if on_step_review:
            decision = await on_step_review(step, results)
            if decision == "stop":
                return "用户中止任务"
            elif decision == "modify":
                step = input("输入修改后的步骤：")

        result = await execute_step(step)
        results.append({"step": step, "result": result})

        # 如果用户改了步骤，重新规划剩余步骤（见第 6 节）
        if decision == "modify":
            remaining = await replan_steps(goal, results)
            steps = steps[:i+1] + remaining
            print(f"剩余步骤重新规划为：{remaining}")

        i += 1

    return results

# 回调：每步让人决定
async def human_step_review(step, previous_results):
    print(f"已完成：{previous_results}")
    print("1. 继续  2. 修改这步  3. 停止")
    choice = input("选择：")
    return {"1": "continue", "2": "modify", "3": "stop"}[choice]

await multi_step_agent("分析竞品并写报告", on_step_review=human_step_review)
```

**关键点**：人在每一步都能介入——继续、改步骤、或直接停。不是只在最后把关，而是**全程可干预**。

---

## 4. HITL 和回调的关系

HITL 的"暂停等人确认"，本质就是**用异步回调问人**：

```
agent 跑到关键节点
  → 调用回调（问人）
  → await 等人响应（agent 挂起，事件循环可以跑别的）
  → 人响应了，回调返回结果
  → agent 根据结果继续
```

这里回调是 `async def`（因为等人要花时间），调用时 `await on_xxx(...)`。等待期间 agent 协程挂起，不卡事件循环——如果有别的用户请求，事件循环可以去处理。

| HITL 场景 | 回调名 | 回调类型 | 人返回什么 |
|-----------|--------|---------|-----------|
| 工具调用审批 | `on_tool_call` | `async def` | `True/False` |
| 内容审核 | `on_review` | `async def` | 修改后的内容 / `None` |
| 多步任务介入 | `on_step_review` | `async def` | `continue/modify/stop` |

---

## 5. HITL 和 asyncio 的配合

HITL 的"等人"天然适合 asyncio——等人时协程挂起，事件循环去服务别的用户，不阻塞。

| 人从哪里确认 | 怎么实现 |
|------------|---------|
| CLI 输入 | `await asyncio.to_thread(input, "...")`（input 是阻塞的，丢线程池） |
| Web 界面点击 | `await websocket.recv()` 等前端消息 |
| 聊天回复 | `await bot.wait_for_reply()` |

```python
# Web 场景：agent 暂停，等前端用户点击"同意"
async def ask_human_via_web(tool_name, tool_args):
    await websocket.send_json({
        "type": "tool_approval",
        "tool": tool_name,
        "args": tool_args,
    })
    response = await websocket.recv()    # 等用户点击
    return response["approved"]
```

**关键优势**：一个 Web 服务器可以同时服务多个用户，每个用户的 agent 暂停等人确认时，事件循环去服务别的用户，不阻塞。这就是协程在 HITL 场景的价值——**等人时不卡线程，能同时处理多个用户的审批请求**。

---

## 6. 多步任务的陷阱：改了步骤要不要重新规划

### 问题

多步任务里用户改了某一步后直接继续循环**不合适**，因为后续步骤是基于原步骤规划的，改了某一步上下文就变了。

```
原计划：查资料 → 分析数据 → 写总结
                              ↑
                    基于"分析数据"的结果规划

用户改第二步：查资料 → 采访客户 → 写总结（原计划的）
                                    ↑
                              还基于"分析数据"规划
                              但实际做的是"采访客户" → 脱节
```

### 正确做法：修改后重新规划剩余步骤

```python
async def replan_steps(goal, done_results):
    """根据已完成的步骤和结果，重新规划剩余步骤"""
    response = await client.chat.completions.create(
        model="gpt-4",
        messages=[
            {"role": "system", "content": "你是任务规划助手"},
            {"role": "user", "content": f"""
目标：{goal}
已完成的步骤和结果：{done_results}
请根据以上情况，重新规划剩余的步骤。"""},
        ],
    )
    return parse_steps(response)

# 在 multi_step_agent 中：
if decision == "modify":
    result = await execute_step(step)
    results.append({"step": step, "result": result})
    remaining = await replan_steps(goal, results)
    steps = steps[:i+1] + remaining   # 保留已执行的 + 新规划
```

### 重新规划有代价

重新规划要**再调一次 LLM**，有延迟和成本。不是每次修改都要重新规划：

| 修改类型 | 要不要重新规划 |
|---------|-------------|
| 改了步骤的细节（"分析数据"→"详细分析数据"） | 不用，方向没变 |
| 改了步骤的方向（"分析数据"→"采访客户"） | **要**，后续步骤可能不成立 |
| 加了新步骤（"分析数据"→"分析数据 + 对比竞品"） | 看情况 |

### 务实做法：让用户决定

```python
if decision == "modify":
    result = await execute_step(step)
    results.append({"step": step, "result": result})

    replan = input("剩余步骤可能需要调整，要重新规划吗？(y/n): ")
    if replan == "y":
        remaining = await replan_steps(goal, results)
        steps = steps[:i+1] + remaining
```

把决定权交给用户——用户最清楚自己的修改是否影响后续计划。

---

## 7. 单线程多用户的数据安全

### 不会错乱的部分：局部变量天然隔离

每个用户请求创建独立的协程，各有自己的局部变量：

```python
async def handle_request(user_id, prompt):
    # 这里的局部变量只属于当前这个协程
    draft = await call_agent(prompt)
    approved = await ask_human(draft)
    result = await execute(approved)
    return result
# 100 个用户并发，每个有自己的 draft、approved、result，不串
```

### 协程比线程安全：两个 await 之间天然原子

```python
shared_counter = 0

async def handle_request():
    global shared_counter
    shared_counter += 1    # ← 中间没有 await，不会被切走，天然原子
    await asyncio.sleep(1)
    shared_counter += 1    # ← 同样天然原子
```

协程只在 `await` 点切换，没有 `await` 的代码**不会被切走**——这是协程比线程安全的地方。

### 可能错乱的部分：跨 await 的读-改-写

```python
balance = 0

async def transfer(amount):
    global balance
    current = balance          # 读
    await asyncio.sleep(0)     # ← await，可能切到别的协程
    balance = current + amount # 写（用的是 await 前的旧值）

await asyncio.gather(transfer(100), transfer(100))
# 可能结果是 100 而不是 200（和线程一样的竞争问题）
```

### 解决方法

**方法 1：asyncio.Lock**

```python
lock = asyncio.Lock()

async def transfer(amount):
    global balance
    async with lock:           # 加锁，其他协程进不来
        current = balance
        await asyncio.sleep(0)
        balance = current + amount
```

**方法 2：不在内存共享，用数据库**（Web 服务器最常用）

```python
async def transfer(user_id, amount):
    async with db.transaction():    # 数据库自己处理并发
        account = await db.get_account(user_id)
        account.balance += amount
        await db.save(account)
```

**方法 3：每个用户用独立 session**

```python
sessions = {}   # user_id → session

async def handle_request(user_id, prompt):
    if user_id not in sessions:
        sessions[user_id] = {"draft": None, "history": []}
    session = sessions[user_id]   # 只操作自己的
    session["draft"] = await call_agent(prompt)
```

### 协程 vs 线程的数据安全对比

| | 线程 | 协程 |
|---|---|---|
| 局部变量 | 隔离 | 隔离 |
| 两个 await 之间的共享变量 | **不安全**（随时可能被切） | **安全**（天然原子） |
| 跨 await 的读-改-写 | 不安全 | **也不安全** |
| 需要加锁的场景 | 几乎所有共享变量 | 只有跨 await 的共享变量 |

**协程比线程安全得多**：需要加锁的场景远少于线程。

---

## 8. 实际框架中的 HITL

### LangGraph 中的 human_in_the_loop

```python
from langgraph.graph import StateGraph

def agent_node(state):
    # agent 思考，决定调工具
    return {"pending_tool_call": {...}}

def human_review_node(state):
    # 这里会暂停，等人输入（通过 interrupt）
    pass

# 构建图：agent → 人审 → 执行
graph = StateGraph()
graph.add_node("agent", agent_node)
graph.add_node("human_review", human_review_node)
graph.add_node("execute", execute_node)

graph.add_edge("agent", "human_review")
graph.add_edge("human_review", "execute")

# 编译时开启 HITL：在 human_review 节点前暂停
app = graph.compile(interrupt_before=["human_review"])

# 运行到 human_review 前会暂停
result = await app.ainvoke({"input": "..."})

# 人确认后继续
result = await app.ainvoke(None, config={"configurable": {"thread_id": "1"}})
```

LangGraph 用 `interrupt_before` 在指定节点前暂停，人确认后用 `ainvoke(None, ...)` 恢复执行。

---

## 9. 审批中断边界：用户直接发送新请求

正常流程假设用户会对 pending 任务点击“同意”或“拒绝”，但真实用户可能跳过审批，直接发送一条新消息开启其他任务。HITL 系统必须显式处理这种状态切换。

### 9.1 关键概念

- **pending**：agent 已启动但仍在等待用户确认的任务状态，包括工具名、参数、中间结果和 `status=waiting_approval` 等信息。
- **落库**：将 agent 的任务状态、结果和 pending 数据持久化，用于恢复、查询和审计。

### 9.2 旧 pending 残留的风险

| 问题类型 | 原因 | 后果 |
|---------|------|------|
| 被覆盖 | 落库按 `user_id` 笼统更新，不区分任务记录 | 旧 pending 丢失，或者新任务数据被污染 |
| 误恢复 | 查询 `status='waiting_approval'` 时命中旧记录 | 系统恢复到用户已经放弃的审批界面 |
| 误执行 | 定时任务扫描 pending 并在超时后自动执行 | 未经批准的旧操作可能被执行 |

### 9.3 核心方案：先终结旧状态，再创建新任务

```python
async def handle_new_request(user_id, new_prompt):
    # 1. 保留旧记录，但使其退出待审批集合
    await db.execute(
        "UPDATE pending_tasks SET status='abandoned' "
        "WHERE user_id=? AND status='waiting_approval'",
        user_id
    )

    # 2. 新任务创建独立记录，后续始终按 task_id 精确更新
    new_task_id = await db.execute(
        "INSERT INTO pending_tasks (user_id, tool, args, status) "
        "VALUES (?, ?, ?, 'waiting_approval') RETURNING id",
        user_id, new_tool, new_args
    )

    return await agent.run(new_prompt)
```

这里的两个措施缺一不可：

| 措施 | 解决的问题 | 说明 |
|------|-----------|------|
| 将旧任务标记为 `abandoned` | 防止误查询、误恢复和误执行 | 不直接删除，便于审计和追溯 |
| 按具体任务 ID 写入 | 防止任务之间相互覆盖 | 不能只按 `user_id` 更新任务表 |

标记 `abandoned` 只能解决“旧任务被误查”，不能解决“记录被覆盖”；后者必须通过按任务 ID 精确更新来保证。

### 9.4 用户一直不回答审批问题

“先询问用户要继续还是丢弃”本身也可能无限等待，因此必须设置兜底策略。

**限制询问轮数：**

```python
for round in range(3):
    user_input = await ask_user("旧任务待审批，继续还是丢弃？")
    if "继续" in user_input:
        return await resume_pending(old_pending)
    if "丢弃" in user_input:
        await abandon_pending(old_pending)
        break

    await answer_question(user_input)
else:
    await abandon_pending(old_pending)
```

**设置审批超时：**

```python
try:
    user_input = await asyncio.wait_for(get_user_input(), timeout=60)
except asyncio.TimeoutError:
    await abandon_pending(old_pending)
```

**将新消息视为隐含放弃：**

```python
await abandon_old_pending(user_id)
return await agent.run(new_prompt)
```

### 9.5 如何选择处理策略

| 旧 pending 类型 | 推荐做法 | 原因 |
|-----------------|---------|------|
| 可恢复操作（发邮件、查资料） | 收到新消息后标记放弃 | 用户可以重新发起 |
| 不可逆操作（删数据、付款） | 先询问，并设置轮数或超时 | 不能静默丢弃，也不能无限等待 |
| 有时效操作（下单、预约） | 超时自动放弃 | 超过时限后继续执行已经没有意义 |

通用原则是：新请求到来时先处理旧 pending；使用 `abandoned` 保留审计记录；所有状态变更按任务 ID 精确写入；任何等待用户回答的流程都必须有轮数或时间上限。

> 用户不按 approve/reject 的预期路径回复是常态，而不是异常。HITL 设计必须把“用户转而发送新请求”作为正式状态转换处理。

---

## 10. 速查表

### 三个场景速查

| 场景 | 回调名 | 人做什么 | 时机 |
|------|--------|---------|------|
| 工具调用审批 | `on_tool_call` | 批准/拒绝 | 调工具前 |
| 内容审核 | `on_review` | 查看/修改/打回 | 生成内容后 |
| 多步任务介入 | `on_step_review` | 继续/改步骤/停 | 每步完成后 |

### 数据安全速查

| 状态类型 | 会错乱吗 | 怎么处理 |
|---------|---------|---------|
| 协程的局部变量 | 不会 | 天然隔离 |
| 无 await 的共享变量 | 不会 | 天然原子 |
| 跨 await 的共享变量 | 会 | `asyncio.Lock` 或用数据库 |
| 每用户独立 session | 不会 | 用户间不共享 |

### 一句话理解

> Human in the Loop 是 **"agent 自动跑到关键节点，暂停问人，人确认/修改后再继续"**。本质是用异步回调问人——`await on_xxx(...)` 等人响应，人返回结果后 agent 据此继续。配合 asyncio，等人时不卡线程，能同时处理多个用户的审批。最常用于工具调用审批、内容审核、多步任务中途介入。多步任务改了步骤要重新规划剩余步骤，单线程多用户靠局部变量隔离和数据库处理并发安全。
