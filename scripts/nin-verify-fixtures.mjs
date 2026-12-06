// Throwaway fixture helper for verify-nin-decryption.mjs against a LOCAL database.
// Creates synthetic applications with encrypted NINs (or removes them). Never
// run against production; the public_ids are namespaced and cleaned up.
//   node --experimental-strip-types scripts/nin-verify-fixtures.mjs create|clean
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { encryptNin } from '../src/server/security.server.ts'

if (!process.env.DATABASE_URL) {
  for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
    const match = line.match(/^([A-Z_]+)=(.*)$/)
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '')
    }
  }
}

const mode = process.argv[2]
const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()

if (mode === 'clean') {
  const { rowCount } = await client.query("delete from applications where public_id like 'YG-APP-VERIFY%'")
  console.log(JSON.stringify({ removed: rowCount }))
} else if (mode === 'create') {
  const rows = [
    { pid: 'YG-APP-VERIFY1', nin: '11111111111', last4: '1111' },
    { pid: 'YG-APP-VERIFY2', nin: '22222222222', last4: '2222' },
    { pid: 'YG-APP-VERIFY3', nin: '33333333333', last4: '3333' },
    { pid: 'YG-APP-VERIFY4', nin: '44444444444', last4: '4444' },
    { pid: 'YG-APP-VERIFY5', nin: '55555555555', last4: null }, // no stored last4 to check
    { pid: 'YG-APP-VERIFY6', nin: '66666666666', last4: '9999' }, // deliberate mismatch
    { pid: 'YG-APP-VERIFY7', nin: null, last4: null },            // deliberately corrupt payload
  ]
  for (const row of rows) {
    const ciphertext = row.nin === null ? 'v1:broken:payload:here' : encryptNin(row.nin)
    await client.query(
      `insert into applications (public_id, full_name, gender, date_of_birth, phone, whatsapp, email,
        nin_ciphertext, nin_last4, state_of_origin, state_of_residence, lga, ward, background)
       values ($1,'Verify Fixture','Male','1995-01-01','08030000001','08030000001','verify-fixture@example.ng',
        $2,$3,'Kano','Kano','Nasarawa','Gwagwarwa','Student')`,
      [row.pid, ciphertext, row.last4],
    )
  }
  console.log(JSON.stringify({ created: rows.length }))
} else {
  console.error('Usage: nin-verify-fixtures.mjs create|clean')
  process.exit(1)
}
await client.end()
