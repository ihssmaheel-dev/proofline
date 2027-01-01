export function computeOfferCashTotal(offer: {
	annualBase: number | null;
	annualBonus: number | null;
	otherCash: number | null;
}): number | null {
	if (offer.annualBase === null) return null;
	return offer.annualBase + (offer.annualBonus ?? 0) + (offer.otherCash ?? 0);
}
