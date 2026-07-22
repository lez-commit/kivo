import { useState } from 'react'
import clsx from '../lib/clsx'
import { BrandLogo } from '../components/BrandLogo'
import { Composer } from '../components/Composer'
import { PrivacyNote } from '../components/PrivacyNote'
import { SkillLauncher } from '../components/SkillLauncher'
import { TopBar } from '../components/TopBar'
import { WebPreviewBadge } from '../components/WebPreviewBadge'
import { useAppStore } from '../store/appStore'
import styles from './StartPage.module.css'

interface StartPageProps {
  state: 'welcome' | 'workbench'
}

export function StartPage({ state }: StartPageProps): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const [playWelcomeIntro] = useState(state === 'welcome')
  const sendMessage = useAppStore((store) => store.sendMessage)
  const selectedSkill = useAppStore((store) => store.skills.find((skill) => skill.id === store.selectedSkillId))
  const welcome = state === 'welcome'

  const send = (): void => {
    const value = draft.trim()
    if (!value) return
    setDraft('')
    void sendMessage(value, { skillId: selectedSkill?.id })
  }

  return (
    <main className={clsx(styles.page, welcome ? styles.welcome : styles.workbench, playWelcomeIntro && styles.introAnimation)}>
      <TopBar welcome={welcome} />
      <section className={styles.hero} aria-labelledby={welcome ? 'welcome-title' : 'workbench-title'}>
        {welcome && <h1 id="welcome-title" className="srOnly">Kivo 个人 AI 工作台</h1>}
        <div className={styles.intro}>
          <BrandLogo size="welcome" animate={playWelcomeIntro} />
          <p className={styles.tagline}>个人 AI 工作台</p>
          <div className={styles.greeting} aria-hidden={welcome} inert={welcome}>
            <div className={styles.greetingInner}>
              <h1 id="workbench-title">你好，准备好探索你的<span>知识</span>了吗？</h1>
              <p className={styles.subtitle}>你可以随时提问，或从你的资料中获取洞察和灵感</p>
            </div>
          </div>
        </div>

        <Composer
          className={styles.composer}
          value={draft}
          onChange={setDraft}
          onSend={send}
          variant={welcome ? 'welcome' : 'workbench'}
          autoFocus
        />
        <SkillLauncher variant="pills" className={styles.skills} />
      </section>
      <footer className={styles.footer}>
        <WebPreviewBadge />
        <PrivacyNote shield={!welcome} />
      </footer>
    </main>
  )
}
