import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import './styles/global.css'

const isElectronMac = Boolean(window.deskMind) && (
  navigator.platform.startsWith('Mac') || navigator.userAgent.includes('Macintosh')
)

document.documentElement.dataset.electronMac = String(isElectronMac)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
