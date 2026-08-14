<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'

const { frontmatter } = useData()

const immersive = ref(false)
const mounted = ref(false)

const isArticlePage = computed(() => {
  const layout = frontmatter.value.layout
  return layout !== 'home' && layout !== 'page' && layout !== false
})

function syncLayoutState() {
  if (!mounted.value)
    return

  const root = document.documentElement
  root.classList.toggle('blog-immersive-mode', isArticlePage.value && immersive.value)
}

watch([immersive, isArticlePage], syncLayoutState)

onMounted(() => {
  mounted.value = true
  syncLayoutState()
})

onBeforeUnmount(() => {
  document.documentElement.classList.remove('blog-immersive-mode')
})
</script>

<template>
  <div v-if="isArticlePage" class="focus-mode-control">
    <button
      class="focus-mode-button"
      type="button"
      :class="{ 'is-immersive': immersive }"
      :aria-label="immersive ? '退出沉浸模式' : '进入沉浸模式'"
      :aria-pressed="immersive"
      aria-controls="VPSidebarNav doc-outline-aria-label"
      :data-tooltip="immersive ? '退出沉浸模式' : '进入沉浸模式'"
      @click="immersive = !immersive"
    >
      <svg v-if="!immersive" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 3H3v5M16 3h5v5M21 16v5h-5M8 21H3v-5" />
      </svg>
      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 8h5V3M21 8h-5V3M16 21v-5h5M8 21v-5H3" />
      </svg>
    </button>
  </div>
</template>
