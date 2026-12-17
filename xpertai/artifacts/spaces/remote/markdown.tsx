import { t, useLocale } from './i18n'
import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'

/** Read-only rendering never executes embedded HTML or loads remote document images. */
export function MarkdownText({ children }: { children: string }) {
  useLocale()
  return <div className="markdown-text"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={{
    table: ({ children }) => <Table>{children}</Table>,
    thead: ({ children }) => <TableHeader>{children}</TableHeader>,
    tbody: ({ children }) => <TableBody>{children}</TableBody>,
    tr: ({ children }) => <TableRow>{children}</TableRow>,
    th: ({ children, style }) => <TableHead style={style}>{children}</TableHead>,
    td: ({ children, style }) => <TableCell style={style}>{children}</TableCell>,
    img: ({ alt }) => <span className="muted">{alt || t('common.image')}</span>,
    a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
  }}>{children}</ReactMarkdown></div>
}
