<script setup lang="ts">
import BlogTheme from '@sugarat/theme'
import NavigationFix from './NavigationFix.vue'
import SidebarControls from './SidebarControls.vue'

const ThemeLayout = BlogTheme.Layout
</script>

<template>
  <ThemeLayout>
    <template #layout-bottom>
      <NavigationFix />
      <SidebarControls />
    </template>
  </ThemeLayout>
</template>
