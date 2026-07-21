import { useState } from 'react'
import { BrandLogo } from '../components/BrandLogo'
import { Composer } from '../components/Composer'
import { PrivacyNote } from '../components/PrivacyNote'
import { SkillLauncher } from '../components/SkillLauncher'
import { TopBar } from '../components/TopBar'
import { useAppStore } from '../store/appStore'
import styles from './WorkbenchPage.module.css'

export function WorkbenchPage(): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const sendMessage = useAppStore((state) => state.sendMessage)
  const selectedSkill = useAppStore((state) => state.skills.find((skill) => skill.id === state.selectedSkillId))

  const send = (): void => {
    const value = draft.trim()
    if (!value) return
    setDraft('')
    void sendMessage(value, { skillId: selectedSkill?.id })
  }

  return (
    <main className={styles.page}>
      <TopBar />
      <section className={styles.hero}>
        <div className={styles.intro}>
          <BrandLogo size="workbench" />
          <p className={styles.tagline}>个人 AI 工作台</p>
          <h1>你好，准备好探索你的<span>知识</span>了吗？</h1>
          <p className={styles.subtitle}>你可以随时提问，或从你的资料中获取洞察和灵感</p>
        </div>
        <Composer className={styles.composer} value={draft} onChange={setDraft} onSend={send} variant="workbench" autoFocus />
        <SkillLauncher variant="cards" className={styles.skills} />
      </section>
      <footer className={styles.footer}><PrivacyNote shield /></footer>
    </main>
  )
}
