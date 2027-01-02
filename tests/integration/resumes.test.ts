import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDbClient, ensurePragmas, type DbClient } from '../../src/lib/server/db/client';
import { ensureOwnerUser } from '../../src/lib/server/auth/owner';
import { sha256Hex } from '../../src/lib/server/auth/crypto';
import { users } from '../../src/lib/server/db/schema';
import {
	createResume,
	createResumeVersion,
	deleteResume,
	duplicateResume,
	getResume,
	getShareByTokenHash,
	listResumeVersionsMeta,
	listResumesMeta,
	restoreResumeVersion,
	shareIsActive,
	setShareRevoked,
	updateResume,
	createShareLink,
	type ResumeActor
} from '../../src/lib/server/domain/resumes';
import { DomainError } from '../../src/lib/server/domain/errors';
import {
	createDefaultContent,
	createDefaultStyle,
	type ResumeSnapshot
} from '../../src/lib/resume/schema';

let db: DbClient;
let actor: ResumeActor;
let otherActor: ResumeActor;

function snap(overrides: Partial<ResumeSnapshot> = {}): ResumeSnapshot {
	return {
		title: overrides.title ?? 'Master resume',
		company: overrides.company ?? 'Acme',
		tags: overrides.tags ?? 'typescript',
		content: overrides.content ?? createDefaultContent(),
		style: overrides.style ?? createDefaultStyle()
	};
}

beforeEach(async () => {
	db = createDbClient({ url: ':memory:' });
	await ensurePragmas(db);
	await migrate(db, { migrationsFolder: './src/lib/server/db/migrations' });
	const owner = await ensureOwnerUser(db, { email: 'owner@example.test', name: 'Owner' });
	actor = {
		userId: owner.id,
		actorType: 'owner',
		actorId: owner.id,
		requestId: crypto.randomUUID()
	};

	const otherId = crypto.randomUUID();
	const now = new Date().toISOString();
	await db.insert(users).values({
		id: otherId,
		email: 'other@example.test',
		name: 'Other',
		issuer: 'local',
		subject: `owner:other@example.test`,
		role: 'owner',
		createdAt: now,
		updatedAt: now
	});
	otherActor = {
		userId: otherId,
		actorType: 'owner',
		actorId: otherId,
		requestId: crypto.randomUUID()
	};
});

describe('resumes domain', () => {
	it('creates, reads, and dedupes identical autosaves without writes', async () => {
		const created = await createResume(db, actor, snap());
		expect(created.version).toBe(1);
		expect(created.contentHash).toBeTruthy();

		const fetched = await getResume(db, actor.userId, created.id);
		expect(fetched?.title).toBe('Master resume');

		// Identical snapshot: hash dedup => changed:false, version unchanged.
		const noop = await updateResume(db, actor, created.id, {
			...snap(),
			expectedVersion: 1
		});
		expect(noop.changed).toBe(false);
		expect(noop.version).toBe(1);

		// Real change with correct expectedVersion bumps the version.
		const changed = snap({ title: 'Master resume v2' });
		const updated = await updateResume(db, actor, created.id, {
			...changed,
			expectedVersion: 1
		});
		expect(updated.changed).toBe(true);
		expect(updated.version).toBe(2);

		// Stale expectedVersion on a further change conflicts.
		await expect(
			updateResume(db, actor, created.id, {
				...snap({ title: 'Stale write' }),
				expectedVersion: 1
			})
		).rejects.toMatchObject({ code: 'CONFLICT' } satisfies Partial<DomainError>);
	});

	it('isolates resumes per user', async () => {
		const created = await createResume(db, actor, snap());
		expect(await getResume(db, otherActor.userId, created.id)).toBeNull();
		const otherList = await listResumesMeta(db, otherActor.userId);
		expect(otherList.total).toBe(0);
		await expect(duplicateResume(db, otherActor, created.id)).rejects.toMatchObject({
			code: 'NOT_FOUND'
		});
	});

	it('lists meta with name search via json_extract (no blob projection needed)', async () => {
		await createResume(db, actor, snap({ title: 'Backend resume' }));
		await createResume(db, actor, snap({ title: 'Frontend resume', company: 'Globex' }));

		const byCompany = await listResumesMeta(db, actor.userId, { company: 'Globex' });
		expect(byCompany.total).toBe(1);
		expect(byCompany.resumes[0].title).toBe('Frontend resume');

		const byName = await listResumesMeta(db, actor.userId, { q: 'Mohamed' });
		expect(byName.total).toBe(2);
		expect(byName.resumes[0].name).toContain('Mohamed');
	});

	it('duplicates and deletes with an undo snapshot', async () => {
		const created = await createResume(db, actor, snap());
		const copy = await duplicateResume(db, actor, created.id, { company: 'Initech' });
		expect(copy.id).not.toBe(created.id);
		expect(copy.title).toContain('copy');
		expect(copy.company).toBe('Initech');

		const deleted = await deleteResume(db, actor, copy.id);
		expect(deleted?.title).toContain('copy');
		expect(await getResume(db, actor.userId, copy.id)).toBeNull();
	});

	it('versions: create, list meta, restore with automatic pre-restore snapshot', async () => {
		const created = await createResume(db, actor, snap());
		const v1 = await createResumeVersion(
			db,
			actor,
			created.id,
			'manual',
			'Original',
			snap({ title: 'Original title' })
		);

		await updateResume(db, actor, created.id, {
			...snap({ title: 'Edited title' }),
			expectedVersion: 1
		});

		const before = await listResumeVersionsMeta(db, actor.userId, created.id);
		expect(before[0].snapshotTitle).toBe('Original title');

		const restored = await restoreResumeVersion(db, actor, created.id, v1.id);
		expect(restored.snapshot.title).toBe('Original title');
		expect(restored.changed).toBe(true);

		const current = await getResume(db, actor.userId, created.id);
		expect(current?.title).toBe('Original title');

		const after = await listResumeVersionsMeta(db, actor.userId, created.id);
		expect(after.some((v) => v.source === 'restore')).toBe(true);
	});

	it('share links: hashed token lookup, revoke, expiry', async () => {
		const created = await createResume(db, actor, snap());
		const { share, rawToken } = await createShareLink(db, actor, created.id, {
			label: 'Recruiter',
			expiresAt: null,
			passwordHash: null
		});
		expect(rawToken.length).toBeGreaterThanOrEqual(32);

		const found = await getShareByTokenHash(db, sha256Hex(rawToken));
		expect(found?.id).toBe(share.id);
		expect(shareIsActive(found)).toBe(true);

		const revoked = await setShareRevoked(db, actor, created.id, share.id, true);
		expect(revoked.revokedAt).not.toBeNull();
		const afterRevoke = await getShareByTokenHash(db, sha256Hex(rawToken));
		expect(shareIsActive(afterRevoke)).toBe(false);

		const expired = await createShareLink(db, actor, created.id, {
			label: 'Old link',
			expiresAt: new Date(Date.now() - 1000).toISOString(),
			passwordHash: null
		});
		const expiredRow = await getShareByTokenHash(db, sha256Hex(expired.rawToken));
		expect(shareIsActive(expiredRow)).toBe(false);
	});
});
