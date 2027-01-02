export type ResumeVersionSource = 'manual' | 'restore' | 'import';

/** Page-overflow metrics reported by ResumeSheet to the studio preview. */
export interface PageMetrics {
	overflowsOnePage: boolean;
	paperHeightPx: number;
	estimatedPages: number;
}
