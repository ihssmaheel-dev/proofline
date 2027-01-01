import type { RecommendationLabel, VisaCategory } from '../db/schema';
import { diffDaysBetweenIsoDates, formatDateInZone, isValidIsoDate } from './dates';

export const SCORING_RUBRIC_VERSION = 'v1.0';

export const PRIORITY_COUNTRY_SCORES: Record<string, number> = {
	AE: 10,
	SG: 10,
	DE: 9,
	NL: 9,
	GB: 9,
	IE: 9,
	SE: 8,
	CH: 9,
	JP: 8,
	SA: 8,
	CA: 7,
	AU: 7,
	IN: 8
};

const CORE_SKILLS = [
	'typescript',
	'javascript',
	'react',
	'next.js',
	'nextjs',
	'node.js',
	'nodejs',
	'nestjs',
	'postgresql',
	'postgres',
	'mongodb',
	'mysql',
	'redis',
	'bullmq',
	'rest',
	'llm',
	'ai',
	'full-stack',
	'fullstack',
	'backend',
	'sveltekit',
	'api'
];

export interface ScoreInput {
	title: string;
	country: string;
	city?: string | null;
	workMode?: string | null;
	experienceMinYears?: number | null;
	experienceMaxYears?: number | null;
	visaCategory: VisaCategory;
	visaEvidence?: string | null;
	sourceStatus: string;
	verificationTier: string;
	officialUrl?: string | null;
	postedAt?: string | null;
	checkedAt?: string | null;
	technicalFitText?: string | null;
	whyItFits?: string | null;
	hasActiveApplication?: boolean;
	allowedDomesticCities?: string[];
	referenceDate?: string;
}

export interface ScoreAssessmentOutput {
	rubricVersion: string;
	totalScore: number;
	components: {
		skillAlignment: number;
		experienceAlignment: number;
		visaEligibility: number;
		locationPreference: number;
		freshness: number;
		sourceConfidence: number;
	};
	recommendation: RecommendationLabel;
	hardGatesTriggered: string[];
	reasons: string[];
	gaps: string[];
}

function isEligibleDomesticLocation(
	city: string | null | undefined,
	workMode: string | null | undefined,
	allowedCities?: string[]
): boolean {
	if (!allowedCities || allowedCities.length === 0) return true;
	if (workMode === 'remote') return true;
	const normalizedCity = (city ?? '').toLowerCase();
	return allowedCities.some((token) => normalizedCity.includes(token.toLowerCase()));
}

export function evaluateJobMatch(input: ScoreInput): ScoreAssessmentOutput {
	const today = input.referenceDate ?? formatDateInZone(new Date());
	const hardGates: string[] = [];
	const reasons: string[] = [];
	const gaps: string[] = [];

	// 1. Skill alignment (0..35)
	const haystack =
		`${input.title} ${input.technicalFitText ?? ''} ${input.whyItFits ?? ''}`.toLowerCase();
	const matchedSkills = CORE_SKILLS.filter((skill) => haystack.includes(skill));
	const uniqueSkillScore = Math.min(35, 10 + matchedSkills.length * 4);
	if (matchedSkills.length >= 3) {
		reasons.push(`Strong core stack overlap (${matchedSkills.slice(0, 5).join(', ')}).`);
	} else {
		gaps.push('Verify exact TypeScript/Node.js/PostgreSQL stack depth in the official JD.');
	}

	// 2. Experience / seniority alignment (0..20)
	// Baseline target: mid-level production experience (up to 4 yrs minimum ask)
	const minExp = input.experienceMinYears ?? null;
	const maxExp = input.experienceMaxYears ?? null;
	let experienceAlignment = 12;
	if (minExp !== null) {
		if (minExp <= 4) {
			experienceAlignment = 20;
			reasons.push(
				`Experience ask (${minExp}${maxExp ? `–${maxExp}` : '+'} yrs) aligns with target seniority band.`
			);
		} else if (minExp === 5) {
			experienceAlignment = 13;
			gaps.push(`Asks for ${minExp}+ years; position as high-ownership stretch.`);
		} else {
			experienceAlignment = 4;
			hardGates.push('seniority_gap');
			gaps.push(`Seniority gap: role requires ${minExp}+ years.`);
		}
	} else {
		gaps.push('Minimum years of experience not explicitly confirmed.');
	}

	// 3. Overseas eligibility / visa evidence (0..20)
	const countryCode = input.country.trim().toUpperCase();
	let visaEligibility: number;
	if (countryCode === 'IN' || input.visaCategory === 'not_needed') {
		visaEligibility = 20;
		reasons.push('Domestic authorization valid without employer visa sponsorship.');
	} else if (input.visaCategory === 'explicit_role_sponsor') {
		visaEligibility = 20;
		reasons.push('Role-level visa sponsorship evidence verified.');
	} else if (input.visaCategory === 'employer_possible') {
		visaEligibility = 12;
		gaps.push(
			'Employer sponsorship noted at company level, not yet confirmed for this requisition.'
		);
	} else if (input.visaCategory === 'relocation_only') {
		visaEligibility = 9;
		gaps.push('Relocation mentioned without explicit work permit sponsorship confirmation.');
	} else if (input.visaCategory === 'not_offered') {
		visaEligibility = 0;
		hardGates.push('visa_not_offered');
		gaps.push('Visa sponsorship is not offered for this role.');
	} else {
		visaEligibility = 4;
		hardGates.push('unknown_visa');
		gaps.push('Overseas visa sponsorship status is unverified.');
	}

	// 4. Location preference (0..10)
	let locationPreference = PRIORITY_COUNTRY_SCORES[countryCode] ?? 5;
	if (!isEligibleDomesticLocation(input.city, input.workMode, input.allowedDomesticCities)) {
		locationPreference = 0;
		hardGates.push('location_outside_city_policy');
		gaps.push(
			`Location (${input.city ?? 'unspecified'}) is outside the configured preferred city policy.`
		);
	}

	// 5. Freshness (0..10)
	let freshness = 3;
	const postedDate =
		input.postedAt && isValidIsoDate(input.postedAt.slice(0, 10))
			? input.postedAt.slice(0, 10)
			: null;
	if (postedDate) {
		const ageDays = diffDaysBetweenIsoDates(postedDate, today);
		if (ageDays <= 14) {
			freshness = 10;
			reasons.push(`Recently posted (${ageDays}d ago).`);
		} else if (ageDays <= 30) {
			freshness = 6;
			gaps.push(`Listing age is ${ageDays} days; verify role remains open.`);
		} else {
			freshness = 2;
			hardGates.push('stale_listing');
			gaps.push(`Listing posted ${ageDays} days ago; reconfirm active status.`);
		}
	} else {
		gaps.push('Official posting date unavailable; freshness inferred from verification check.');
	}

	// 6. Source confidence (0..5)
	let sourceConfidence = 1;
	if (input.officialUrl && input.verificationTier === 'verified_official') {
		sourceConfidence = 5;
	} else if (input.officialUrl && input.verificationTier === 'verified_secondary') {
		sourceConfidence = 3;
	} else {
		hardGates.push('unverified_source');
		gaps.push('Verify directly on the official employer career portal.');
	}

	const totalScore = Math.max(
		0,
		Math.min(
			100,
			uniqueSkillScore +
				experienceAlignment +
				visaEligibility +
				locationPreference +
				freshness +
				sourceConfidence
		)
	);

	// Hard gates override raw numeric score
	let recommendation: RecommendationLabel;
	if (input.sourceStatus === 'closed' || input.sourceStatus === 'expired') {
		hardGates.push('listing_closed');
		recommendation = 'archived';
	} else if (
		hardGates.includes('visa_not_offered') ||
		hardGates.includes('location_outside_city_policy')
	) {
		recommendation = 'archived';
	} else if (input.hasActiveApplication) {
		hardGates.push('already_applied');
		recommendation = 'applied_linked';
	} else if (hardGates.includes('unknown_visa')) {
		recommendation = 'verify_visa_first';
	} else if (hardGates.includes('stale_listing') || hardGates.includes('unverified_source')) {
		recommendation = 'recheck';
	} else if (hardGates.includes('seniority_gap')) {
		recommendation = 'stretch';
	} else if (totalScore >= 75) {
		recommendation = 'apply_first';
	} else if (totalScore >= 55) {
		recommendation = 'apply_next';
	} else {
		recommendation = 'stretch';
	}

	return {
		rubricVersion: SCORING_RUBRIC_VERSION,
		totalScore,
		components: {
			skillAlignment: uniqueSkillScore,
			experienceAlignment,
			visaEligibility,
			locationPreference,
			freshness,
			sourceConfidence
		},
		recommendation,
		hardGatesTriggered: hardGates,
		reasons,
		gaps
	};
}
