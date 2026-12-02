import 'reflect-metadata'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import mysql from 'mysql2'
import { MySQLRunner } from '../dist/lib/mysql.js'

// Exercise mysql2's real text-protocol decoder, not a mock returning strings.
test('query preserves exact numerics and declares their types without inspecting rows', { timeout: 10000 }, async (t) => {
  const fields = [
    ['legacy_decimal', mysql.Types.DECIMAL],
    ['amount', mysql.Types.NEWDECIMAL],
    ['signed_id', mysql.Types.LONGLONG],
    ['unsigned_id', mysql.Types.LONGLONG, 32],
    ['small_id', mysql.Types.LONGLONG],
    ['count', mysql.Types.LONG],
    ['ratio', mysql.Types.DOUBLE],
    ['label', mysql.Types.VAR_STRING]
  ].map(([name, columnType, flags = 0]) => ({
    catalog: 'def', schema: '', table: '', orgTable: '', name, orgName: '',
    characterSet: 33, columnLength: 64, columnType, flags, decimals: 20
  }))
  const values = ['0.12345678901234567890', '99999999999999999999.12345678901234567890',
    '-9007199254740993', '18446744073709551615', '42', '7', '1.25', '00123']
  const server = mysql.createServer()
  const peers = new Set()
  let runner
  server.on('connection', (connection) => {
    peers.add(connection)
    connection.on('error', () => {}) // client teardown closes the fixture socket
    connection.serverHandshake({
      protocolVersion: 10, serverVersion: '8.0.0-test', connectionId: 1,
      statusFlags: 2, characterSet: 33, capabilityFlags: 0x8201,
      authCallback: (_credentials, done) => {
        done(null)
        connection._resetSequenceId()
      }
    })
    connection.on('query', (sql) => {
      connection.writeColumns(fields)
      if (sql !== 'SELECT empty') {
        connection.writeTextRow(sql === 'SELECT nulls' ? fields.map(() => null) : values)
      }
      connection.writeEof()
      connection._resetSequenceId()
    })
  })
  t.after(async () => {
    await runner?.teardown()
    for (const peer of peers) peer.destroy()
    await new Promise((resolve) => server.close(resolve))
  })
  server.listen(0, '127.0.0.1')
  await once(server._server, 'listening')
  runner = new MySQLRunner({ host: '127.0.0.1', port: server._server.address().port, username: 'fixture' })
  const expectedColumns = fields.map(({ name, columnType }, index) => ({
    name,
    type: index < 5 || index === 7 ? 'string' : 'number',
    dataType: mysql.Types[columnType],
    ...(index < 2 ? { logicalType: 'decimal' } : index < 5 ? { logicalType: 'int64' } : {})
  }))
  const result = await runner.runQuery('SELECT values')
  assert.equal(result.status, 'OK')
  assert.deepEqual(result.columns, expectedColumns)
  assert.deepEqual({ ...result.data[0] }, Object.fromEntries(fields.map(({ name }, i) => [name, i === 5 ? 7 : i === 6 ? 1.25 : values[i]])))
  const nulls = await runner.runQuery('SELECT nulls')
  assert.deepEqual(nulls.columns, expectedColumns)
  assert.ok(Object.values(nulls.data[0]).every((value) => value === null))
  const empty = await runner.runQuery('SELECT empty')
  assert.deepEqual(empty.data, [])
  assert.deepEqual(empty.columns, expectedColumns)
})
