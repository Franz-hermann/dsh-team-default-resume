/** Plugin name used by dsh's plugin loader. */
export const name = 'team-default-resume';
/** This plugin calls the `agentTeams` service to save the Team selection. */
export const inject = ['agentTeams'];
/** Fill every default so the behaviour can be driven without Cordis. */
export function resolveConfig(config = {}) {
    return {
        enabled: config.enabled ?? true,
        observeOnly: config.observeOnly ?? false,
        warnLimit: config.warnLimit ?? 5,
    };
}
/**
 * Validate a mount row.
 *
 * A hand-written Standard Schema value rather than a schema library: the shipped
 * entry then has no runtime dependency at all. An unknown key or a wrong type
 * is a load-time failure with the offending key named, never a silent default.
 */
function validate(value) {
    if (value === undefined || value === null)
        return { value: resolveConfig() };
    if (typeof value !== 'object' || Array.isArray(value)) {
        return { issues: [{ message: 'team-default-resume config must be an object' }] };
    }
    const row = value;
    const known = new Set(['enabled', 'observeOnly', 'warnLimit']);
    for (const key of Object.keys(row)) {
        if (!known.has(key))
            return { issues: [{ message: `unknown config key "${key}"` }] };
    }
    if (row.enabled !== undefined && typeof row.enabled !== 'boolean') {
        return { issues: [{ message: 'config key "enabled" must be a boolean' }] };
    }
    if (row.observeOnly !== undefined && typeof row.observeOnly !== 'boolean') {
        return { issues: [{ message: 'config key "observeOnly" must be a boolean' }] };
    }
    if (row.warnLimit !== undefined && (typeof row.warnLimit !== 'number' || !Number.isSafeInteger(row.warnLimit) || row.warnLimit < 0)) {
        return { issues: [{ message: 'config key "warnLimit" must be a non-negative safe integer' }] };
    }
    return { value: resolveConfig(row) };
}
/** Standard Schema descriptor so dsh validates a mount row before `apply`. */
export const Config = {
    '~standard': {
        version: 1,
        vendor: 'dsh-team-default-resume',
        validate,
    },
};
/**
 * Whether a Session log has never started a turn.
 * @param events - events of the Session log, in order.
 * @returns true when no event is a `turn/start`.
 */
export function isBlankLog(events) {
    return !events.some(event => event.type === 'turn/start');
}
/**
 * Whether the Session has its own saved Team selection.
 * @param events - events of the Session log, in order.
 * @param inheritedEventCount - length of the fork-inherited prefix ignored here.
 * @returns true when a `team/mode` event exists at or after `inheritedEventCount`.
 */
export function hasSavedTeamSelection(events, inheritedEventCount) {
    return events.some(event => event.type === 'team/mode' && event.seq >= inheritedEventCount);
}
/** Apply the Team default to resumed blank root Sessions. */
export function apply(ctx, config = {}) {
    const resolved = resolveConfig(config);
    if (!resolved.enabled)
        return;
    let warned = 0;
    const report = (line) => {
        if (resolved.warnLimit <= 0 || warned >= resolved.warnLimit)
            return;
        warned += 1;
        ctx.logger.warn(`team-default-resume: ${line}`);
    };
    ctx.on('agent/created', async ({ agent, source, signal }) => {
        if (source !== 'resume')
            return;
        const session = agent.session;
        if (session.header.origin === 'subagent')
            return;
        if (signal?.aborted === true)
            return;
        let events;
        try {
            events = await session.readEvents();
        }
        catch (error) {
            report(`could not read the log of session "${session.id}": ${String(error)}`);
            return;
        }
        if (!isBlankLog(events))
            return;
        if (hasSavedTeamSelection(events, session.inheritedEventCount))
            return;
        if (resolved.observeOnly) {
            report(`would enable Team mode on resumed blank session "${session.id}"`);
            return;
        }
        try {
            await ctx.agentTeams.setEnabled(agent, true, signal);
        }
        catch (error) {
            report(`could not enable Team mode on session "${session.id}": ${String(error)}`);
        }
    });
}
