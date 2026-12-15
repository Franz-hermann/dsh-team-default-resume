/**
 * Unit tests for the pure predicates and the mount config validation.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveConfig, isBlankLog, hasSavedTeamSelection, Config } from '../lib/index.js'

const validate = (value) => Config['~standard'].validate(value)

const messageOf = (value) => {
  const result = validate(value)
  assert.ok('issues' in result, `expected a validation issue for ${JSON.stringify(value)}`)
  return result.issues.map((issue) => issue.message).join('; ')
}

test('resolveConfig fills every default', () => {
  assert.deepEqual(resolveConfig(), { enabled: true, observeOnly: false, warnLimit: 5 })
  assert.deepEqual(
    resolveConfig({ enabled: false, observeOnly: true, warnLimit: 0 }),
    { enabled: false, observeOnly: true, warnLimit: 0 },
  )
})

test('isBlankLog is true only when no turn has started', () => {
  assert.equal(isBlankLog([]), true, 'an empty log is blank')
  assert.equal(isBlankLog([{ type: 'user/message' }, { type: 'agent/inbox/spliced' }]), true)
  assert.equal(isBlankLog([{ type: 'user/message' }, { type: 'turn/start' }]), false)
  assert.equal(isBlankLog([{ type: 'turn/start' }, { type: 'turn/end' }]), false)
})

test('hasSavedTeamSelection counts only team/mode at or after the inherited prefix', () => {
  const mode = (seq) => ({ type: 'team/mode', seq })
  assert.equal(hasSavedTeamSelection([], 0), false)
  assert.equal(hasSavedTeamSelection([{ type: 'team/task', seq: 0 }], 0), false)
  assert.equal(hasSavedTeamSelection([mode(0)], 0), true)
  assert.equal(hasSavedTeamSelection([mode(0), { type: 'turn/start', seq: 1 }], 0), true)
  assert.equal(hasSavedTeamSelection([mode(0)], 1), false, 'an inherited team/mode is not this Session’s selection')
  assert.equal(hasSavedTeamSelection([mode(0), mode(2)], 1), true)
})

test('the mount config defaults, accepts each key, and rejects bad shapes naming the key', () => {
  assert.deepEqual(validate(undefined), { value: resolveConfig() })
  assert.deepEqual(validate(null), { value: resolveConfig() })
  assert.deepEqual(validate({ enabled: false }), { value: { enabled: false, observeOnly: false, warnLimit: 5 } })
  assert.deepEqual(validate({ observeOnly: true }), { value: { enabled: true, observeOnly: true, warnLimit: 5 } })
  assert.deepEqual(validate({ warnLimit: 0 }), { value: { enabled: true, observeOnly: false, warnLimit: 0 } })

  assert.match(messageOf({ nope: true }), /unknown config key "nope"/)
  assert.match(messageOf([]), /config must be an object/)
  assert.match(messageOf('x'), /config must be an object/)
  assert.match(messageOf({ enabled: 'true' }), /config key "enabled" must be a boolean/)
  assert.match(messageOf({ observeOnly: 1 }), /config key "observeOnly" must be a boolean/)
  assert.match(messageOf({ warnLimit: -1 }), /config key "warnLimit" must be a non-negative safe integer/)
  assert.match(messageOf({ warnLimit: 1.5 }), /config key "warnLimit" must be a non-negative safe integer/)
  assert.match(messageOf({ warnLimit: '5' }), /config key "warnLimit" must be a non-negative safe integer/)
})
