/** 只验证示例业务。移除示例时连同 packaged-smoke.ts 中的导入和调用一起删除。 */
import type { BrowserWindow } from 'electron'

export async function checkDemo(browser: BrowserWindow): Promise<void> {
  await browser.webContents.executeJavaScript(`(async () => {
    if ((await window.desktop.backend.state()).accounts) return
    const echo = await window.desktop.backend.request('POST', '/api/echo', { message: 'Electron smoke test' })
    if (echo?.message !== 'Electron smoke test') throw new Error('Python HTTP echo mismatch')

    // 使用实际渲染状态等待异步组件，避免冷启动时固定延迟过短。
    const deadline = Date.now() + 10_000
    async function waitFor(read, failure) {
      while (Date.now() < deadline) {
        const result = read()
        if (result) return result
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      throw new Error(failure)
    }

    await waitFor(() => document.querySelectorAll('aside nav button').length === 4, 'Sidebar missing')
    const buttons = [...document.querySelectorAll('aside nav button')]
    const expected = buttons.map(button => {
      const label = button.cloneNode(true)
      label.querySelector('[aria-hidden]')?.remove()
      return label.textContent.trim()
    })
    if (new Set(expected).size !== 4 || expected.includes('')) throw new Error('Invalid sidebar labels')

    async function navigate(index) {
      buttons[index].click()
      // 先等 Vue 本轮更新，隐藏窗口的定时器可能被 Chromium 限速。
      await Promise.resolve()
      await waitFor(() => {
        const title = document.querySelector('h1')?.textContent?.trim()
        const selected = document.querySelectorAll('aside nav button[aria-current="page"]')
        return title === expected[index] && selected.length === 1 && selected[0] === buttons[index]
      }, 'Sidebar did not navigate to ' + expected[index])
    }

    for (let index = 0; index < buttons.length; index++) await navigate(index)
    await navigate(2)
    const start = await waitFor(() => document.querySelector('#tasks button:not(:disabled)'),
      'Task page has no enabled start button')
    start.click()
    const readTask = () => document.querySelector('#tasks .small')?.textContent
    const taskId = await waitFor(() => readTask()?.includes('Task ID:') && readTask(), 'Task did not start')
    await navigate(1)
    await navigate(2)
    await waitFor(() => readTask() === taskId, 'Task state was discarded when navigating')
  })()`)
}
