/**
 * Team default on reused blank Sessions — apply `dsh-agent-team`'s
 * `defaultEnabled` to a stored blank Session reused as a new conversation.
 *
 * ## The gap this closes (dsh discussion #15725)
 *
 * `dsh-agent-team`'s `defaultEnabled: true` registers an `agent/created`
 * listener that skips every source except `startup`. Resuming a Session never
 * applies the default. The Web client's "New Session" reuses the workspace's
 * first unstarted blank Session instead of creating a new one
 * (`session-controller` `claim()`), and that reuse goes through
 * `agents.resume(...)`, so `agent/created` is announced with
 * `source: 'resume'`. A workspace that keeps one unsent blank Session
 * therefore shows Team mode off on every "New Session", as if the option were
 * not set at all.
 *
 * ## What this plugin does
 *
 * On `agent/created` with `source === 'resume'`, for a root Session
 * (`header.origin !== 'subagent'`), it reads the Session log and answers two
 * questions the same way the core does:
 *
 * - **Blank?** — no `turn/start` anywhere in the log, the same predicate the
 *   Session controller uses to decide reuse (`agent.ts` `claim()`).
 * - **Saved selection?** — no `team/mode` event at or after
 *   `session.inheritedEventCount`; events in the fork-inherited prefix are not
 *   this Session's selection (`agent-team` `projection.ts`).
 *
 * When the Session is blank and has no saved selection, it calls the public
 * `ctx.agentTeams.setEnabled(agent, true, signal)`. Announcements that do not
 * match return without touching anything. Failures are logged and swallowed:
 * a plugin that repairs a default must never veto Agent creation.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-team'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

/** Plugin name used by dsh's plugin loader. */
export const name = 'team-default-resume'

/** This plugin calls the `agentTeams` service to save the Team selection. */
export const inject = ['agentTeams']

/** Configuration accepted by a mount row; every field is optional. */
export interface Config {
  /** Mounting this plugin is the opt-in; `false` disables the listener. Default `true`. */
  readonly enabled?: boolean
  /** Report what would be enabled without calling `setEnabled`. Default `false`. */
  readonly observeOnly?: boolean
  /** Maximum diagnostics logged over the life of the mount; `0` silences them. Default `5`. */
  readonly warnLimit?: number
}

/** Fully-defaulted configuration. */
export interface ResolvedConfig {
  readonly enabled: boolean
  readonly observeOnly: boolean
  readonly warnLimit: number
}

/** Fill every default so the behaviour can be driven without Cordis. */
export function resolveConfig(config: Config = {}): ResolvedConfig {
  return {
    enabled: config.enabled ?? true,
    observeOnly: config.observeOnly ?? false,
    warnLimit: config.warnLimit ?? 5,
  }
}

/**
 * Validate a mount row.
 *
 * A hand-written Standard Schema value rather than a schema library: the shipped
 * entry then has no runtime dependency at all. An unknown key or a wrong type
 * is a load-time failure with the offending key named, never a silent default.
 */
function validate(value: unknown): { value: ResolvedConfig } | { issues: { message: string }[] } {
  if (value === undefined || value === null) return { value: resolveConfig() }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return { issues: [{ message: 'team-default-resume config must be an object' }] }
  }
  const row = value as Record<string, unknown>
  const known = new Set(['enabled', 'observeOnly', 'warnLimit'])
  for (const key of Object.keys(row)) {
    if (!known.has(key)) return { issues: [{ message: `unknown config key "${key}"` }] }
  }
  if (row.enabled !== undefined && typeof row.enabled !== 'boolean') {
    return { issues: [{ message: 'config key "enabled" must be a boolean' }] }
  }
  if (row.observeOnly !== undefined && typeof row.observeOnly !== 'boolean') {
    return { issues: [{ message: 'config key "observeOnly" must be a boolean' }] }
  }
  if (row.warnLimit !== undefined && (
    typeof row.warnLimit !== 'number' || !Number.isSafeInteger(row.warnLimit) || row.warnLimit < 0
  )) {
    return { issues: [{ message: 'config key "warnLimit" must be a non-negative safe integer' }] }
  }
  return { value: resolveConfig(row as Config) }
}

/** Standard Schema descriptor so dsh validates a mount row before `apply`. */
export const Config = {
  '~standard': {
    version: 1 as const,
    vendor: 'dsh-team-default-resume',
    validate,
  },
}

/**
 * Whether a Session log has never started a turn.
 * @param events - events of the Session log, in order.
 * @returns true when no event is a `turn/start`.
 */
export function isBlankLog(events: readonly Pick<SessionEvent, 'type'>[]): boolean {
  return !events.some(event => event.type === 'turn/start')
}

/**
 * Whether the Session has its own saved Team selection.
 * @param events - events of the Session log, in order.
 * @param inheritedEventCount - length of the fork-inherited prefix ignored here.
 * @returns true when a `team/mode` event exists at or after `inheritedEventCount`.
 */
export function hasSavedTeamSelection(
  events: readonly Pick<SessionEvent, 'type' | 'seq'>[],
  inheritedEventCount: number,
): boolean {
  return events.some(event => event.type === 'team/mode' && event.seq >= inheritedEventCount)
}

/** Apply the Team default to resumed blank root Sessions. */
export function apply(ctx: Context, config: Config = {}): void {
  const resolved = resolveConfig(config)
  if (!resolved.enabled) return
  let warned = 0
  const report = (line: string): void => {
    if (resolved.warnLimit <= 0 || warned >= resolved.warnLimit) return
    warned += 1
    ctx.logger.warn(`team-default-resume: ${line}`)
  }

  ctx.on('agent/created', async ({ agent, source, signal }) => {
    if (source !== 'resume') return
    const session = agent.session
    if (session.header.origin === 'subagent') return
    if (signal?.aborted === true) return
    let events: readonly SessionEvent[]
    try {
      events = await session.readEvents()
    } catch (error: unknown) {
      report(`could not read the log of session "${session.id}": ${String(error)}`)
      return
    }
    if (!isBlankLog(events)) return
    if (hasSavedTeamSelection(events, session.inheritedEventCount)) return
    if (resolved.observeOnly) {
      report(`would enable Team mode on resumed blank session "${session.id}"`)
      return
    }
    try {
      await ctx.agentTeams.setEnabled(agent, true, signal)
    } catch (error: unknown) {
      report(`could not enable Team mode on session "${session.id}": ${String(error)}`)
    }
  })
}
