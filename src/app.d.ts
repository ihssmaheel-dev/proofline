// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces

export interface AuthenticatedActor {
	userId: string;
	email: string;
	name: string;
	actorType: 'owner' | 'tris' | 'cli' | 'system';
	actorId: string;
	scopes: string[];
	sessionId?: string;
}

declare global {
	namespace App {
		interface Error {
			message: string;
			requestId?: string;
			code?: string;
		}
		interface Locals {
			requestId: string;
			actor: AuthenticatedActor | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
