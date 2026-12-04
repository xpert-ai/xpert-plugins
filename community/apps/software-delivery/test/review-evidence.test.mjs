import test from 'node:test'
import assert from 'node:assert/strict'
import { Forge } from '../dist/forge.js'
import { reviewChecklist, validateReviewChecklist } from '../dist/review-report.js'

const head = 'a'.repeat(40), base = 'b'.repeat(40)
const sources = [
  {path: 'server.mjs', content: "createServer(handler).listen(process.env.PORT)"},
  {path: 'http.test.mjs', content: "test('HTTP', async () => {\nconst child = spawn('node', ['server.mjs'])\nconst res = await fetch(url)\nassert.equal(res.status, 503)\nawait stop(child)\n})"},
  {path: 'package.json', content: '{"scripts":{"test":"node --test"}}'},
]
const cite = (path, line, role) => ({path, startLine:line, endLine:line, quote:sources.find(s=>s.path===path).content.split('\n')[line-1],role})
const brief = '保留现有端点。补充真实 HTTP 测试。发布后核对版本。'
const evidence = [cite('http.test.mjs',1,'test'),cite('http.test.mjs',2,'isolation'),cite('http.test.mjs',3,'transport'),cite('http.test.mjs',4,'assertion'),cite('http.test.mjs',5,'cleanup'),cite('package.json',1,'runner')]
const report = () => reviewChecklist.parse({head,testRun:{head,context:'tests'},checks:[
  {requirement:'保留现有端点。',verification:'preservation',status:'satisfied',finding:'Existing implementation is correct',evidence:[cite('server.mjs',1,'implementation')]},
  {requirement:'补充真实 HTTP 测试。',verification:'http_e2e',status:'satisfied',finding:'Real HTTP in a child service',evidence},
  {requirement:'发布后核对版本。',verification:'delivery',status:'deferred',finding:'Owned by release verification',evidence:[]},
]})
const validate = r => validateReviewChecklist(brief,head,'pass',r,sources,'tests')
test('accepts test-only delivery with unchanged implementation and exact source/runner evidence', () => validate(report()))
test('code inspection accepts a test or configuration citation without demanding production changes', () => {
  const r=report();r.checks[0]={...r.checks[0],verification:'code',evidence:[cite('package.json',1,'runner')]}
  validate(r)
})
test('invalid reports identify the offending clause and missing evidence roles', () => {
  const r=report();r.checks[1].evidence=evidence.filter(e=>e.role!=='transport')
  assert.throws(()=>validate(r),/checklist\.checks\[1\].*transport/)
  r.checks[1].verification='code';r.checks[1].evidence=[]
  assert.throws(()=>validate(r),/pinned source citation/)
})
test('citation errors identify the exact citation and the unique verbatim source range', () => {
  const r=report();r.checks[1].evidence[1].startLine=1;r.checks[1].evidence[1].endLine=1
  assert.throws(()=>validate(r),/checks\[1\]\.evidence\[1\].*startLine=2, endLine=2/)
  r.checks[1].evidence[1].quote='invented code'
  assert.throws(()=>validate(r),/evidence\[1\].*absent or ambiguous/)
})
test('handler unit tests and a successful test summary cannot substitute for HTTP transport/isolation', () => {
  const r=report();r.checks[1].evidence=evidence.filter(e=>!['transport','isolation'].includes(e.role))
  assert.throws(()=>validate(r),/required_evidence_missing/)
})
test('does not confuse headings or introductory text with missing code acceptance evidence', () => {
  validateReviewChecklist('验收需求：DELIVERY-E2E｜请完成以下验收。\n' + brief,head,'pass',report(),sources,'tests')
  const r=report();r.checks[0].requirement='Invented acceptance criterion'
  assert.throws(()=>validate(r),/requirement_must_quote_original/)
})
test('rejects unsupported citations, missing receipts and stale SHA', () => {
  let r=report();r.checks[0].evidence[0].quote='invented implementation';assert.throws(()=>validate(r),/citation_does_not_match/)
  r=report();r.head=base;assert.throws(()=>validate(r),/sha_mismatch/)
  r=report();r.testRun.head=base;assert.throws(()=>validate(r),/test_receipt_required/)
  r=report();delete r.testRun;assert.throws(()=>validate(r),/test_receipt_required/)
})
test('test gaps require rework and cannot be deferred to a later delivery step', () => {
  const r=report();r.checks[1].status='missing';r.checks[1].evidence=[]
  assert.throws(()=>validate(r),/verdict_conflicts/)
  validateReviewChecklist(brief,head,'revise',r,sources,'tests')
  r.checks[1].status='deferred';assert.throws(()=>validate(r),/cannot_defer/)
})
test('nonempty test-only PR includes existing implementation at the exact SHA, with post-read race check', async () => {
  const f = new Forge({},'');let current=head
  f.getPR=async()=>({head:{sha:current},base:{sha:base}})
  f.call=async path=>{
    if(path==='pulls/1.diff')return 'diff --git a/http.test.mjs b/http.test.mjs\n+++ b/http.test.mjs\n+fetch(url)'
    if(path.startsWith('git/trees/'))return JSON.stringify({truncated:false,tree:sources.map(s=>({path:s.path,type:'blob',size:s.content.length}))})
    assert.ok(path.endsWith('?ref='+head));return sources.find(s=>path.startsWith('raw/'+s.path+'?')).content
  }
  const material=await f.reviewMaterial('case',1,head,base)
  assert.equal(material.complete,true);assert.deepEqual(material.sources,sources)
  const call=f.call;f.call=async path=>{const content=await call(path);if(path.startsWith('raw/'))current=base;return content}
  await assert.rejects(f.reviewFiles('case',1,head,base,['server.mjs']),/snapshot_changed/)
})
test('read-only context refuses path traversal, binary content and unbounded file selection', async () => {
  const f=new Forge({},'');f.getPR=async()=>({head:{sha:head},base:{sha:base}});f.call=async()=> '\0'
  await assert.rejects(f.reviewFiles('case',1,head,base,['../secret']),/invalid_review_file_path/)
  await assert.rejects(f.reviewFiles('case',1,head,base,['server.mjs']),/review_context_exceeds_limit/)
  await assert.rejects(f.reviewFiles('case',1,head,base,Array(21).fill('server.mjs')),/selection_limit/)
})

test('reviewer stops deterministically only after a successful sealed opinion, not after reads or validation errors', async () => {
  const {Tools}=await import('../dist/tools.js')
  const {ToolMessage,HumanMessage}=await import('@langchain/core/messages')
  const wrapper=new Tools({}).getMiddlewareExtensions('delivery_reviewer').wrapModelCall
  const receipt={resolverRef:'software_delivery.evidence@1',schemaRef:'software_delivery.result@1',objectKey:'op',version:head,digest:'a'.repeat(64),producerOperationId:'00000000-0000-4000-8000-000000000001'}
  let calls=0
  const model=()=>{calls++;return 'model'}
  const tool=(name,content,status='success')=>new ToolMessage({name,content,status,tool_call_id:'call'})
  const result=await wrapper({messages:[tool('delivery_review',JSON.stringify(receipt))]},model)
  assert.equal(calls,0);assert.equal(result.tool_calls?.length??0,0)
  for(const message of [tool('delivery_review','Error: missing evidence','error'),tool('delivery_read_review_files',JSON.stringify(receipt)),new HumanMessage(JSON.stringify(receipt)),tool('delivery_review','not a receipt')])
    assert.equal(await wrapper({messages:[message]},model),'model')
  assert.equal(calls,4)
})
