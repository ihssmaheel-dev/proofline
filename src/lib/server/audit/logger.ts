const SENSITIVE_KEY_PATTERN =
	/passcode|password|secret|token|authorization|cookie|hash|emailbody|body|rawpayload|jwks|credential/i;

export function redactValue(value: unknown, depth = 0): unknown {
	if (depth > 4) return '[TRUNCATED]';
	if (value === null || value === undefined) return value;
	if (typeof value === 'string') {
		if (value.startsWith('Bearer ') || value.startsWith('cs_live_') || value.length > 500) {
			return `[REDACTED:${value.length}chars]`;
		}
		return value;
	}
	if (Array.isArray(value)) {
		return value.slice(0, 25).map((item) => redactValue(item, depth + 1));
	}
	if (typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
			if (SENSITIVE_KEY_PATTERN.test(key)) {
				out[key] = '[REDACTED]';
			} else {
				out[key] = redactValue(entry, depth + 1);
			}
		}
		return out;
	}
	return value;
}

export function logStructured(
	level: 'info' | 'warn' | 'error',
	event: string,
	fields: Record<string, unknown> = {}
): void {
	const entry = {
		ts: new Date().toISOString(),
		level,
		event,
		...(redactValue(fields) as Record<string, unknown>)
	};
	const line = JSON.stringify(entry);
	if (level === 'error') {
		console.error(line);
	} else if (level === 'warn') {
		console.warn(line);
	} else if (process.env.NODE_ENV !== 'test') {
		console.info(line);
	}
}
