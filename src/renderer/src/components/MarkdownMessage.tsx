import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { bridge } from '../lib/bridge'
import styles from './MarkdownMessage.module.css'

interface MarkdownMessageProps {
  content: string
}

const safeUrl = (url: string): string => {
  if (url.startsWith('#')) return url
  try {
    const parsed = new URL(url)
    return ['http:', 'https:'].includes(parsed.protocol) ? url : ''
  } catch {
    return ''
  }
}

function CodeBlock({ className, children }: { className?: string; children?: React.ReactNode }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const language = className?.replace('language-', '')
  const content = String(children ?? '').replace(/\n$/, '')
  const isBlock = Boolean(className) || content.includes('\n')

  if (!isBlock) return <code className={styles.inlineCode}>{children}</code>

  const copy = async (): Promise<void> => {
    await navigator.clipboard.writeText(content)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHeader}>
        <span>{language ?? '代码'}</span>
        <button type="button" onClick={() => void copy()} aria-label="复制代码" title="复制代码">
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre><code>{content}</code></pre>
    </div>
  )
}

export function MarkdownMessage({ content }: MarkdownMessageProps): React.JSX.Element {
  return (
    <div className={styles.markdown}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={safeUrl}
        components={{
          code: ({ className, children }) => <CodeBlock className={className}>{children}</CodeBlock>,
          a: ({ href = '', children }) => (
            <a
              href={safeUrl(href)}
              onClick={(event) => {
                event.preventDefault()
                if (href && safeUrl(href)) void bridge.app.openExternal(href)
              }}
              rel="noreferrer"
            >
              {children}
            </a>
          ),
          img: () => null
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
