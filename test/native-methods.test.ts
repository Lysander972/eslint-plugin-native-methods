import assert from 'node:assert/strict'
import test from 'node:test'
import { Linter } from 'eslint'
import plugin from '../src/index.ts'

function lint(text: string) {
  const linter = new Linter({ configType: 'flat' })
  return linter.verify(text, [
    {
      plugins: { 'native-methods': plugin },
      rules: { 'native-methods/no-native-methods': 'error' },
    },
  ])
}

test('allows Node methods whose implementation does not reach a native binding', () => {
  assert.deepEqual(lint("import { join } from 'node:path'\njoin('a', 'b')\n"), [])
})

test('rejects Node methods whose implementation reaches a native binding', () => {
  const messages = lint("import { readFileSync } from 'node:fs'\nreadFileSync('a')\n")
  assert.equal(messages.length, 1)
  assert.match(messages[0]!.message, /node:fs\.readFileSync/)
})

test('expands the call closure through another exported method', () => {
  const messages = lint("import { exists } from 'node:fs'\nexists('a', () => {})\n")
  assert.equal(messages.length, 1)
  assert.match(messages[0]!.message, /node:fs\.exists/)
})

test('handles the promises facade and does not reject unknown methods', () => {
  const messages = lint(
    "import fs from 'node:fs'\nfs.promises.readFile('a')\nfs.customMethod('a')\n",
  )
  assert.equal(messages.length, 1)
  assert.match(messages[0]!.message, /node:fs\.promises\.readFile/)
})

test('reuses the cached module analysis across files', () => {
  const first = lint("import fs from 'node:fs'\nfs.readFileSync('a')\n")
  const second = lint("import fs from 'node:fs'\nfs.readFileSync('b')\n")
  assert.equal(first.length, 1)
  assert.equal(second.length, 1)
})

test('the recommended flat config is directly consumable by ESLint', () => {
  const linter = new Linter({ configType: 'flat' })
  const messages = linter.verify("import { readFileSync } from 'node:fs'\nreadFileSync('a')\n", [
    plugin.configs.recommended,
  ])
  assert.equal(messages.length, 1)
})
