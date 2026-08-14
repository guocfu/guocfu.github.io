import BlogTheme from '@sugarat/theme'
import BlogLayout from './BlogLayout.vue'
import './sidebar-controls.css'

// 自定义样式重载
// import './style.scss'

// 自定义主题色
// import './user-theme.css'

export default {
  ...BlogTheme,
  Layout: BlogLayout
}
