export type DomainErrorCode =
	| 'UNAUTHORIZED'
	| 'FORBIDDEN'
	| 'NOT_FOUND'
	| 'CONFLICT'
	| 'PAYLOAD_TOO_LARGE'
	| 'VALIDATION'
	| 'RATE_LIMITED';

const STATUS_BY_CODE: Record<DomainErrorCode, number> = {
	UNAUTHORIZED: 401,
	FORBIDDEN: 403,
	NOT_FOUND: 404,
	CONFLICT: 409,
	PAYLOAD_TOO_LARGE: 413,
	VALIDATION: 422,
	RATE_LIMITED: 429
};

export class DomainError extends Error {
	readonly code: DomainErrorCode;
	readonly status: number;
	readonly details?: unknown;

	constructor(code: DomainErrorCode, message: string, details?: unknown) {
		super(message);
		this.name = 'DomainError';
		this.code = code;
		this.status = STATUS_BY_CODE[code];
		this.details = details;
	}
}
