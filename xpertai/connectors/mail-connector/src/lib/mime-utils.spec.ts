import type { MessageStructureObject } from 'imapflow'
import {
  decodeBodyBytes,
  decodeMimeText,
  decodeRfc2231ParamValue,
  inspectBodyStructure,
  resolveFolderRole,
  sanitizeEmailHtml
} from './mime-utils.js'

const GB18030_ZHANGSAN_REPORT_PDF = Buffer.from([
  0xd5, 0xc5, 0xc8, 0xfd, 0x5f, 0xbc, 0xbe, 0xb6, 0xc8, 0xb1, 0xa8, 0xb8, 0xe6, 0x5f, 0xb3, 0xf5, 0xb8, 0xe5, 0x2e,
  0x70, 0x64, 0x66
])

describe('mime-utils', () => {
  it('decodes RFC 2047 UTF-8, GB18030 base64, GBK Q-encoding, and adjacent split encoded words', () => {
    const utf8Word = `=?UTF-8?B?${Buffer.from('张三_季度报告_初稿.pdf', 'utf8').toString('base64')}?=`
    const gb18030Word = `=?GB18030?B?${GB18030_ZHANGSAN_REPORT_PDF.toString('base64')}?=`
    const gbkQ = `=?GBK?Q?${Array.from(GB18030_ZHANGSAN_REPORT_PDF)
      .map((byte) => `=${byte.toString(16).toUpperCase().padStart(2, '0')}`)
      .join('')}?=`
    const splitUtf8Bytes = Buffer.from('季度报告', 'utf8')
    const splitWords = `=?UTF-8?B?${splitUtf8Bytes.subarray(0, 5).toString('base64')}?= =?UTF-8?B?${splitUtf8Bytes
      .subarray(5)
      .toString('base64')}?=`

    expect(decodeMimeText(utf8Word)).toBe('张三_季度报告_初稿.pdf')
    expect(decodeMimeText(gb18030Word)).toBe('张三_季度报告_初稿.pdf')
    expect(decodeMimeText(gbkQ)).toBe('张三_季度报告_初稿.pdf')
    expect(decodeMimeText(splitWords)).toBe('季度报告')
  })

  it('decodes RFC 2231 single and split continuations in UTF-8 and GB18030', () => {
    const singleUtf8 = decodeRfc2231ParamValue(
      { 'filename*': `UTF-8''${encodeURIComponent('张三_季度报告_初稿.pdf')}` },
      'filename'
    )
    expect(singleUtf8).toBe('张三_季度报告_初稿.pdf')

    const gbHex = Array.from(GB18030_ZHANGSAN_REPORT_PDF)
      .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`)
      .join('')
    const splitGb = decodeRfc2231ParamValue(
      {
        'filename*0*': `GB18030''${gbHex.slice(0, 18)}`,
        'filename*1*': gbHex.slice(18)
      },
      'filename'
    )
    expect(splitGb).toBe('张三_季度报告_初稿.pdf')
  })

  it('decodes GB18030 body bytes via declared charset, HTML meta tag, and UTF-8 fallback', () => {
    const gbBody = Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0x2c, 0x20, 0xcd, 0xc5, 0xb6, 0xd3])
    expect(decodeBodyBytes(gbBody, { structureCharset: 'gb18030' })).toBe('你好, 团队')
    expect(decodeBodyBytes(gbBody, {})).toBe('你好, 团队')

    const htmlMeta = Buffer.concat([
      Buffer.from('<html><head><meta charset="gbk"></head><body>', 'ascii'),
      gbBody,
      Buffer.from('</body></html>', 'ascii')
    ])
    expect(decodeBodyBytes(htmlMeta, { isHtml: true })).toContain('你好, 团队')
  })

  it('inspects nested multipart/mixed + multipart/related + multipart/alternative and separates inline images from attachments', () => {
    const structure: MessageStructureObject = {
      type: 'multipart/mixed',
      childNodes: [
        {
          type: 'multipart/related',
          part: '1',
          childNodes: [
            {
              type: 'multipart/alternative',
              part: '1.1',
              childNodes: [
                { type: 'text/plain', part: '1.1.1', parameters: { charset: 'gb18030' } },
                { type: 'text/html', part: '1.1.2', parameters: { charset: 'utf-8' } }
              ]
            },
            {
              type: 'image/png',
              part: '1.2',
              id: '<sig-logo@company.com>',
              size: 4096,
              disposition: 'inline',
              dispositionParameters: { filename: 'signature.png' }
            }
          ]
        },
        {
          type: 'application/pdf',
          part: '2',
          size: 120_000,
          disposition: 'attachment',
          dispositionParameters: {
            filename: `=?UTF-8?B?${Buffer.from('张三_季度报告_初稿.pdf', 'utf8').toString('base64')}?=`
          }
        },
        {
          type: 'application/pdf',
          part: '3',
          size: 80_000,
          disposition: 'inline',
          dispositionParameters: { filename: 'apple_mail_inline_report.pdf' }
        }
      ]
    }

    const inspection = inspectBodyStructure(structure)
    expect(inspection.textParts.map((part) => part.part)).toEqual(['1.1.1'])
    expect(inspection.htmlParts.map((part) => part.part)).toEqual(['1.1.2'])
    expect(inspection.attachments).toHaveLength(3)
    expect(inspection.attachments[0]).toEqual({
      attachmentId: '1.2',
      filename: 'signature.png',
      mimeType: 'image/png',
      sizeBytes: 4096,
      encodedSizeBytes: 4096,
      isInline: true,
      contentId: 'sig-logo@company.com'
    })
    expect(inspection.regularAttachments.map((item) => item.filename)).toEqual([
      '张三_季度报告_初稿.pdf',
      'apple_mail_inline_report.pdf'
    ])
  })

  it('sanitizes dangerous HTML tags, handlers, and URLs', () => {
    const raw =
      '<div onclick="alert(1)"><script>evil()</script><iframe src="https://x.test"></iframe><a href="javascript:alert(2)">Click</a><p>Hello Ops</p></div>'
    const safe = sanitizeEmailHtml(raw)
    expect(safe).not.toMatch(/<script/i)
    expect(safe).not.toMatch(/<iframe/i)
    expect(safe).not.toMatch(/onclick/i)
    expect(safe).not.toMatch(/javascript:/i)
    expect(safe).toContain('<p>Hello Ops</p>')
  })

  it('uses protocol roles and recognizes only the reserved top-level INBOX path without a flag', () => {
    expect(resolveFolderRole('\\Sent', 'Drafts', 'Shared/Outgoing')).toBe('sent')
    expect(resolveFolderRole('\\jUnK', 'Archive')).toBe('junk')
    expect(resolveFolderRole(undefined, 'Inbox label', 'iNbOx')).toBe('inbox')
    expect(resolveFolderRole(undefined, 'INBOX', 'Shared/INBOX')).toBeUndefined()
    expect(resolveFolderRole(undefined, 'INBOX')).toBeUndefined()
    expect(resolveFolderRole(undefined, 'INBOX', ' INBOX ')).toBeUndefined()
    expect(resolveFolderRole('\\Custom', 'Sent', 'Sent')).toBeUndefined()
    for (const name of ['Sent', 'Drafts', 'Trash', 'Archive', '已发送', '草稿箱', '垃圾邮件', '收件箱']) {
      expect(resolveFolderRole(undefined, name, name)).toBeUndefined()
    }
  })
})
