import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitsPageName } from '../remote/create-dialog'

test('a page name paste cannot silently flatten Markdown or truncate text', () => {
  const input = { value: '', maxLength: 200, selectionStart: 0, selectionEnd: 0 }
  assert.equal(fitsPageName('Review guide', input), true)
  assert.equal(fitsPageName('# Heading\r\n\r\nBody', input), false)
  assert.equal(fitsPageName('Title\nBody', input), false)
  assert.equal(fitsPageName('x'.repeat(201), input), false)
  const editing = { ...input, value: 'x'.repeat(200), selectionStart: 5, selectionEnd: 10 }
  assert.equal(fitsPageName('Title', editing), true)
  assert.equal(fitsPageName('Longer', editing), false)
})
