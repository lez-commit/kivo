export interface ParsedWebPage {
  title: string
  text: string
}

function normalizeInlineText(value: string): string {
  return value.replace(/[\t\f\v ]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim()
}

export async function extractStructuredPage(html: string, sourceUrl?: string): Promise<ParsedWebPage> {
  const { load } = await import('cheerio')
  const $ = load(html)
  $('script, style, noscript, template, svg, canvas, iframe, form, nav, footer').remove()

  const title = normalizeInlineText(
    $('meta[property="og:title"]').attr('content') || $('title').first().text() || $('h1').first().text()
  )
  const container = $('article').first().length
    ? $('article').first()
    : $('main').first().length
      ? $('main').first()
      : $('[role="main"]').first().length
        ? $('[role="main"]').first()
        : $('body').first()

  const sections: string[] = []
  const seen = new Set<string>()
  container.find('h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, th, td').each((_index, element) => {
    const block = normalizeInlineText($(element).text())
    if (block && !seen.has(block)) {
      seen.add(block)
      sections.push(block)
    }
  })

  if (sections.length === 0) {
    const fallback = normalizeInlineText(container.text())
    if (fallback) {
      sections.push(fallback)
    }
  }

  if (title && sections[0] !== title) {
    sections.unshift(title)
  }

  void sourceUrl

  return { title, text: sections.join('\n\n').trim() }
}
