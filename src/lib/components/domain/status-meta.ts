export type BadgeTone = 'neutral' | 'brand' | 'positive' | 'warning' | 'critical' | 'info';

export const RECOMMENDATION_META: Record<string, { label: string; tone: BadgeTone }> = {
	apply_first: { label: 'Apply first', tone: 'positive' },
	apply_next: { label: 'Apply next', tone: 'brand' },
	verify_visa_first: { label: 'Verify visa first', tone: 'warning' },
	recheck: { label: 'Recheck listing', tone: 'warning' },
	stretch: { label: 'Stretch', tone: 'info' },
	applied_linked: { label: 'Applied', tone: 'positive' },
	archived: { label: 'Archived', tone: 'neutral' }
};

export const VISA_META: Record<string, { label: string; tone: BadgeTone }> = {
	explicit_role_sponsor: { label: 'Role sponsor confirmed', tone: 'positive' },
	employer_possible: { label: 'Employer may sponsor', tone: 'info' },
	relocation_only: { label: 'Relocation only', tone: 'warning' },
	unknown: { label: 'Unknown visa', tone: 'warning' },
	not_offered: { label: 'No sponsorship', tone: 'critical' },
	not_needed: { label: 'Not required', tone: 'neutral' }
};

export const APPLICATION_STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
	saved: { label: 'Saved', tone: 'neutral' },
	applied: { label: 'Applied', tone: 'info' },
	screening: { label: 'Screening', tone: 'info' },
	assessment: { label: 'Assessment', tone: 'brand' },
	interview: { label: 'Interview', tone: 'positive' },
	offer: { label: 'Offer', tone: 'positive' },
	accepted: { label: 'Accepted', tone: 'positive' },
	rejected: { label: 'Rejected', tone: 'critical' },
	withdrawn: { label: 'Withdrawn', tone: 'neutral' },
	closed: { label: 'Closed', tone: 'neutral' }
};

export const OPPORTUNITY_STAGE_META: Record<string, { label: string; tone: BadgeTone }> = {
	ready: { label: 'Ready', tone: 'positive' },
	verify_first: { label: 'Verify first', tone: 'warning' },
	saved: { label: 'Saved', tone: 'info' },
	applied: { label: 'Applied', tone: 'brand' },
	archived: { label: 'Archived', tone: 'neutral' }
};

export function formatFreshnessLabel(
	postedAt: string | null,
	freshnessText: string | null
): string {
	if (freshnessText) return freshnessText;
	if (!postedAt) return 'Unknown date';
	return postedAt;
}

export function applicationTone(status: string): BadgeTone {
	return APPLICATION_STATUS_META[status]?.tone ?? 'neutral';
}

export function stageLabel(value: string): string {
	return (
		APPLICATION_STATUS_META[value]?.label ??
		value.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
	);
}
