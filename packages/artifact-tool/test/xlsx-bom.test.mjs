import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { parseXml, readXlsx, patchXlsx } from '../src/xlsx.mjs'

test('a leading encoding marker is accepted without removing text BOMs or allowing DTDs', () => {
  const document = parseXml('\uFEFF<?xml version="1.0"?><root>keep\uFEFFtext</root>')
  assert.equal(document.documentElement.textContent, 'keep\uFEFFtext')
  assert.throws(() => parseXml('\uFEFF<!DOCTYPE root [<!ENTITY x "unsafe">]><root>&x;</root>'), /DTD/)
  assert.throws(() => parseXml('\uFEFF<root><broken></root>'), /Invalid XML/)
})

test('BOM-prefixed workbook parts can be read and edited while preserving unchanged parts', async () => {
  const zip = new JSZip()
  zip.file('xl/workbook.xml', '\uFEFF<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sample" sheetId="1" r:id="rId1"/></sheets></workbook>')
  const relationships = '\uFEFF<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/></Relationships>'
  zip.file('xl/_rels/workbook.xml.rels', relationships)
  zip.file('xl/worksheets/sheet1.xml', '\uFEFF<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>3</v></c><c r="B1"><f>A1+7</f><v>10</v></c></row></sheetData></worksheet>')
  const original = await zip.generateAsync({ type: 'nodebuffer' })
  const snapshot = Buffer.from(original)
  const model = await readXlsx(original)
  assert.equal(model.sheets[0].cells.A1.value, 3)
  assert.equal(model.sheets[0].cells.B1.formula, '=A1+7')
  const edited = await patchXlsx(original, [{ sheet: 'Sample', cell: 'A1', value: 4 }], [{ sheet: 'Sample', cell: 'B1', formula: '=A1+7', value: 11 }])
  const result = await readXlsx(edited)
  assert.equal(result.sheets[0].cells.A1.value, 4)
  assert.equal(result.sheets[0].cells.B1.value, 11)
  assert.equal(await (await JSZip.loadAsync(edited)).file('xl/_rels/workbook.xml.rels').async('string'), relationships)
  assert.deepEqual(original, snapshot)
})
