import { app, BrowserWindow } from 'electron'
import { registerIpc } from './ipc'
import { MainRuntime } from './runtime'
import { createMainWindow } from './window'

let runtime: MainRuntime | undefined

app.whenReady().then(async () => {
  runtime = new MainRuntime(app.getPath('userData'))
  await runtime.initialize()
  registerIpc(runtime)
  createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  void runtime?.dispose()
})
