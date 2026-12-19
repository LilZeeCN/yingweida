// 液态玻璃组件的 React DOM 入口垫片。
// 应用已经用 UMD 脚本把 ReactDOM 挂在 window 上，glisse 里的 createPortal/flushSync
// 从真实 react-dom 导入，这里转接到同一个实例，避免打进第二份 React。
const ReactDOM = window.ReactDOM;
export const { createPortal, flushSync } = ReactDOM;
export default ReactDOM;
