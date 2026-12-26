// V193: 统一 HTML 转义工具（零 DOM 依赖，供 UI/回放/局域网/主控模态共享，彻底封堵存储型与反射型 XSS）
export function escapeHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
