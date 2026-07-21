import { useState } from 'react'
import { BrandLogo } from '../components/BrandLogo'
import { Composer } from '../components/Composer'
import { PrivacyNote } from '../components/PrivacyNote'
import { SkillLauncher } from '../components/SkillLauncher'
import { TopBar } from '../components/TopBar'
import { useAppStore } from '../store/appStore'
import styles from './WelcomePage.module.css'

export function WelcomePage(): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const sendMessage = useAppStore((state) => state.sendMessage)

  const send = (): void => {
    const value = draft.trim()
    if (!value) return
    setDraft('')
    void sendMessage(value)
  }

  return (
    <main className={styles.page}>
      <TopBar welcome />
      <section className={styles.hero} aria-labelledby="welcome-title">
        <h1 id="welcome-title" className="srOnly">Kivo 个人 AI 工作台</h1>
        <BrandLogo size="welcome" animate />
        <p className={styles.tagline}>个人 AI 工作台</p>
        <div className={styles.composerReveal}>
          <Composer value={draft} onChange={setDraft} onSend={send} variant="welcome" autoFocus />
        </div>
        <SkillLauncher variant="pills" className={styles.skillsReveal} />
      </section>
      <footer className={styles.footer}><PrivacyNote prominent /></footer>
    </main>
  )
}
