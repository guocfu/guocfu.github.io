# Python asyncio 深入理解学习文档

> 从对比到原理，从单线程模型到事件循环，从协程调度到操作系统底层，逐层递进理解 asyncio。

---

## 目录

1. [引言与基础概念](#1-引言与基础概念)
  - [1.1 为什么需要 asyncio](#11-为什么需要-asyncio)
  - [1.2 什么是 asyncio](#12-什么是-asyncio)
  - [1.3 什么是协程（coroutine）—— 两层含义](#13-什么是协程coroutine-两层含义)
  - [1.4 什么是](#14-什么是-await) `await`
  - [1.5 什么是](#15-什么是-async-def) `async def`
   - [1.6 四个概念的关系](#16-四个概念的关系)
   - [1.7 三个 async 语法结构](#17-三个-async-语法结构)
2. [第一层：异步与同步的对比](#2-第一层异步与同步的对比)
3. [第二层：asyncio 的单线程模型](#3-第二层asyncio-的单线程模型)
4. [第三层：事件循环是什么](#4-第三层事件循环是什么)
5. [第四层：精确计时的三层接力](#5-第四层精确计时的三层接力)
6. [第五层：协程调度——协作式而非抢占式](#6-第五层协程调度协作式而非抢占式)
7. [第六层：B 到点时谁来唤醒它](#7-第六层b-到点时谁来唤醒它)
8. [第七层：asyncio.run 会阻塞主线程](#8-第七层asynciorun-会阻塞主线程)
9. [线程 vs 协程：区别与 agent 开发场景](#9-线程-vs-协程区别与-agent-开发场景)
    - [9.1 核心区别](#91-核心区别)
    - [9.2 为什么 agent 开发首选协程](#92-为什么-agent-开发首选协程)
    - [9.3 关键铁律：用异步库，别用阻塞库](#93-关键铁律用异步库别用阻塞库)
    - [9.4 回调：agent 开发中的常见模式](#94-回调agent-开发中的常见模式)
    - [9.5 应用场景速查](#95-应用场景速查)
    - [9.6 agent 开发常用模式](#96-agent-开发常用模式)
    - [9.7 一句话总结](#97-一句话总结)
10. [常见陷阱与最佳实践](#10-常见陷阱与最佳实践)
11. [核心概念速查表](#11-核心概念速查表)
    - [11.1 关键术语](#111-关键术语)
    - [11.2 关键机制](#112-关键机制)
    - [11.3 三层计时接力](#113-三层计时接力)
    - [11.4 线程 vs 协程速查](#114-线程-vs-协程速查)
    - [11.5 两条铁律](#115-两条铁律)
    - [11.6 一句话理解 asyncio](#116-一句话理解-asyncio)

---

> 参考文档：[https://zhuanlan.zhihu.com/p/698683843](https://zhuanlan.zhihu.com/p/698683843)

## 1. 引言与基础概念

### 1.1 为什么需要 asyncio

在传统同步编程中，程序遇到 I/O 操作（网络请求、文件读写、数据库查询）时会**阻塞**——整个线程停下来等待，期间什么都做不了。

但现实是：**大部分时间都花在"等待"上**，CPU 实际计算的时间很短。如果能让程序在"等待 I/O"时去做别的事，效率就能大幅提升。

asyncio 就是 Python 为解决这个问题提供的方案：**在单线程里，通过协程在 await 点之间切换，让多个 I/O 任务并发推进。**

```python
# 同步：3 个任务各睡 2 秒，总耗时 6 秒
def task():
    time.sleep(2)
# 串行调用 3 次 → 6 秒

# 异步：3 个任务各睡 2 秒，总耗时 2 秒
async def task():
    await asyncio.sleep(2)
# 并发调用 3 次 → 2 秒（睡眠时间重叠）
```



### 1.2 什么是 asyncio

`asyncio` 是 Python 标准库中的一个**模块**（`import asyncio`），它是 Python 用于编写**并发代码**的库，使用 **async/await 语法**。

更具体地说，asyncio 提供了一整套运行时基础设施：

- **事件循环（event loop）**：调度和执行协程、处理 I/O 和定时器的运行时核心（详见第 4 节）
- **协程（coroutine）**：用 `async def` 定义的并发单元
- **任务（Task）**：对协程的包装，让协程能被事件循环调度
- **Future**：表示一个"未来会有结果"的对象，是 Task 的基类
- **同步原语**：`asyncio.Lock`、`asyncio.Queue`、`asyncio.Event` 等，用于协程间协作
- **I/O 工具**：`asyncio.sleep`、网络通信、子进程管理等

所以 **asyncio 不是一个单独的概念，而是一整套"协程 + 事件循环 + 工具集"的框架**。平时我们说"用 asyncio"，其实是在用这套框架来跑协程。

### 1.3 什么是协程（coroutine）—— 两层含义

在 Python 中，"协程（coroutine）"有**两层含义**，理解这两层是掌握 asyncio 的前提：

#### 第一层：语法层面的概念

**用** `async def` **定义的函数就是一个 coroutine。** 它带来的效果是：函数内部可以使用 `await` 关键字。

反过来就是说：一个普通的 `def` 定义的函数，内部**不能**用 `await`，否则会触发语法错误（`SyntaxError: 'await' outside function`，或 `SyntaxError: 'await' outside async function`）。

```python
async def my_coroutine():    # ← 这是一个 coroutine（语法层面）
    await asyncio.sleep(1)   # ← 因为是 async def，所以内部可以用 await

def normal_function():       # ← 这不是 coroutine
    await asyncio.sleep(1)   # ← SyntaxError！普通函数里不能用 await
```



#### 第二层：运行时层面的概念

**coroutine 也是 Python 解释器里内置的一个类。** 当我们调用 `async def` 定义的函数时，得到的返回值的类型就是 `coroutine`（一个 coroutine 对象）。

```python
async def my_coroutine():
    await asyncio.sleep(1)

result = my_coroutine()      # ← 调用它，不会执行函数体！
print(type(result))          # <class 'coroutine'>
```

关键点：**调用** `async def` **函数不会立即执行函数体**，而是返回一个 coroutine 对象。这个对象需要被 `await`、`asyncio.run()`、或 `asyncio.create_task()` 才能真正开始执行。

```python
# 三种让 coroutine 跑起来的方式：
asyncio.run(my_coroutine())              # 顶层入口
await my_coroutine()                      # 在另一个 async 函数里
task = asyncio.create_task(my_coroutine())  # 包装成 Task 交给事件循环调度
```



#### 两层含义的关系


| 层面    | 对象                    | 何时产生 |
| ----- | --------------------- | ---- |
| 语法层面  | `async def` 定义的函数本身   | 写代码时 |
| 运行时层面 | 调用该函数返回的 coroutine 对象 | 运行时  |


一句话总结：`async def` **定义的是协程函数，调用它得到的是协程对象；协程对象需要被 await 或事件循环调度才会真正执行。**

### 1.4 什么是 `await`

`await` 是一个**关键字**，只能用在 `async def` 定义的函数内部。它的作用是：

**暂停当前协程，等待一个"可等待对象（awaitable）"完成，并拿到它的结果。**

```python
async def example():
    # await 会暂停 example()，等 asyncio.sleep(1) 完成
    # 期间控制权交还给事件循环，其他协程可以跑
    await asyncio.sleep(1)
    print("1 秒后")
```

`await` 后面跟的对象必须是 **awaitable**（可等待对象），包括：

- **coroutine 对象**：`await some_coroutine()`
- **Task 对象**：`await some_task`
- **Future 对象**：`await some_future`
- **任何实现了** `__await__` **方法的对象**

`await` 做了两件事：

1. **让出控制权**：把当前协程挂起，控制权回到事件循环，事件循环可以去跑别的协程
2. **等待恢复**：当被 await 的对象完成时，事件循环把当前协程放回就绪队列，恢复执行，`await` 表达式的值就是被等待对象的结果

```python
async def fetch_data():
    await asyncio.sleep(1)    # 让出控制权，1 秒后被事件循环恢复
    return "data"

async def main():
    result = await fetch_data()   # await 拿到 coroutine 的返回值
    print(result)                  # "data"
```



### 1.5 什么是 `async def`

`async def` 是 Python 的语法，用来**定义协程函数**。它和普通 `def` 的区别：


|                | `def`        | `async def`            |
| -------------- | ------------ | ---------------------- |
| 定义的类型          | 普通函数         | 协程函数                   |
| 调用时            | 立即执行函数体，返回结果 | 不执行，返回 coroutine 对象    |
| 内部能否用 `await`  | 不能           | 能                      |
| 内部能否用 `return` | 能，返回值        | 能，作为协程的结果              |
| 内部能否用 `yield`  | 能（生成器）       | 能（异步生成器，需 `async for`） |


```python
def normal():
    return 42              # 调用 normal() → 42

async def coroutine_fn():
    return 42              # 调用 coroutine_fn() → <coroutine object>
                          # 需要 await coroutine_fn() → 42
```



### 1.6 四个概念的关系

```
async def  ──定义──→  协程函数（语法层面）
                          │
                       调用
                          ↓
                    coroutine 对象（运行时层面）
                          │
                       await / asyncio.run / create_task
                          ↓
                    交给事件循环调度执行
                          │
                    （事件循环是 asyncio 提供的运行时核心）
```

- `async def` 定义协程函数
- 调用协程函数得到 coroutine 对象
- `await` 让协程对象开始执行并等待其完成（同时让出控制权）
- `asyncio` 提供事件循环来调度这些协程

理解了这四个概念，后面讲的事件循环、调度、计时才有基础。

### 1.7 三个 async 语法结构

`async` 一共出现在 **3 个语法结构**里。其中 `async def` 用于定义协程（可在模块顶层、类中直接使用），`async with` 和 `async for` 只能在 `async def` 定义的协程内部使用：

| 语法 | 作用 | 对应的同步语法 |
|------|------|--------------|
| `async def` | 定义协程函数 | `def` |
| `async with` | 异步上下文管理器（异步获取/释放资源） | `with` |
| `async for` | 异步迭代（每次取元素都要 await） | `for` |

#### `async with`：异步版的 `with`

普通 `with` 进入时调 `__enter__`，退出时调 `__exit__`。`async with` 进入时调 `__aenter__`（可以 await），退出时调 `__aexit__`（可以 await）。用于需要异步获取/释放资源的场景，比如异步打开/关闭 HTTP 连接：

```python
async with session.get(url) as resp:   # 异步打开连接
    data = await resp.text()
# 离开 with 块时异步关闭连接
```

#### `async for`：异步版的 `for`

普通 `for` 遍历的元素已经全部就绪；`async for` 遍历的元素**要 await 才能拿到**——每次取下一个元素都是一个 await 点，等待时让出控制权，不卡事件循环。

最典型的场景是 **LLM 流式输出**：token 是一个一个到达的，不是一次性全到：

```python
async for chunk in stream:          # 每来一个 token 就循环一次
    token = chunk.choices[0].delta.content
    print(token, end="", flush=True)
```

等价于：

```python
while True:
    chunk = await stream.__anext__()   # await 等下一个元素
    if chunk is None:
        break
    print(chunk)
```

每次 `await` 等下一个 chunk 时，当前协程让出控制权，事件循环可以去跑别的协程——这就是流式输出不会卡死事件循环的原因。

#### 三个语法可以组合使用

```python
async def fetch(url):
    async with session.get(url) as resp:      # 异步获取资源
        async for line in resp.content:       # 异步迭代每一行
            process(line)
```

---



## 2. 第一层：异步与同步的对比



### 2.1 同步版本

```python
import time

def normal_hello_world():
    now = time.time()
    time.sleep(1)
    print(time.time() - now)
    print("Hello, world!")
    time.sleep(1)
    print(time.time() - now)

now = time.time()
normal_hello_world()
normal_hello_world()
normal_hello_world()
print(f"Total time: {time.time() - now}")
```

**执行过程**（串行）：


| 时间   | 事件                       |
| ---- | ------------------------ |
| 0–2s | 第 1 次调用：打印 1.0、Hello、2.0 |
| 2–4s | 第 2 次调用                  |
| 4–6s | 第 3 次调用                  |


**总耗时 ≈ 6 秒**。`time.sleep` 是阻塞调用，整个线程被挂起，没法做别的事。

### 2.2 异步版本

```python
import asyncio
import time

async def async_hello_world():
    now = time.time()
    await asyncio.sleep(1)
    print(time.time() - now)
    print("Hello, world!")
    await asyncio.sleep(1)
    print(time.time() - now)

async def main():
    await asyncio.gather(
        async_hello_world(),
        async_hello_world(),
        async_hello_world()
    )

now = time.time()
asyncio.run(main())
print(f"Total time: {time.time() - now}")
```

**执行过程**（并发）：


| 时间   | 事件                                    |
| ---- | ------------------------------------- |
| 0.0s | 三个协程同时 `await asyncio.sleep(1)`，让出控制权 |
| 1.0s | 三个协程同时恢复，打印 ≈1.0 和 Hello，再次 await     |
| 2.0s | 三个协程同时恢复，打印 ≈2.0                      |


**总耗时 ≈ 2 秒**。`asyncio.sleep` 是非阻塞的，让出控制权后其他协程可以跑，等待时间重叠。

### 2.3 核心区别


|         | `time.sleep` | `await asyncio.sleep` |
| ------- | ------------ | --------------------- |
| 阻塞对象    | 整个线程         | 仅当前协程                 |
| 等待期间    | 啥也做不了        | 其他协程可以跑               |
| 实现方式    | 操作系统系统调用     | Python 层的协程切换         |
| 多次调用总耗时 | 累加           | 取最大值（并发）              |


---



## 3. 第二层：asyncio 的单线程模型



### 3.1 一个关键认知

**asyncio 默认运行在单一线程中。** 所有协程共享同一个事件循环、同一个线程。

```
┌──────────────── 单一线程 ────────────────┐
│  事件循环（event loop）                   │
│  ┌──────┐  ┌──────┐  ┌──────┐             │
│  │协程A │  │协程B │  │协程C │  ← 轮流执行  │
│  └──────┘  └──────┘  └──────┘             │
└──────────────────────────────────────────┘
```



### 3.2 验证单线程

```python
import asyncio
import threading

async def task(name):
    print(f"{name}: thread = {threading.get_ident()}")
    await asyncio.sleep(1)
    print(f"{name}: thread = {threading.get_ident()}")

async def main():
    await asyncio.gather(task("A"), task("B"), task("C"))

asyncio.run(main())
```

输出中所有 `threading.get_ident()` 都是**同一个数字**——证明协程跑在同一个线程里。

### 3.3 并发 ≠ 并行


| 概念                  | 含义               | asyncio |
| ------------------- | ---------------- | ------- |
| **并发（concurrency）** | 多个任务"推进中"，可能交替执行 | ✓ 提供    |
| **并行（parallelism）** | 多个任务"同一时刻"真正同时执行 | ✗ 默认不提供 |


asyncio 提供的是**并发**——通过在 await 点切换协程，让多个任务交替推进。但因为 I/O 等待时间被"重叠"，效果上很像并行。

### 3.4 什么时候单线程不够用


| 需求                | 推荐方案                          |
| ----------------- | ----------------------------- |
| I/O 密集（网络/磁盘/数据库） | `asyncio` 单线程多协程              |
| CPU 密集（数值计算/图像处理） | `multiprocessing` 多进程         |
| 两者混合              | asyncio + ProcessPoolExecutor |


CPU 密集任务不会主动 `await`，会独占事件循环——这时需要多进程真正并行。

---



## 4. 第三层：事件循环是什么



### 4.1 定义：事件驱动的调度核心

**事件循环（event loop）是 asyncio 提供的运行时调度核心**——它是一个负责调度和执行协程、处理 I/O 事件和定时器的运行时基础设施。

需要澄清一个常见误解：**事件循环不等于** `while True`。`while True` 只是它实现"反复处理事件"这一行为的一种代码形式，而不是它的本质。事件循环的本质是一个**事件驱动的调度器**，它的职责是：

1. **监听事件源**：哪些 I/O 就绪了、哪些定时器到期了、哪些回调被显式提交了
2. **分发事件**：把就绪的事件对应的回调（包括"恢复某个协程"）放进就绪队列
3. **执行回调**：依次执行就绪队列里的回调，每个回调会驱动某个协程往下跑一小段，直到该协程再次 `await` 让出

换句话说，事件循环是一个**"等事件 → 处理事件 → 跑协程直到它让出 → 再等事件"**的循环。**`while` **循环只是承载这个过程的语法形式，真正重要的是它**事件驱动**的工作方式——没事的时候真的把线程让给操作系统（`select/poll/epoll`），有事的时候才被唤醒干活。

伪代码（注意：这只是示意其工作流程，并非真实实现）：

```python
class EventLoop:
    def __init__(self):
        self.ready = deque()        # 就绪队列
        self.timers = []            # 定时器堆（按到期时间排序）
        self.io_waiters = {}        # 等 I/O 的任务

    def run_forever(self):
        while True:
            # 1. 把到期的定时器移到就绪队列
            now = time.monotonic()
            while self.timers and self.timers[0].deadline <= now:
                timer = heappop(self.timers)
                self.ready.append(timer.callback)

            # 2. 等待 I/O 或最近的定时器
            timeout = self.timers[0].deadline - now if self.timers else None
            self.poll_io(timeout)

            # 3. 依次执行就绪队列里的任务
            n = len(self.ready)
            for _ in range(n):
                callback = self.ready.popleft()
                callback()        # ← 跑协程的下一小段
```

> **再次强调**：上面这段 `while True` 只是事件循环工作流程的简化示意。真实的事件循环（如 CPython 的 `BaseEventLoop`、uvloop）远比这复杂——它还要处理信号、任务取消、异常传播、子进程、延迟回调等。但核心思想就是上面这三步：**检查到期定时器 → 等待 I/O（必要时把线程让给 OS）→ 执行就绪回调**。



### 4.2 比喻

想象一个柜台只有一个工作人员（单线程）：

- **同步方式**：他帮 A 办业务，A 说"我等个电话，1 分钟后回来"，工作人员就**站在原地发呆**等 1 分钟，B、C 排在后面干等。
- **异步方式**：他帮 A 办业务，A 说"我等个电话，1 分钟后回来"，工作人员**立刻转头去帮 B**，再帮 C，等 A 的电话来了再回来继续。

工作人员始终只有一个（单线程），但因为他在"等待"时去做了别的事，整体效率大大提升。

### 4.3 事件循环的核心数据结构


| 数据结构        | 作用                                |
| ----------- | --------------------------------- |
| **就绪队列**    | 存放"立刻可以跑"的回调                      |
| **定时器堆**    | 存放 `(deadline, callback)`，按到期时间排序 |
| **I/O 等待表** | 存放"等某个文件描述符可读/可写"的回调              |


事件循环每轮都在维护这三个结构，决定"下一个该跑谁"。

---



## 5. 第四层：精确计时的三层接力

这是理解 asyncio 最关键的一层：**事件循环自己不会"睡"，它必须委托操作系统，操作系统靠硬件时钟感知时间。**

### 5.1 事件循环自己不会"睡"

事件循环就是一段 Python 代码，跑在普通线程里。它本身**没有"等待"的能力**——要么在执行代码，要么在执行代码的路上。

当所有协程都在 `await`、事件循环没活干时，它有两种选择：

- **方案 A**：写个死循环不停查时间 → CPU 满载空转，浪费电
- **方案 B**：调用操作系统提供的"帮我睡 N 秒"接口，让 OS 把线程挂起，到点再叫我 → CPU 真正空闲，节能

asyncio 选 B。这个接口就是 `select` / `poll` / `epoll` / `kevent` 等系统调用。

### 5.2 三层分工

```
┌─────────────────────────────────────────┐
│  Python 事件循环（用户态代码）           │
│  职责：决定"要等多久"、"等到了干什么"      │
│  → 调用 select(timeout=1.0)              │
└────────────────┬────────────────────────┘
                 │ 系统调用（陷入内核态）
                 ▼
┌─────────────────────────────────────────┐
│  操作系统内核                             │
│  职责：把这个线程从"可运行队列"里移走      │
│        设一个内核定时器，1 秒后到期        │
│        线程真正"睡着"，CPU 可以去跑别的进程 │
└────────────────┬────────────────────────┘
                 │ 内核定时器靠硬件驱动
                 ▼
┌─────────────────────────────────────────┐
│  硬件时钟（主板上的定时器芯片/HPET）       │
│  职责：每过一段时间向 CPU 发一个中断信号    │
│        内核收到中断后检查"谁的定时器到了"   │
└─────────────────────────────────────────┘
```



### 5.3 为什么需要操作系统

因为**"让线程真正停下来不消耗 CPU"这件事，Python 自己做不到**。

Python 代码只能在用户态跑。要让 CPU 真的不再执行这个线程，必须由操作系统把它从调度队列里拿掉。这件事只有内核能做——内核管理着所有线程的调度，它说"这个线程先别跑了"，CPU 才不会去执行它。

用户态的死循环看起来是"在等"，但对操作系统来说这个线程在**满负荷工作**，CPU 占用率 100%。只有调用 `select/sleep` 这类系统调用，操作系统才知道"哦你是要等"，才会真的让你停。

### 5.4 为什么需要硬件时钟中断

因为**操作系统自己也不会主动"知道"时间过了多久**。

操作系统内核也是一段代码，它跑在 CPU 上。CPU 本身没有"时间感"——它只会一条一条地取指令执行。如果没有任何外部信号，内核根本不知道"1 秒过去了"。

那"时间流逝"靠谁来通知？靠**硬件时钟中断**：

- 主板上有一个定时器芯片（现代电脑一般是 HPET 或 local APIC timer）
- 操作系统启动时把它配置成"每 1 毫秒（或更短）发一次中断"
- 每次中断，CPU 暂停当前工作，跳到内核的中断处理程序
- 内核在中断处理程序里检查："有没有哪个定时器到期了？"
- 如果有，就把对应线程重新放回"可运行队列"



### 5.5 完整唤醒链条

```
硬件定时器每毫秒发中断
  → 内核在中断处理里检查定时器堆
  → 发现"B 的 1 秒定时器到期了"
  → 把等待这个定时器的线程（事件循环所在线程）标记为可运行
  → 下次调度时 CPU 重新执行这个线程
  → 事件循环的 select() 调用返回
  → 事件循环继续往下跑，把 B 放进就绪队列，执行 B
```



### 5.6 真实例子

```python
async def main():
    await asyncio.sleep(1)
    print("醒了")

asyncio.run(main())
```

执行过程：

1. `asyncio.run` 启动事件循环（Python 代码，跑在主线程）
2. `main()` 协程开始执行
3. `await asyncio.sleep(1)`：
  - Python 层：把 `(deadline=now+1.0, callback=继续main)` 放进 timer 堆
  - `main` 让出控制权，回到事件循环
4. 事件循环发现：没有就绪协程，只有 timer 堆里最早到期的是 1.0 秒后
5. 事件循环调用 `select(timeout=1.0)` ← **这一步进入内核**
6. 操作系统把主线程从可运行队列移走，登记一个 1 秒的内核定时器
7. CPU 去跑别的进程（或者空闲降频省电）
8. 1 秒后，硬件时钟中断触发
9. 内核中断处理程序发现"主线程的定时器到期了"，把主线程放回可运行队列
10. CPU 重新执行主线程，`select()` 系统调用返回
11. 事件循环拿回控制权，检查 timer 堆，把 `继续main` 放进就绪队列
12. 执行 `继续main`，打印"醒了"



### 5.7 三层职责总结


| 层        | 职责                 |
| -------- | ------------------ |
| **事件循环** | 决定"要等多久"、"等到了干什么"  |
| **操作系统** | 把线程挂起、登记内核定时器、到点唤醒 |
| **硬件时钟** | 周期性发中断，让内核感知时间流逝   |


Python 的 asyncio 只负责最上面那一层，下面两层是操作系统和硬件的本职工作，asyncio 只是"调用"它们而已。

---



## 6. 第五层：协程调度——协作式而非抢占式



### 6.1 一个关键问题

> 如果一个协程还在跑，另一个协程到点了怎么办？

**答案：事件循环不会打断正在跑的协程。** 那个到点的协程会被放进就绪队列，但必须等当前协程主动 `await` 让出控制权后，事件循环才有机会去执行它。

这是 asyncio 和多线程最大的区别——**协作式调度（cooperative）**，而不是抢占式（preemptive）。

### 6.2 为什么事件循环没法打断协程

因为事件循环本身也是代码，它和协程跑在同一个线程里。当协程在执行时，事件循环的 `while` 循环根本没在转——它在等协程把控制权交回来。

```
事件循环：while True: 挑一个协程 → 跑它 → 它 await → 我继续转
                                    ↑
                            协程没 await，我就停在这里干等
```

Python 的协程切换是**函数调用层面的"返回"**，不是操作系统层面的线程切换。操作系统没法在协程执行到一半时强行切走，因为对操作系统来说，整个 asyncio 程序就是"一个普通线程在跑一段代码"。

### 6.3 用代码验证这个现象

```python
import asyncio
import time

async def busy():
    print(f"[{time.time()-start:.2f}] busy 开始")
    end = time.time() + 2
    while time.time() < end:
        pass
    print(f"[{time.time()-start:.2f}] busy 结束")

async def waiter():
    print(f"[{time.time()-start:.2f}] waiter 准备睡 1 秒")
    await asyncio.sleep(1)
    print(f"[{time.time()-start:.2f}] waiter 醒了")

async def main():
    await asyncio.gather(busy(), waiter())

start = time.time()
asyncio.run(main())
```

输出：

```
[0.00] busy 开始
[0.00] waiter 准备睡 1 秒
[2.00] busy 结束
[2.00] waiter 醒了        ← 本该 1.00 醒，被 busy 拖到 2.00
```

`waiter` 本来 1 秒就该醒，但因为 `busy` 占着 CPU 不放，它硬生生等到 2 秒才被恢复。

### 6.4 和多线程的对比


|        | asyncio 协程   | 多线程           |
| ------ | ------------ | ------------- |
| 调度方式   | 协作式（自己让出）    | 抢占式（OS 强制切换）  |
| 一个任务卡住 | 拖累全部         | 其他线程还能跑       |
| 切换时机   | 只在 `await` 点 | 任何时候（时间片到/阻塞） |
| 切换成本   | 低（函数返回级别）    | 较高（内核态切换）     |
| 数据安全   | 一般不用加锁       | 需要锁/同步原语      |




### 6.5 asyncio 的契约

> **协程必须自觉** `await`**，否则事件循环没法工作。**

这是 asyncio 的铁律：协程内部必须频繁 `await`，把控制权交还给事件循环。否则"并发"就退化成"串行"了。

---



## 7. 第六层：B 到点时谁来唤醒它



### 7.1 简短答案

**没有人。** B 不会在到点的那一刻被"放进"就绪队列。

"到点了"这件事本身**不是一个事件，而是一个状态**——它只是一个被存在堆里的数字（deadline）。真正把 B 放进就绪队列的，是**事件循环在重新拿到控制权后，主动去检查那个堆**，发现"B 的 deadline 已经过了"，才把它移过去。

### 7.2 关键认知：没有后台线程在计时

asyncio 是单线程的，没有任何后台线程在帮你盯时间。整个程序里**只有一个执行流**，它要么在跑事件循环，要么在跑某个协程。当协程 A 在跑的时候，这个唯一的执行流就在 A 的代码里，事件循环的 `while` 循环根本没在转。

### 7.3 场景一：B 到点时事件循环正在跑别的协程（没有控制权）

```
t = 0.0s  B 执行 await asyncio.sleep(1)
         → 事件循环把 (deadline=1.0, callback=恢复B) 塞进 timer 堆
         → B 让出控制权（return）
         → 事件循环拿回控制权

t = 0.0s  事件循环从就绪队列挑 A 来跑
         → 控制权交给 A
         → 事件循环"暂停"在调用 A 的那一行，等 A 返回
         → 此时事件循环没有任何机会去检查 timer 堆

t = 1.0s  B 的 deadline 到了
         → 但此刻执行流在 A 的代码里，事件循环没控制权
         → timer 堆里那条记录静静地躺着，没人检查它
         → "到期"这件事不会触发任何动作，只是堆里一个数字"过期了"

t = 1.5s  A 终于 await 了，让出控制权
         → 执行流回到事件循环
         → 事件循环重新"活"过来，开始干活：
            1. 检查 timer 堆：deadline=1.0，现在 1.5，过了！
            2. 把"恢复 B"这个 callback 放进就绪队列
            3. 从就绪队列取出来执行
         → B 恢复（比应到时间晚了 0.5s）
```

**关键**：B 到点时，事件循环正忙于跑 A，没有机会检查 timer 堆。B 的"到期"是被动的——只是堆里一个数字过期了，要等事件循环重新拿到控制权后主动检查才能发现。

### 7.4 场景二：B 到点时事件循环空闲（没有协程可跑）

```
t = 0.0s  B 执行 await asyncio.sleep(1)
         → 事件循环把 (deadline=1.0, callback=恢复B) 塞进 timer 堆
         → B 让出控制权
         → 事件循环拿回控制权

t = 0.0s  事件循环检查就绪队列：空
         → 检查 timer 堆：最早到期的是 1.0 秒后
         → 调用操作系统的 select(timeout=1.0)
         → 操作系统把当前线程挂起，登记一个 1 秒的内核定时器
         → CPU 真正空闲（可以跑别的进程或降频省电）
         → 此时事件循环"睡"在 select 这个系统调用里

t = 1.0s  硬件时钟中断触发
         → 内核中断处理程序发现"主线程的 1 秒定时器到期了"
         → 把主线程重新标记为可运行
         → CPU 重新执行主线程，select() 系统调用返回
         → 事件循环拿回控制权

t = 1.0s  事件循环开始干活：
            1. 检查 timer 堆：deadline=1.0，现在 1.0，正好到期
            2. 把"恢复 B"这个 callback 放进就绪队列
            3. 从就绪队列取出来执行
         → B 准时恢复
```

**关键**：事件循环空闲时，它会把"等待"这件事**委托给操作系统**。操作系统用硬件时钟中断来精确计时，到点后唤醒线程，事件循环才能继续检查 timer 堆并恢复 B。这是唯一能"准时"的路径。

### 7.5 两种场景的对比


|           | 场景一（有协程在跑）  | 场景二（事件循环空闲）     |
| --------- | ----------- | --------------- |
| B 到点时谁在干活 | 协程 A        | 操作系统（线程被挂起）     |
| 事件循环有控制权吗 | 没有          | 没有（睡在 select 里） |
| 谁发现 B 到期  | 事件循环（A 让出后） | 操作系统（硬件中断）      |
| 发现的时机     | A 让出后才能发现   | 准时发现            |
| B 实际恢复时间  | 晚于 deadline | 约等于 deadline    |




### 7.6 一句话总结

> "B 到点"本身不触发任何动作，它只是 timer 堆里一条记录的状态。真正把 B 恢复的，永远是**事件循环自己**——区别只在于：事件循环空闲时，它能委托操作系统精确守时；事件循环被协程占用时，它只能等协程让出后才能"补查"，B 会被延迟唤醒。

asyncio 的"准时"是有条件的：**只有当所有协程都乖乖 await、事件循环有机会调用操作系统等待时，定时器才是准的。**

---



## 8. 第七层：asyncio.run 会阻塞主线程



### 8.1 一个关键认知

**主线程启动事件循环之后，会被事件循环"卡住"**，没法继续往下执行——直到事件循环结束。

```python
import asyncio
import time

async def main():
    await asyncio.sleep(1)
    print("main 完成")

print("before")          # ① 同步代码，先执行
asyncio.run(main())      # ② 这里会"卡住"，直到 main() 跑完
print("after")           # ③ 等 asyncio.run 返回后才执行
```

执行顺序：

```
before
（1 秒过去）
main 完成
after
```



### 8.2 为什么不能"边跑事件循环边往下执行"

因为主线程只有**一个执行流**。事件循环本身就是一个不停转的循环，它需要这个线程不停地"挑协程 → 跑 → 看谁该跑 → 再挑……"。线程要么在跑事件循环，要么在跑别的代码，**不能同时干两件事**。

打个比方：你雇了一个员工（主线程），让他当调度员（事件循环）。他一旦开始当调度员，就一直在调度，没空去做别的活。要等所有任务都处理完，他才能从调度员的岗位上下来，去做下一件事。

### 8.3 asyncio.run 的简化实现

```python
def asyncio_run(main):
    loop = new_event_loop()
    try:
        return loop.run_until_complete(main)   # ← 主线程卡在这里
    finally:
        loop.close()

def run_until_complete(self, main):
    task = self.create_task(main)
    while not task.done():      # ← 阻塞的根源
        self._run_once()        # 跑一轮：检查 timer、跑就绪协程、select 等待
    return task.result()
```

`run_until_complete` 里的 `while not task.done()` 就是阻塞的根源——主线程在这里转圈，转一圈处理一轮事件，直到 `main` 完成。这个 `while` 不退出，`asyncio.run` 就不返回，后面的代码就没机会跑。

### 8.4 想"边跑事件循环边干别的"怎么办



#### 方式 1：把"别的代码"也写成协程，放进事件循环（推荐）

```python
async def other_work():
    while True:
        print("我在干别的")
        await asyncio.sleep(0.5)

async def main():
    await asyncio.gather(
        other_work(),
        some_async_task()
    )

asyncio.run(main())   # 两件事在同一个事件循环里并发
```

这是最 idiomatic 的做法——**既然只有一个线程，那就把所有要并发的事都写成协程**，让事件循环统一调度。

#### 方式 2：把事件循环放到另一个线程里

```python
import threading

def run_loop(loop):
    asyncio.set_event_loop(loop)   # 给后台线程设置自己的事件循环
    loop.run_forever()              # 阻塞后台线程，循环一直转

loop = asyncio.new_event_loop()
# daemon=True：主线程退出时后台线程自动结束，不卡住程序
t = threading.Thread(target=run_loop, args=(loop,), daemon=True)
t.start()                           # 启动后台线程，主线程立即继续往下

# 从主线程往后台 loop 投递任务（必须用 call_soon_threadsafe，因为 loop 不是线程安全的）
# main() 返回 coroutine 对象，ensure_future 把它包装成 Task 交给 loop 调度
loop.call_soon_threadsafe(asyncio.ensure_future, main())
print("主线程继续干别的")   # ← 立即执行，不等 main 跑完
```

主线程和事件循环线程并行。但这种方式要小心线程同步，一般只在集成到已有框架（如 GUI、服务器）时才用。

执行流程：主线程创建 loop 和后台线程后立即继续往下执行；后台线程则卡在 `run_forever` 里不停调度协程。主线程通过 `call_soon_threadsafe` 把任务"扔进"后台 loop 的就绪队列，扔完不等结果就返回，从而实现"主线程不被 asyncio 阻塞"。

#### 方式 3：Python 3.12+ 的 asyncio.Runner

```python
with asyncio.Runner() as runner:
    runner.run(main())
    runner.run(other_async())   # 复用同一个事件循环跑多个协程
```

复用同一个事件循环跑多个协程，但每次 `run` 仍然阻塞。

### 8.5 GUI / 服务器场景的特殊处理

很多场景下事件循环必须和"别的代码"共存，比如：

- **GUI 程序**（Tkinter、Qt）：GUI 自己有事件循环，不能让 asyncio 的事件循环抢走主线程。常见做法是把 asyncio 的事件循环（连同它调度的协程）放到单独的后台线程里运行，或者用 `loop.run_until_complete` 配合 GUI 的 `after` 方法在主线程里交替推进。
- **Jupyter Notebook**：它内置了一个事件循环，每次 cell 里的 `await` 都在那个循环里跑，所以可以在 cell 里直接 `await asyncio.sleep(1)` 而不用 `asyncio.run`。
- **Web 服务器**（FastAPI、aiohttp）：服务器启动时就接管了事件循环，你的代码就是协程，从没机会"启动事件循环后往下走"——你写的所有东西都在事件循环里。



### 8.6 一句话总结

> `asyncio.run()` 是**阻塞调用**——主线程启动事件循环后，会被卡在事件循环的 `while` 转圈里，直到所有协程完成才返回。这不是 asyncio 的"缺陷"，而是单线程模型的必然：一个线程要么在跑事件循环，要么在跑别的代码，不能两者兼得。想要"边跑事件循环边干别的"，要么把"别的"也写成协程塞进同一个循环，要么把事件循环扔到另一个线程里。

asyncio 的契约是：**一旦你启动了事件循环，主线程就归它管了，直到它结束。**

---



## 9. 线程 vs 协程：区别与 agent 开发场景

前面几节讲透了 asyncio 的原理。这一节从**实战角度**对比线程和协程，并聚焦 agent 开发中怎么选、怎么用。

### 9.1 核心区别

| 维度 | 线程 | 协程 |
|------|------|------|
| 调度方式 | 抢占式（操作系统随时切） | 协作式（只在 `await` 点切） |
| 切换时机 | 任何地方（不可控） | 只在 `await` 点（可控） |
| 数据安全 | 共享变量必须加锁 | 两个 `await` 之间天然原子，大多不用加锁 |
| 一个卡住 | 其他线程照跑 | 全部协程卡死 |
| 创建开销 | 大（几 MB 栈） | 小（几百字节） |
| 切换开销 | 微秒级（内核态） | 纳秒级（函数返回） |
| 数量上限 | 几千 | 几十万到百万 |
| 真并行 | 可以（多核，受 GIL 限制） | 不行（单线程） |

**一句话**：线程靠操作系统抢占切换、重、要加锁、容错好；协程靠自己 `await` 让出切换、轻、大多不用加锁、但一个不配合会拖垮全部。

### 9.2 为什么 agent 开发首选协程

agent 开发的典型特征是 **I/O 密集 + 高并发**：

- 调用 LLM API（网络 I/O，等几秒到几十秒）
- 调用搜索/工具 API（网络 I/O）
- 读写数据库、文件（I/O）
- 同时处理多个用户请求 / 多个 agent

这些场景**等待时间长、CPU 计算少**，正是协程的强项。用协程可以轻松并发处理几百上千个请求，而线程模型扛不住这个量级。

```python
# 同时让 3 个 agent 处理不同任务，总耗时 ≈ 最慢的那个
async def call_agent(prompt):
    response = await client.chat.completions.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
    )
    return response.choices[0].message.content

async def main():
    results = await asyncio.gather(
        call_agent("写一首诗"),
        call_agent("写个故事"),
        call_agent("写段代码"),
    )
    # 三个请求并发，而不是串行等 3 倍时间
```

### 9.3 关键铁律：用异步库，别用阻塞库

协程能并发，靠的不是 `async/await` 语法，而是**底层库用了非阻塞 I/O**。在协程里用阻塞库会把整个事件循环卡死，并发退化成串行。

| 场景 | 阻塞库（别在协程里用） | 异步库（应该用） |
|------|---------------------|-----------------|
| HTTP 请求 | `requests` | `aiohttp` / `httpx`（async） |
| OpenAI API | `openai`（同步接口） | `openai`（AsyncOpenAI） |
| 数据库 | `psycopg2` / `pymysql` | `asyncpg` / `aiomysql` |
| 文件读写 | `open()` | `aiofiles` |
| 睡眠 | `time.sleep` | `asyncio.sleep` |

```python
# 错误：requests 会卡死事件循环
async def bad_fetch(url):
    return requests.get(url).text   # ← 阻塞整个线程，其他协程全卡住

# 正确：用 aiohttp 或 httpx 的 async 接口
import aiohttp

async def good_fetch(session, url):
    async with session.get(url) as resp:
        return await resp.text()    # ← 非阻塞，等待时让出控制权
```

### 9.4 回调：agent 开发中的常见模式

回调就是**"事情做完后调用这个函数"**。在 agent 开发里最常用于**流式输出**：

```python
async def stream_agent(prompt, on_token=None):
    """调用 LLM 并流式输出，每来一个 token 调用一次 on_token"""
    stream = await client.chat.completions.create(
        model="gpt-4",
        messages=[{"role": "user", "content": prompt}],
        stream=True,
    )
    async for chunk in stream:
        token = chunk.choices[0].delta.content
        if token and on_token:
            on_token(token)   # ← 回调：每来一个 token 就调用

# 使用
def print_token(token):
    print(token, end="", flush=True)

await stream_agent("讲个故事", on_token=print_token)
```

回调的本质：**"我不知道你什么时候完成，你完成了就调用我给你的这个函数。"**

`async/await` 其实是回调的升级版——以前用回调写异步代码会层层嵌套（回调地狱），`async/await` 让你用同步的写法写异步，底层还是回调机制，但不用自己写了：

```python
# 回调写法（嵌套，难读）
def step1(cb):
    do_async(lambda result: cb(result))

# await 写法（扁平，好读）
result = await do_async()
```

### 9.5 应用场景速查

| 场景 | 推荐 | 原因 |
|------|------|------|
| 高并发调 LLM / 工具 API | **协程** | I/O 密集，协程轻量能扛高并发 |
| 流式输出 LLM 响应 | **协程 + 回调** | `stream=True` + `on_token` 回调 |
| 同时跑多个 agent | **协程** | `asyncio.gather` 并发调度 |
| 调用只有同步 SDK 的库 | **线程**（`run_in_executor`） | 避免阻塞库卡死事件循环 |
| agent 里做 CPU 密集处理（向量化、embedding 计算） | **多进程 / 线程池** | 绕开 GIL，不卡事件循环 |
| GUI + agent（如带界面的 AI 助手） | **协程放后台线程** | 主线程留给 GUI 渲染 |

### 9.6 agent 开发常用模式

#### 模式 1：并发调用多个工具

```python
async def run_agent_with_tools(prompt):
    # 并发调用多个工具，不等一个完再调下一个
    results = await asyncio.gather(
        search_web(prompt),
        query_database(prompt),
        call_another_agent(prompt),
    )
    # 汇总结果再调 LLM
    final = await call_agent(f"根据以下信息回答：{results}")
    return final
```

#### 模式 2：阻塞库用线程池包一层

```python
async def hybrid_agent(prompt):
    # requests 是阻塞库，用 run_in_executor 丢到线程池，不卡事件循环
    loop = asyncio.get_event_loop()
    result = await loop.run_in_executor(
        None,                    # 用默认线程池
        requests.get,            # 阻塞函数
        "https://api.example.com",
    )
    return result.text
```

#### 模式 3：超时控制

```python
async def agent_with_timeout(prompt):
    try:
        # LLM 响应超过 30 秒就放弃
        result = await asyncio.wait_for(
            call_agent(prompt),
            timeout=30,
        )
        return result
    except asyncio.TimeoutError:
        return "请求超时"
```

### 9.7 一句话总结

> agent 开发是 I/O 密集型场景，**首选协程**：用异步库（AsyncOpenAI、aiohttp、httpx async）、用 `asyncio.gather` 并发、用回调做流式输出。遇到只有同步接口的库，用 `run_in_executor` 包一层线程池；遇到 CPU 密集任务，丢给多进程。**别在协程里用阻塞调用**——这是 agent 开发中最容易踩的坑。

---





## 10. 常见陷阱与最佳实践

### 10.1 协程里绝对不要写长时间不 await 的代码

下面这些都是"会拖累整个事件循环"的坏味道：

- `time.sleep(1)` —— 阻塞整个线程
- 大循环算东西（`while True: 计算`）
- 同步的 `requests.get()` —— 阻塞 I/O
- CPU 密集的 numpy/pandas 大运算



### 10.2 正确做法

- I/O 用 `aiohttp`、`asyncio.sleep` 这类异步库
- CPU 密集任务用 `await loop.run_in_executor(None, func)` 丢到线程池
- 或者主动 `await asyncio.sleep(0)` 让出一次控制权（让事件循环有机会处理其他就绪协程）



### 10.3 asyncio 不适合实时性要求高的场景

因为协程恢复时间取决于"其他协程什么时候让出"，所以 asyncio 是**尽力而为**的调度，不是硬实时。如果你需要"必须在 1.000 秒整唤醒"，asyncio 做不到保证——任何协程都可能卡住事件循环。

### 10.4 验证单线程的小实验

```python
import asyncio, threading

async def task(name):
    print(f"{name}: thread = {threading.get_ident()}")
    await asyncio.sleep(1)
    print(f"{name}: thread = {threading.get_ident()}")

async def main():
    await asyncio.gather(task("A"), task("B"), task("C"))

asyncio.run(main())
```

所有打印的 `threading.get_ident()` 都是同一个数字——证明它们确实跑在同一个线程里。

---



## 11. 核心概念速查表



### 11.1 关键术语


| 术语                   | 含义                                       |
| -------------------- | ---------------------------------------- |
| **协程（coroutine）**    | `async def` 定义的函数，调用返回协程对象，需 `await` 才执行 |
| **事件循环（event loop）** | 单线程里不停转的调度器，负责挑协程、跑协程、检查 timer           |
| **await 点**          | 协程让出控制权的地方，事件循环借机切换到别的协程                 |
| **就绪队列**             | 存放"立刻可以跑"的回调                             |
| **定时器堆**             | 存放 `(deadline, callback)`，按到期时间排序        |
| **协作式调度**            | 协程自觉 `await` 让出，事件循环不能强制打断               |
| **并发 vs 并行**         | 并发=交替推进，并行=同时执行；asyncio 提供并发             |




### 11.2 关键机制


| 机制                       | 说明                         |
| ------------------------ | -------------------------- |
| `asyncio.run(main)`      | 阻塞主线程，跑事件循环直到 main 完成      |
| `await asyncio.sleep(n)` | 非阻塞等待，把协程挂起到 timer 堆，让出控制权 |
| `time.sleep(n)`          | 阻塞整个线程，asyncio 中禁用         |
| `asyncio.gather(*coros)` | 并发调度多个协程                   |
| `loop.run_in_executor`   | 把阻塞函数丢到线程池，避免卡事件循环         |




### 11.3 三层计时接力


| 层    | 职责                 |
| ---- | ------------------ |
| 事件循环 | 决定"要等多久"、"等到了干什么"  |
| 操作系统 | 把线程挂起、登记内核定时器、到点唤醒 |
| 硬件时钟 | 周期性发中断，让内核感知时间流逝   |




### 11.4 线程 vs 协程速查

| 维度 | 线程 | 协程 |
|------|------|------|
| 调度 | 抢占式（OS 切） | 协作式（自己 await 切） |
| 数据安全 | 要加锁 | 大多不用加锁 |
| 一个卡住 | 其他照跑 | 全部卡死 |
| 开销 | 重 | 轻 |
| 真并行 | 可以（受 GIL 限制） | 不行 |
| agent 场景 | 兼容阻塞库 / CPU 密集 | 高并发调 API / 流式输出 |

### 11.5 两条铁律

1. **协程必须自觉** `await`——否则事件循环没法切换，并发退化成串行。
2. **协程里别用阻塞库**——`requests`、`time.sleep` 会卡死事件循环，用 `aiohttp`、`asyncio.sleep`。



### 11.6 一句话理解 asyncio

> asyncio 不是让 Python 跑得更快，而是让 Python 在等待时不去傻等，把等待时间用来推进其他任务。它的全部魔法在于：**单线程 + 协作式调度 + 操作系统底层计时**，三者协作让多个 I/O 任务在同一个线程里并发推进。对 agent 开发而言，用异步库 + `asyncio.gather` 就能让多个 LLM/工具调用并发跑，把等待时间重叠起来。

---



## 学习路径建议

1. **第一遍**：读懂第 2 节的对比，理解"为什么异步比同步快"。
2. **第二遍**：读第 3、4 节，建立"单线程 + 事件循环"的心智模型。
3. **第三遍**：读第 5 节，理解"精确计时"靠的是事件循环 + 操作系统 + 硬件时钟三层接力。
4. **第四遍**：读第 6、7 节，理解"协作式调度"和"B 到点时谁来唤醒"这两个关键问题。
5. **第五遍**：读第 8 节，理解 `asyncio.run` 的阻塞性质，以及如何"边跑事件循环边干别的"。
6. **实战**：读第 9 节，掌握线程 vs 协程的区别和 agent 开发中的选型与常用模式。
7. **验证**：照着第 10 节的实验跑一遍，亲手验证单线程模型和"协程卡住会拖累全部"的现象。

读完这份文档，你应该能回答以下问题：

- asyncio 是单线程还是多线程？为什么单线程也能并发？
- 事件循环是什么？它和协程的关系是什么？
- `await asyncio.sleep(1)` 是怎么精确等 1 秒的？涉及哪几层？
- 一个协程在跑，另一个协程到点了会怎样？为什么？
- `asyncio.run` 之后能继续往下执行代码吗？为什么？
- 线程和协程有什么区别？agent 开发中该选哪个？
- 为什么协程里不能用 `requests`，要用 `aiohttp`？
- 什么是回调？agent 开发中哪里会用到？

如果这些问题都能答上来，说明你已经真正理解了 asyncio 的核心，并能把它用到 agent 开发中。