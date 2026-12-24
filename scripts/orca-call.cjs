#!/usr/bin/env node
// Calls one internal method of the running Orca and prints its result as JSON.
//   scripts/orca-call.cjs <method> [json]      e.g. scripts/orca-call.cjs session.tabs.listAll
// WARNING: this is the user's live Orca, and some methods change it: they close, rename or move tabs, or delete data.
// Call only methods you know to be read-only. The answers hold the user's tab titles and texts: print only what you need.
// Shapes and known methods: docs/tabs.md, docs/tab-calls.md. Find others with scripts/orca-grep.sh.
const { resolve } = require('node:path')

const TIMEOUT_MS = 10_000

function fail(message) {
  console.error(message)
  process.exit(1)
}

const [method, json] = process.argv.slice(2)
if (!method) fail('Usage: scripts/orca-call.cjs <method> [json]')

let params = {}
if (json !== undefined) {
  try {
    params = JSON.parse(json)
  } catch (error) {
    fail(`The second argument is not valid JSON: ${error.message}`)
  }
}

const resources = process.env.ORCA_APP_RESOURCES_PATH || '/Applications/Orca.app/Contents/Resources'
let client
try {
  const { RuntimeClient } = require(resolve(resources, 'app.asar.unpacked/out/cli/runtime/client.js'))
  // The same arguments as in src/orca-link.ts, which says why `null` is not left out.
  client = new RuntimeClient(undefined, TIMEOUT_MS, null, null)
} catch (error) {
  fail(`Could not load Orca's client from ${resources}: ${error.message}`)
}

client.call(method, params).then(
  ({ result }) => console.log(JSON.stringify(result ?? null, null, 2)),
  (error) => fail(`${method} failed: ${error?.message || error}`)
)
