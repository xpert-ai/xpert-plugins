import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { DeliveryConfiguration } from '../dist/project-configuration.js'
import { bindingValues, repositoryChoice } from '../dist/binding-values.js'
import { Destinations } from '../dist/destinations.js'
import { BindingRequest } from '../dist/entities.js'

function fixture() {
  const c = {projectId:randomUUID(), actor:{tenantId:randomUUID(), organizationId:randomUUID(), userId:randomUUID()}}
  const grant = {id:randomUUID(), revision:1, connection:'local',repository:'team/version-service',base:'main',environment:'test',enabled:true,projectIds:[c.projectId]}
  const grants = [grant, {...grant,id:randomUUID(),base:'release',environment:'production'}, {...grant,id:randomUUID(),repository:'team/second',base:'develop'}]
  const request = {id:randomUUID(), requester:c.actor.userId, state:'pending',proposed:grant.id,brief:'Add /version/short', coordinator:randomUUID(),requestKey:'request-key'}
  let values={}, options=grants, starts=0
  const repo={
    async findOneByOrFail(where){
      assert.equal(where.projectId,c.projectId);assert.equal(where.organizationId,c.actor.organizationId)
      assert.equal(where.requester,request.requester);assert.equal(where.id,request.id);return {...request}
    },
    async update(where, patch){if(where.state===request.state)Object.assign(request,patch)}
  }
  const destinations={
    async manage(scope){assert.deepEqual(scope,c)},
    async options(){return options}, async legacyTarget(){return undefined},
    async projection(){return {binding:grant.id,pending:[request]}},
    async configuration(){return values},
    db:{getRepository(entity){assert.equal(entity,BindingRequest);return repo}}
  }
  const service=new DeliveryConfiguration(destinations,{async start(scope,coordinator,key,brief){assert.deepEqual(scope,c);assert.equal(key,request.requestKey);assert.equal(brief,request.brief);starts++}})
  return {c,grant,grants,request,service,destinations,setOptions(v){options=v},setValues(v){values=v},get starts(){return starts}}
}

test('legacy project binding prefills the generic form; dynamic choices follow repository and branch',async()=>{
  const f=fixture(), form=await f.service.form(f.c,{taskExecutionMaxDurationSeconds:3600})
  assert.deepEqual(form.formValues,{taskExecutionMaxDurationSeconds:3600,...bindingValues(f.grant)})
  assert.equal(form.options.deliveryRepository.items.length,2)
  assert.deepEqual(form.options.deliveryBranch.items.map(v=>v.value),['main','release'])
  assert.deepEqual(form.options.deliveryEnvironment.items.map(v=>v.value),['test'])
  assert.deepEqual(form.requests[0].values,bindingValues(f.grant))
  const next=await f.service.form(f.c,{}, {...bindingValues(f.grants[2]),deliveryBranch:'',deliveryEnvironment:''})
  assert.deepEqual(next.options.deliveryBranch.items.map(v=>v.value),['develop'])
  assert.deepEqual(next.options.deliveryEnvironment.items,[])
  f.setOptions([])
  await assert.rejects(f.service.form(f.c,{}),/grant_revoked/)
})

test('confirmation resumes only a persisted authorized selection and rejects revoked or changed grants',async()=>{
  const f=fixture(), values=bindingValues(f.grant), input={revision:0,values,confirmationId:f.request.id}
  await f.service.validate(f.c,input)
  await assert.rejects(f.service.continue(f.c,f.request.id,values),/changed_refresh/)
  assert.equal(f.starts,0)
  f.setValues(values)
  await f.service.continue(f.c,f.request.id,values)
  assert.equal(f.request.state,'confirmed');assert.equal(f.request.chosen,f.grant.id)
  // The host may replay a confirmation; Store.start owns request-key idempotence.
  await f.service.continue(f.c,f.request.id,values)
  assert.equal(f.starts,2)
  f.grant.revision++
  await assert.rejects(f.service.continue(f.c,f.request.id,values),/changed_refresh/)
  f.setOptions([])
  await assert.rejects(f.service.validate(f.c,input),/selection_unavailable/)
  assert.equal(f.starts,2)
})

test('partial or cross-repository values cannot bypass authorization',async()=>{
  const f=fixture()
  for(const values of [{deliveryBranch:'main'}, {...bindingValues(f.grant),deliveryRepository:repositoryChoice({connection:'local',repository:'other/repo'})}])
    await assert.rejects(f.service.validate(f.c,{revision:0,values}),/selection_unavailable/)
  await f.service.validate(f.c,{revision:0,values:bindingValues()})
})

test('explicitly unbound generic settings never fall back to legacy targets; revoked choices fail closed',async()=>{
  const f=fixture();let values=bindingValues()
  const service=new Destinations({getRepository(){throw Error('legacy read must not occur')}},
    {require:()=>({getRuntimeConfiguration:async()=>({effectiveValues:values})})},
    async()=>({connections:[],targets:[{projectId:f.c.projectId,repository:'old/repo'}]}))
  assert.equal(await service.target(f.c),undefined)
  service.options=async()=>[]
  values=bindingValues(f.grant)
  await assert.rejects(service.target(f.c),/grant_revoked/)
})
