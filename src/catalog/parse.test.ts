import { assert, test } from 'orca/testing'
import { parseOrcaModels } from './parse'
import { remoteModels } from './probe'

test('remote model errors reach the launcher; a successful empty list is still unsupported', () => {
  const offline = JSON.stringify({ ok: false, error: { message: 'Server offline' } })
  assert.throws(() => remoteModels(offline, '', new Error('CLI failed')), /Server offline/)
  assert.throws(() => remoteModels(offline, '', null), /Server offline/)
  assert.throws(() => remoteModels('', '', Object.assign(new Error('killed'), { killed: true })), /timed out/)
  assert.throws(() => remoteModels('bad reply', '', null))
  assert.deepEqual(remoteModels('{"ok":true,"result":{"models":[]}}', '', null), [])
})

test('parseOrcaModels maps models with and without efforts and falls back blank labels to id', () => {
  const sample = JSON.stringify({
    id: 'req-1',
    ok: true,
    result: {
      agent: 'claude',
      origin: 'probe',
      models: [
        {
          id: 'claude-opus-5-5',
          label: 'Opus 5.5',
          description: 'Most capable',
          isDefault: true,
          efforts: [
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' }
          ],
          defaultEffort: 'medium'
        },
        {
          id: 'anthropic/claude-fable-5-2',
          label: '   '
        },
        {
          id: 'claude-opus-5-5',
          label: 'Duplicate'
        }
      ]
    }
  })

  assert.deepEqual(parseOrcaModels(sample), [
    {
      id: 'claude-opus-5-5',
      label: 'Opus 5.5',
      efforts: ['low', 'medium', 'high'],
      defaultEffort: 'medium',
      isDefault: true
    },
    {
      id: 'anthropic/claude-fable-5-2',
      label: 'anthropic/claude-fable-5-2',
      efforts: []
    }
  ])
})

test('parseOrcaModels returns an empty list on ok: false or non-JSON without throwing', () => {
  const unsupported = JSON.stringify({
    id: 'req-2',
    ok: false,
    error: { message: 'Agent opencode2 does not support --model at launch.' }
  })
  assert.deepEqual(parseOrcaModels(unsupported), [])
  assert.deepEqual(parseOrcaModels('not json'), [])
})
