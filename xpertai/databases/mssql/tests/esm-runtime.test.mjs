import 'reflect-metadata'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import sql from 'mssql'
import plugin, {
  MSSQL_TYPE,
  MssqlDataSourceStrategy,
  MssqlRunner
} from '@xpert-ai/plugin-mssql'

const { TYPES } = createRequire(import.meta.resolve('mssql'))('tedious')

function queryWithDriver(t, statement, metadata, rows = []) {
  const pool = sql.ConnectionPool.prototype
  t.mock.method(pool, 'connect', async () => undefined)
  t.mock.getter(pool, 'connected', () => true)
  t.mock.method(pool, 'release', () => undefined)
  const connection = new EventEmitter()
  connection.execSql = (request) => {
    assert.equal(request.sqlTextOrProcedure, statement)
    if (metadata.length) request.emit('columnMetadata', metadata)
    for (const row of rows) {
      request.emit('row', row.map((value, i) => ({ value, metadata: metadata[i] })))
    }
    request.emit('doneInProc', rows.length)
    request.callback()
  }
  t.mock.method(pool, 'acquire', (_, callback) => callback(null, connection, {}))
  const runner = new MssqlRunner()
  t.after(() => runner.teardown())
  return runner.runQuery(statement)
}

test('the driver returns typed columns for the empty derived table probe', async (t) => {
  const result = await queryWithDriver(t, 'SELECT TOP (0) * FROM (SELECT 1 AS n) AS [fact]', [
    { colName: 'n', type: TYPES.Int }
  ])
  assert.deepEqual(result, {
    status: 'OK',
    data: [],
    columns: [{ name: 'n', type: 'number', dataType: 'int' }]
  })
})

test('the driver preserves zero-row projection order and duplicate aliases', async (t) => {
  const result = await queryWithDriver(t, 'SELECT TOP (0) 1 AS n, 2 AS [0], CAST(0 AS bit) AS n', [
    { colName: 'n', type: TYPES.Int },
    { colName: '0', type: TYPES.Int },
    { colName: 'n', type: TYPES.Bit }
  ])
  assert.deepEqual(result, {
    status: 'OK',
    data: [],
    columns: [
      { name: 'n', type: 'number', dataType: 'int' },
      { name: '0', type: 'number', dataType: 'int' },
      { name: 'n', type: 'boolean', dataType: 'bit' }
    ]
  })
})

test('the driver keeps object rows, grouped duplicate values and typed NULLs', async (t) => {
  const result = await queryWithDriver(t, 'SELECT 1 AS id, CAST(NULL AS datetime2) AS dt, 2 AS id', [
    { colName: 'id', type: TYPES.Int },
    { colName: 'dt', type: TYPES.DateTime2 },
    { colName: 'id', type: TYPES.Int }
  ], [[1, null, 2]])
  assert.deepEqual(result.data, [{ id: [1, 2], dt: null }])
  assert.deepEqual(result.columns, [
    { name: 'id', type: 'number', dataType: 'number' },
    { name: 'dt', type: 'timestamp', dataType: 'datetime2' },
    { name: 'id', type: 'number', dataType: 'number' }
  ])
})

test('a statement without a recordset returns no rows or columns', async (t) => {
  assert.deepEqual(await queryWithDriver(t, 'DECLARE @n int', []), {
    status: 'OK', data: [], columns: []
  })
})

test('the built ESM entry constructs the real MSSQL client without connecting', async (t) => {
  assert.equal(typeof sql.ConnectionPool, 'function')
  const connect = t.mock.method(sql.ConnectionPool.prototype, 'connect', () => {
    throw new Error('Metadata inspection must not connect to SQL Server')
  })

  const runner = new MssqlRunner()
  t.after(() => runner.teardown())

  assert.equal(plugin.meta.name, '@xpert-ai/plugin-mssql')
  assert.equal(runner.type, MSSQL_TYPE)
  assert.equal(runner.name, 'MSSQL')
  assert.deepEqual(runner.configurationSchema.required, ['username', 'password', 'database'])
  assert.equal(connect.mock.callCount(), 0)
})

test('registered driver enumeration and schema inspection do not open a connection', async (t) => {
  const connect = t.mock.method(sql.ConnectionPool.prototype, 'connect', () => {
    throw new Error('Metadata inspection must not connect to SQL Server')
  })
  const strategy = new MssqlDataSourceStrategy()
  const Runner = strategy.getClassType()
  const runner = new Runner()
  t.after(() => runner.teardown())

  assert.equal(runner.type, strategy.type)
  assert.equal(runner.type, 'mssql')
  assert.deepEqual(await strategy.configurationSchema(), runner.configurationSchema)
  assert.equal(connect.mock.callCount(), 0)
})
