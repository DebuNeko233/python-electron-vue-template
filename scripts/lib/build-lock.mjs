/** Windows 上两种构建共用 build/backend 与 out，清理也须遵守同一个互斥锁。 */
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import path from 'node:path'
import { realpathSync, writeFileSync, unlinkSync } from 'node:fs'
import { createServer } from 'node:net'

export async function acquireBuildLock(root) {
  if (process.platform !== 'win32') {
    const lock = path.join(root, '.desktop-build.lock')
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' })
    } catch (error) {
      throw new Error('无法锁定构建目录。确认 build、build:plain、clean 等均已退出后再清理 .desktop-build.lock', { cause: error })
    }
    return () => unlinkSync(lock)
  }
  const key = createHash('sha256').update(realpathSync.native(root).toLowerCase()).digest('hex')
  const server = createServer(socket => socket.destroy())
  try {
    server.listen('\\\\.\\pipe\\electron-template-build-' + key)
    await once(server, 'listening')
  } catch (error) {
    if (error.code !== 'EADDRINUSE' && error.code !== 'EACCES') throw error
    throw new Error('无法锁定构建目录，请检查是否正在运行 build、build:full、build:plain 或 clean。', { cause: error })
  }
  return () => server.close()
}
