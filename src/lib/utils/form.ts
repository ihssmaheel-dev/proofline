export function strField(fd: FormData, key: string): string {
	const value = fd.get(key);
	return typeof value === 'string' ? value : '';
}

export function optStrField(fd: FormData, key: string): string | null {
	const value = strField(fd, key).trim();
	return value.length > 0 ? value : null;
}

export function numField(fd: FormData, key: string): number | null {
	const raw = strField(fd, key).trim();
	if (!raw) return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n : null;
}
