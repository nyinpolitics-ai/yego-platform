// NIN decryption verification — prints COUNTS ONLY, never NIN or ciphertext values.
//
// Verifies that the application's decryptNin() (src/server/security.server.ts)
// successfully decrypts stored NIN ciphertext with the configured
// NIN_ENCRYPTION_KEY, using a limited sample of records.
//
// Usage:
//   node --experimental-strip-types scripts/verify-nin-decryption.mjs [--sample 50]
//
// Environment:
//   DATABASE_URL       PostgreSQL connection string (required; falls back to
//                      reading the repo's .env file like local dev does)
//   NIN_ENCRYPTION_KEY base64 32-byte AES key; when absent, the same
//                      development-only fallback as the application applies
//
// Exit code 0 = every sampled record decrypted and validated, 1 = failures.
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { decryptNin } from '../src/server/security.server.ts'

// Load .env for local runs without printing any value.
if (!process.env.DATABASE_URL) {
  try {
    for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
      const match = line.match(/^([A-Z_]+)=(.*)$/)
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '')
      }
    }
  } catch {
    // No .env file — rely on the process environment.
  }
}

const sampleArgIndex = process.argv.indexOf('--sample')
const requested = sampleArgIndex === -1 ? 50 : Number(process.argv[sampleArgIndex + 1])
const sample = Math.min(Math.max(Number.isFinite(requested) && requested > 0 ? requested : 50, 1), 200)

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Provide the connection string via the environment or .env.')
  process.exit(1)
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()

const { rows } = await client.query(
  `select public_id, nin_ciphertext, nin_last4
   from applications
   where nin_ciphertext is not null
   order by submitted_at desc
   limit $1`,
  [sample],
)

let decryptedOk = 0
let decryptFailed = 0
let invalidFormat = 0
let last4Mismatch = 0
let withoutLast4ToCheck = 0

for (const row of rows) {
  let nin
  try {
    nin = decryptNin(row.nin_ciphertext)
  } catch {
    decryptFailed += 1
    continue
  }
  if (!/^\d{11}$/.test(nin)) {
    invalidFormat += 1
    continue
  }
  if (row.nin_last4) {
    if (nin.slice(-4) === row.nin_last4) decryptedOk += 1
    else last4Mismatch += 1
  } else {
    withoutLast4ToCheck += 1
    decryptedOk += 1
  }
}

console.log(JSON.stringify({
  sampled: rows.length,
  decrypted_ok: decryptedOk,
  decrypt_failed: decryptFailed,
  invalid_format_after_decrypt: invalidFormat,
  last4_mismatch: last4Mismatch,
  ok_without_stored_last4: withoutLast4ToCheck,
}, null, 2))
console.log('By design this script never prints NIN values, ciphertext or key material.')

await client.end()
process.exit(decryptFailed + invalidFormat + last4Mismatch === 0 ? 0 : 1)
