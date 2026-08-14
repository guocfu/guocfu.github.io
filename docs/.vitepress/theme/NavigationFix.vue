<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useRouter } from 'vitepress'

const router = useRouter()
let restoreRouterGo: (() => void) | undefined

onMounted(() => {
  const originalGo = router.go.bind(router)
  let pendingHref = ''
  let pendingNavigation: ReturnType<typeof router.go> | undefined

  const deduplicatedGo: typeof router.go = (href, options) => {
    // @sugarat/theme 的文章卡片和 VitePress 全局链接处理器会同时导航。
    // 合并同一事件循环中指向相同地址的请求，避免首页先回顶再切页。
    const target = new URL(href, window.location.origin)
    const normalizedHref = `${target.pathname}${target.search}${target.hash}`

    if (pendingNavigation && pendingHref === normalizedHref)
      return pendingNavigation

    pendingHref = normalizedHref
    const navigation = originalGo(href, options)
    pendingNavigation = navigation

    navigation.finally(() => {
      if (pendingNavigation === navigation) {
        pendingHref = ''
        pendingNavigation = undefined
      }
    })

    return navigation
  }

  router.go = deduplicatedGo
  restoreRouterGo = () => {
    if (router.go === deduplicatedGo)
      router.go = originalGo
  }
})

onBeforeUnmount(() => restoreRouterGo?.())
</script>

<template />
