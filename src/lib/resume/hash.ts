import type { ResumeSnapshot } from './schema';

export function computeSnapshotHash(snapshot: ResumeSnapshot): string {
	const canonical = JSON.stringify({
		title: snapshot.title,
		company: snapshot.company,
		tags: snapshot.tags,
		content: snapshot.content,
		style: snapshot.style
	});
	let h1 = 0x811c9dc5;
	let h2 = 0x01000193;
	for (let i = 0; i < canonical.length; i++) {
		const c = canonical.charCodeAt(i);
		h1 ^= c;
		h1 = Math.imul(h1, 0x01000193);
		h2 ^= c + i;
		h2 = Math.imul(h2, 0x85ebca6b);
	}
	return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
