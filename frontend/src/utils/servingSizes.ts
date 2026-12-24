import type { IFood, INutrition, INutritionAlternative } from "../contexts/DataProvider";

/** True when a serving alternative is the standard 100 g / 100 ml reference row. */
export function isReference100Serving(alt: INutritionAlternative): boolean {
	const unit = alt.serving_unit.trim().toLowerCase();
	return alt.serving_value === 100 && (unit === "g" || unit === "ml");
}

/** Format a serving alternative for display in selectors and summaries. */
export function formatServingLabel(alt: INutritionAlternative): string {
	const desc = alt.nutrition?.serving_size_description?.trim();
	if (desc) return desc;
	return `${alt.serving_value} ${alt.serving_unit}`;
}

/** Return the primary serving alternative for a food, if any. */
export function getPrimaryServing(food: IFood | undefined | null): INutritionAlternative | undefined {
	const alts = food?.nutrition_alternatives;
	if (!alts || alts.length === 0) return undefined;
	return alts.find((a) => a.is_primary) ?? alts[0];
}

/**
 * Resolve a food's serving alternative by ID, falling back to the primary
 * serving only when `foodServingId` is null/undefined.
 */
export function resolveFoodServing(
	food: IFood | undefined | null,
	foodServingId?: number | null
): INutritionAlternative | undefined {
	const alts = food?.nutrition_alternatives;
	if (!alts || alts.length === 0) return undefined;
	if (foodServingId != null) {
		return alts.find((a) => a.id === foodServingId);
	}
	return getPrimaryServing(food);
}

/** Resolve the Nutrition object for a food at the given serving ID. */
export function resolveFoodServingNutrition(
	food: IFood | undefined | null,
	foodServingId?: number | null
): INutrition | undefined {
	const serving = resolveFoodServing(food, foodServingId);
	if (serving?.nutrition) return serving.nutrition;
	if (foodServingId == null) return food?.nutrition;
	return undefined;
}

/**
 * Smart default when picking a food: choose the first non-100g/ml serving when
 * the primary serving is 100 g / 100 ml; otherwise choose the primary serving.
 */
export function getDefaultServingId(food: IFood | undefined | null): number | null {
	const alts = food?.nutrition_alternatives;
	if (!alts || alts.length === 0) return null;
	const primary = alts.find((a) => a.is_primary) ?? alts[0];
	if (isReference100Serving(primary)) {
		const nonRef = alts.find((a) => !isReference100Serving(a) && a.id != null);
		if (nonRef?.id != null) return nonRef.id;
	}
	return primary.id ?? null;
}

/** Return the weight in grams of a serving alternative using food density for liquids. */
function servingWeightGrams(
	alt: INutritionAlternative | undefined,
	density?: number | null
): number | null {
	if (!alt) return null;
	const metric = alt.nutrition?.serving_size_metric;
	if (typeof metric === "number" && metric > 0) {
		if (alt.serving_unit_kind === "liquid" && typeof density === "number" && density > 0) {
			return metric * density;
		}
		return metric;
	}
	const unit = alt.serving_unit.trim().toLowerCase();
	if (alt.serving_value <= 0) return null;
	if (unit === "g") return alt.serving_value;
	if (unit === "oz") return alt.serving_value * 28.3495;
	if (unit === "lb") return alt.serving_value * 453.592;
	if (unit === "ml" && typeof density === "number" && density > 0) {
		return alt.serving_value * density;
	}
	return null;
}

/** Compute price scale relative to the primary serving (1.0 when weights unavailable). */
export function getServingPriceScale(
	food: IFood | undefined | null,
	foodServingId?: number | null
): number {
	const selected = resolveFoodServing(food, foodServingId);
	if (!selected || selected.is_primary) return 1;
	const primary = getPrimaryServing(food);
	if (!primary) return 1;
	const selectedG = servingWeightGrams(selected, food?.density);
	const primaryG = servingWeightGrams(primary, food?.density);
	if (selectedG == null || primaryG == null || selectedG <= 0 || primaryG <= 0) return 1;
	return selectedG / primaryG;
}

/** Compute price per single unit of the selected serving for a food. */
export function getFoodPricePerServing(
	food: IFood | undefined | null,
	foodServingId?: number | null
): number {
	if (!food?.price || !food?.servings) return 0;
	return (food.price / food.servings) * getServingPriceScale(food, foodServingId);
}
