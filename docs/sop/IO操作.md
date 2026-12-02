# IO操作

## 零拷贝

传统IO操作进行数据读取和写入，是需要在用户态和内核态之间相互切换的，而内核空间的数据就是通过操作系统的IO接口从磁盘/网卡读取或者写入，这期间发生了多次用户态和内核态的上下文切换以及数据拷贝操作。

![传统文件传输示意图-来源参考[3]](https://cdn.paicoding.com/tobebetterjavaer/images/sidebar/sanfene/os-1e595664-6585-4d56-8939-08b7ce510218.png)

所以为了提高IO性能，就需要减少用户态和内核态的上下文切换以及数据拷贝操作。这就用到了零拷贝技术，零拷贝技术主要分为两种：

### mmap+write

mmap系统调用会把内核空间的数据【映射】到用户空间，这样操作系统内核就不需要和用户空间进行数据拷贝操作了

![mmap示意图-来源参考[3]](https://cdn.paicoding.com/tobebetterjavaer/images/sidebar/sanfene/os-6dc49f9d-0bc3-4956-a650-7c7236f234a2.png)



> 为什么不是 mmap 之后直接发？ `mmap` 只是虚拟地址映射，没有 socket、网卡的链路；socket 发送的入口是 `write/send`。
>
> 零拷贝误区： `mmap+write` **不是真正的零拷贝**！还有一次 CPU 拷贝（内核页缓存 → socket 缓冲区）；真正的 sendfile 才是另一条路线。 
>
> 图里标注的切换： `mmap` 是第一次系统调用（陷入内核、建立映射）； `write` 是第二次系统调用（再次陷入内核、把数据交给 socket）。

### sendfile

在 Linux 内核版本 2.1 中，提供了⼀个专⻔发送⽂件的系统调⽤函数 sendfile() 。

sendfile可以替代read和write两个系统调用，这样就减少一次系统调用，即减少两次上下文切换开销。

其次，该系统调⽤，可以直接把内核缓冲区⾥的数据拷⻉到 socket 缓冲区⾥，不再拷⻉到⽤户态，这样就只有 2 次上下⽂切换，和 3 次数据拷⻉

![sendfile示意图-来源参考[3]](https://cdn.paicoding.com/tobebetterjavaer/images/sidebar/sanfene/os-0b087b8a-8d51-4aad-898d-d99c38d36592.png)

很多开源项目如 Kafka、RocketMQ 都采用了零拷贝技术来提升 IO 效率。

## 阻塞、非阻塞IO、同步与异步IO

### 阻塞IO

当用户执行read系统调用时，线程会被阻塞，一直等到内核数据，并把数据从内核缓冲区拷⻉到应⽤程序的缓冲区中，当拷⻉过程完成， read 才会返回。

![阻塞I/O](https://cdn.paicoding.com/tobebetterjavaer/images/sidebar/sanfene/os-f06db5ff-661c-4ddf-9115-4ed9c9a21d01.png)

**阻塞等待的是`内核数据准备好`和`数据从内核态拷⻉到⽤户态`这两个过程**。

### 非阻塞IO

非阻塞IO的read请求可以在数据没准备好的情况下立刻返回，并继续往下执行。（如果需要知道IO操作是否完成）应用程序还是需要不断轮询内核，直到数据准备好。内核将数据拷⻉到应⽤程序缓冲区， read 调⽤才可以获取到结果。

### 基于非阻塞的IO多路复用

上面的非阻塞IO应用程序需要一直轮询查看IO操作是否完成，所以又引入了IO多路复用技术

当内核数据准备好时，以事件通知应用程序进行操作。

![基于非阻塞的I/O多路复用](https://cdn.paicoding.com/tobebetterjavaer/images/sidebar/sanfene/os-86e54fa3-ad36-43c7-9d2d-5a68139c310f.png)



> 无论是阻塞IO、非阻塞IO和非阻塞IO多路复用，都是同步调用。因为它们在 read 调⽤时，内核将数据从内核空间拷⻉到应⽤程序空间，过程都是需要等待的，也就是说这个过程是**同步**的，如果内核实现的拷⻉效率不⾼，read 调⽤就会在这个同步过程中等待⽐较⻓的时间。