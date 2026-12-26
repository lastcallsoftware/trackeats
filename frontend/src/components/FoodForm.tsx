import { useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { IFood, INutritionAlternative } from "../contexts/DataProvider";
import { foodGroups } from "./FoodGroups";
import TitleCard from "./TitleCard";
import { useData, Food } from "@/utils/useData";
import { useToast } from "@/contexts/useToast";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
    Grid,
    Paper,
    Typography,
    TextField,
    MenuItem,
    Button,
    Divider,
    Box,
    Alert,
    FormControlLabel,
    Checkbox,
    IconButton,
    Select,
    FormControl,
    FormHelperText,
    InputLabel,
    Switch,
} from '@mui/material';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';

// Empty number inputs become NaN through react-hook-form's valueAsNumber.
// Treat them as omitted so optional fields use the backend's defaults.
const emptyNumberToUndefined = (value: unknown) =>
    value === "" || (typeof value === "number" && Number.isNaN(value)) ? undefined : value;
const optionalNumber = z.preprocess(
    emptyNumberToUndefined,
    z.coerce.number().min(0, "Must be 0 or greater").nullish().transform((value) => value ?? null),
);
const nutritionNumber = z.preprocess(
    emptyNumberToUndefined,
    z.coerce.number().min(0, "Must be 0 or greater").nullable().default(0),
);
const optionalText = (maxLength: number) =>
    z.string().max(maxLength, `Must be ${maxLength} characters or fewer`).nullish().transform((value) => value ?? "");

const nutritionSchema = z.object({
    serving_size_description: z.string().max(50, "Must be 50 characters or fewer"),
    serving_size_imperial: nutritionNumber,
    serving_size_metric: nutritionNumber,
    calories: z.preprocess(
        emptyNumberToUndefined,
        z.coerce.number().min(0, "Must be 0 or greater").default(0),
    ),
    total_fat_g: nutritionNumber,
    saturated_fat_g: nutritionNumber,
    trans_fat_g: nutritionNumber,
    cholesterol_mg: nutritionNumber,
    sodium_mg: nutritionNumber,
    total_carbs_g: nutritionNumber,
    fiber_g: nutritionNumber,
    total_sugar_g: nutritionNumber,
    added_sugar_g: nutritionNumber,
    protein_g: nutritionNumber,
    vitamin_d_mcg: nutritionNumber,
    calcium_mg: nutritionNumber,
    iron_mg: nutritionNumber,
    potassium_mg: nutritionNumber,
});

const foodSchema = z.object({
    id: z.number().optional(),
    group: z.string().min(1, "Food group is required"),
    brand: z.string().trim().min(1, "Brand is required").max(50, "Must be 50 characters or fewer"),
    name: z.string().trim().min(1, "Name is required").max(50, "Must be 50 characters or fewer"),
    subtype: optionalText(50),
    description: optionalText(100),
    size_description: optionalText(50),
    size_description_2: optionalText(50),
    size_imperial: optionalNumber,
    size_metric: optionalNumber,
    unit_type: z.enum(["solid", "liquid"]).default("solid"),
    density: optionalNumber.default(1.0),
    servings: z.coerce.number().gt(0, "Servings must be greater than 0"),
    nutrition_id: z.number().optional(),
    nutrition: nutritionSchema,
    price: optionalNumber,
    price_per_serving: z.coerce.number().optional().default(0),
    price_per_oz: z.coerce.number().optional().default(0),
    price_per_calorie: z.coerce.number().optional().default(0),
    starter_food: z.boolean().optional().default(false),
    price_date: z
        .string()
        .nullish()
        .transform((value) => value ?? "")
        .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Invalid date format"),
    shelf_life: optionalText(150),
});

const newFoodSchema = foodSchema.refine(
    (food) => food.nutrition.serving_size_description.trim().length > 0,
    {
        message: "Add at least one serving size",
        path: ["nutrition", "serving_size_description"],
    },
);

type FoodFormInput = z.input<typeof foodSchema>;
type FoodFormValues = z.output<typeof foodSchema>;

// Conversion factors to grams (for solid units) or milliliters (for liquid units).
// Mirrors the backend FoodServing.compute_serving_weight_g() logic.
const SOLID_TO_G: Record<string, number> = {
    g: 1.0, gram: 1.0, grams: 1.0,
    oz: 28.3495, ounce: 28.3495, ounces: 28.3495,
    kg: 1000.0, kilogram: 1000.0, kilograms: 1000.0,
    lb: 453.592, pound: 453.592, pounds: 453.592,
    mg: 0.001, milligram: 0.001, milligrams: 0.001,
};

type NewServingUnitOption = {
    value: string;
    label: string;
    // Fixed weight/volume nature for this unit; null means the user can
    // toggle between solid and liquid (cup, tbsp, tsp, household).
    fixedKind: "solid" | "liquid" | null;
    isHousehold?: boolean;
    defaultAmount: number;
};

const NEW_SERVING_UNITS: NewServingUnitOption[] = [
    { value: "g", label: "g", fixedKind: "solid", defaultAmount: 100 },
    { value: "oz", label: "oz", fixedKind: "solid", defaultAmount: 1 },
    { value: "kg", label: "kg", fixedKind: "solid", defaultAmount: 1 },
    { value: "lb", label: "lb", fixedKind: "solid", defaultAmount: 1 },
    { value: "mg", label: "mg", fixedKind: "solid", defaultAmount: 100 },
    { value: "ml", label: "ml", fixedKind: "liquid", defaultAmount: 100 },
    { value: "fl oz", label: "fl oz", fixedKind: "liquid", defaultAmount: 1 },
    { value: "cup", label: "cup", fixedKind: null, defaultAmount: 1 },
    { value: "tbsp", label: "tbsp", fixedKind: null, defaultAmount: 1 },
    { value: "tsp", label: "tsp", fixedKind: null, defaultAmount: 1 },
    { value: "household", label: "Household", fixedKind: null, isHousehold: true, defaultAmount: 1 },
];

const LIQUID_TO_ML: Record<string, number> = {
    ml: 1.0, milliliter: 1.0, milliliters: 1.0,
    l: 1000.0, liter: 1000.0, liters: 1000.0,
    "fl oz": 29.5735, "fluid ounce": 29.5735, "fluid ounces": 29.5735,
    cup: 236.588, cups: 236.588,
    tbsp: 14.7868, tablespoon: 14.7868, tablespoons: 14.7868,
    tsp: 4.92892, teaspoon: 4.92892, teaspoons: 4.92892,
    pint: 473.176, pints: 473.176,
    quart: 946.353, quarts: 946.353,
    gallon: 3785.41, gallons: 3785.41,
};

// Weight for a unit with a fixed conversion factor; returns null for custom
// (household) names or missing density, since those need a directly-entered value.
const computeServingWeightG = (
    kind: "solid" | "liquid",
    value: number,
    unit: string,
    density: number | null,
): number | null => {
    if (kind === "solid") {
        const factor = SOLID_TO_G[unit.toLowerCase()];
        return factor == null ? null : value * factor;
    }
    const factor = LIQUID_TO_ML[unit.toLowerCase()];
    if (factor == null || density == null) return null;
    return value * factor * density;
};

const round1 = (v: number): number => Math.round(v * 10) / 10;
const round2 = (v: number): number => Math.round(v * 100) / 100;

// Scale a base nutrition record to a new serving size.
const scaleNutrition = (
    base: INutritionAlternative["nutrition"],
    scale: number,
    servingSizeMetric: number,
    servingSizeImperial: number,
    description: string,
): INutritionAlternative["nutrition"] => ({
    serving_size_description: description,
    serving_size_imperial: servingSizeImperial,
    serving_size_metric: servingSizeMetric,
    calories: round2(base.calories * scale),
    total_fat_g: round2(base.total_fat_g * scale),
    saturated_fat_g: round2(base.saturated_fat_g * scale),
    trans_fat_g: round2(base.trans_fat_g * scale),
    cholesterol_mg: round2(base.cholesterol_mg * scale),
    sodium_mg: round2(base.sodium_mg * scale),
    total_carbs_g: round2(base.total_carbs_g * scale),
    fiber_g: round2(base.fiber_g * scale),
    total_sugar_g: round2(base.total_sugar_g * scale),
    added_sugar_g: round2(base.added_sugar_g * scale),
    protein_g: round2(base.protein_g * scale),
    vitamin_d_mcg: round2(base.vitamin_d_mcg * scale),
    calcium_mg: round2(base.calcium_mg * scale),
    iron_mg: round1(base.iron_mg * scale),
    potassium_mg: round2(base.potassium_mg * scale),
});


function FoodForm() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { foods, addFood, updateFood, canWrite, isAdmin } = useData();
    const { showToast } = useToast();

    const { id } = useParams();
    const isEditMode = Boolean(id)
    const food = isEditMode ? foods.find(f => f.id === Number(id)) : null;
    const {
        register,
        handleSubmit,
        control,
        setValue,
        getValues,
        formState: { errors },
    } = useForm<FoodFormInput, unknown, FoodFormValues>({
        mode: "onBlur",
        reValidateMode: "onChange",
        resolver: zodResolver(isEditMode ? foodSchema : newFoodSchema),
        defaultValues: (food || new Food()) as FoodFormInput,
    });


    useEffect(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }, []);

    const unitType = useWatch({ control, name: "unit_type" });
    const sizeImperial = useWatch({ control, name: "size_imperial" });
    const sizeMetric = useWatch({ control, name: "size_metric" });
    // Default to 1 (matching the backend's density default) so a blank/invalid
    // density doesn't silently fall back to solid math and misread ml as grams.
    const foodDensity = Number(useWatch({ control, name: "density" })) || 1;

    // Convert a stored serving weight (grams) to the metric/imperial values for
    // the given serving kind: g/oz for solid, ml/fl oz for liquid. The kind is
    // per-serving, not the food-level unit_type toggle (which only labels the
    // total food size fields).
    const weightGToServingSize = (weightG: number, kind: "solid" | "liquid"): { metric: number; imperial: number } => {
        if (kind === "liquid") {
            const volumeMl = weightG / foodDensity;
            return { metric: round2(volumeMl), imperial: round2(volumeMl / 29.5735) };
        }
        return { metric: round2(weightG), imperial: round2(weightG / 28.3495) };
    };

    // Inverse of weightGToServingSize: recover the serving weight (grams) from
    // a stored metric value, so nutrient scaling always happens by weight.
    const servingSizeMetricToWeightG = (metricValue: number, kind: "solid" | "liquid"): number =>
        kind === "liquid" ? metricValue * foodDensity : metricValue;

    // A field is "empty" when it's null, undefined, an empty string, or NaN
    // (react-hook-form coerces an empty number input to NaN via valueAsNumber).
    const hasValue = (v: unknown): boolean =>
        v !== null && v !== undefined && v !== "" && !(typeof v === "number" && Number.isNaN(v));

    // ── Serving view dropdown state ──
    // The backend's nutrition_alternatives list includes the primary serving
    // (marked is_primary). Filter it out here so localAlternatives only holds
    // the non-primary alternatives. The primary is tracked separately via
    // primaryNutrition and rendered as a view when editing an existing food.
    const [localAlternatives, setLocalAlternatives] = useState<INutritionAlternative[]>(
        (food?.nutrition_alternatives ?? []).filter(alt => !alt.is_primary)
    );

    // Track the primary serving's nutrition so new alternatives can be scaled
    // from it regardless of which serving view is currently selected.
    // Stored in state (not a ref) so it can be read safely during render.
    const [primaryNutrition, setPrimaryNutrition] = useState<INutritionAlternative["nutrition"]>(
        { ...((food?.nutrition || getValues("nutrition")) as INutritionAlternative["nutrition"]) }
    );

    // Track the primary serving's own identity (value/unit/kind), separate from
    // the food-level unit_type toggle, so it can survive a different
    // alternative being promoted to primary via handleDeleteServing.
    const originalPrimaryAlt = (food?.nutrition_alternatives ?? []).find(alt => alt.is_primary);
    const [primaryMeta, setPrimaryMeta] = useState<Pick<INutritionAlternative, "id" | "serving_value" | "serving_unit" | "serving_unit_kind">>({
        id: originalPrimaryAlt?.id,
        serving_value: originalPrimaryAlt?.serving_value ?? 1,
        serving_unit: originalPrimaryAlt?.serving_unit ?? "",
        serving_unit_kind: originalPrimaryAlt?.serving_unit_kind ?? getValues("unit_type") ?? "solid",
    });

    const buildServingViews = () => {
        // The primary view always reflects the true primary serving, not the
        // live form values (which get overwritten when switching to an
        // alternative view).
        const primary = primaryNutrition;
        const views = isEditMode
            ? [{ key: "primary", label: primary?.serving_size_description || "Primary", nutrition: primary, isPrimary: true }]
            : [];
        localAlternatives.forEach((alt, i) => {
            views.push({
                key: `alt-${i}`,
                label: alt.nutrition?.serving_size_description || `${alt.serving_value} ${alt.serving_unit}`,
                nutrition: alt.nutrition,
                isPrimary: false,
            });
        });
        return views;
    };

    const [selectedKey, setSelectedKey] = useState(isEditMode ? "primary" : "");

    const servingViews = buildServingViews();

    // The unit kind (solid/liquid) of whichever serving is currently being
    // viewed/edited - independent of the food-level unit_type toggle.
    const currentServingUnitKind: "solid" | "liquid" = selectedKey === "primary" || selectedKey === ""
        ? primaryMeta.serving_unit_kind
        : localAlternatives[Number(selectedKey.replace("alt-", ""))]?.serving_unit_kind ?? "solid";

    // Write a nutrition record's values into the live form fields.
    const applyServingToForm = (nutrition: INutritionAlternative["nutrition"]) => {
        setValue("nutrition.serving_size_description", nutrition.serving_size_description);
        setValue("nutrition.serving_size_imperial", nutrition.serving_size_imperial);
        setValue("nutrition.serving_size_metric", nutrition.serving_size_metric);
        setValue("nutrition.calories", nutrition.calories);
        setValue("nutrition.total_fat_g", nutrition.total_fat_g);
        setValue("nutrition.saturated_fat_g", nutrition.saturated_fat_g);
        setValue("nutrition.trans_fat_g", nutrition.trans_fat_g);
        setValue("nutrition.cholesterol_mg", nutrition.cholesterol_mg);
        setValue("nutrition.sodium_mg", nutrition.sodium_mg);
        setValue("nutrition.total_carbs_g", nutrition.total_carbs_g);
        setValue("nutrition.fiber_g", nutrition.fiber_g);
        setValue("nutrition.total_sugar_g", nutrition.total_sugar_g);
        setValue("nutrition.added_sugar_g", nutrition.added_sugar_g);
        setValue("nutrition.protein_g", nutrition.protein_g);
        setValue("nutrition.vitamin_d_mcg", nutrition.vitamin_d_mcg);
        setValue("nutrition.calcium_mg", nutrition.calcium_mg);
        setValue("nutrition.iron_mg", nutrition.iron_mg);
        setValue("nutrition.potassium_mg", nutrition.potassium_mg);
    };

    // Persist the currently-displayed view's live form edits back into its
    // backing state (primaryNutrition or the corresponding localAlternatives
    // entry) before the form gets overwritten with a different view's data -
    // otherwise unsaved edits to whichever serving is on screen are lost.
    const commitOutgoingView = () => {
        const current = { ...(getValues("nutrition") as INutritionAlternative["nutrition"]) };
        if (selectedKey === "primary" || selectedKey === "") {
            setPrimaryNutrition(current);
        } else {
            const idx = Number(selectedKey.replace("alt-", ""));
            setLocalAlternatives(prev => prev.map((alt, i) => i === idx ? { ...alt, nutrition: current } : alt));
        }
    };

    const onSelectView = (key: string) => {
        if (key === selectedKey) return;
        commitOutgoingView();
        setSelectedKey(key);
        const view = servingViews.find(v => v.key === key);
        if (!view?.nutrition) return;
        applyServingToForm({ ...view.nutrition });
    };

    const [isAddingNew, setIsAddingNew] = useState(false);
    const [newValue, setNewValue] = useState(100);
    const [newUnit, setNewUnit] = useState("g");
    const selectedUnitOption = NEW_SERVING_UNITS.find(unit => unit.value === newUnit);
    const isHouseholdUnit = selectedUnitOption?.isHousehold ?? false;
    const isUnitTypeLocked = selectedUnitOption?.fixedKind != null;
    const isValidNewServing = Number.isFinite(newValue) && newValue > 0;
    const [newUnitType, setNewUnitType] = useState<"solid" | "liquid">("solid");
    const effectiveUnitType: "solid" | "liquid" = selectedUnitOption?.fixedKind ?? newUnitType;
    const [newHhName, setNewHhName] = useState("");
    // Manual weight, used when the unit's weight can't be computed from a fixed
    // conversion factor: household (solid), or cup/tbsp/tsp toggled to solid.
    // Tracked in both units (like size_imperial/size_metric on the main form)
    // so the oz and g fields stay in sync with each other.
    const [newManualWeightOz, setNewManualWeightOz] = useState<number|null>(null);
    const [newManualWeightG, setNewManualWeightG] = useState<number|null>(null);
    // Manual volume, used only for household toggled to liquid (no fixed name to convert).
    const [newHhVolumeFlOz, setNewHhVolumeFlOz] = useState<number|null>(null);
    const [newHhVolumeMl, setNewHhVolumeMl] = useState<number|null>(null);
    const [newLiquidDensity, setNewLiquidDensity] = useState<number|null>(1);

    // Mirrors the size_imperial/size_metric onChange pairing on the main form:
    // oz → g (28.3495 g/oz), updating the other unit's field to match.
    const handleManualWeightOzChange = (raw: string) => {
        if (raw === "") {
            setNewManualWeightOz(null);
            setNewManualWeightG(null);
            return;
        }
        const oz = Number(raw);
        setNewManualWeightOz(oz);
        if (!Number.isNaN(oz)) {
            setNewManualWeightG(Math.round(oz * 28.3495));
        }
    };

    const handleManualWeightGChange = (raw: string) => {
        if (raw === "") {
            setNewManualWeightG(null);
            setNewManualWeightOz(null);
            return;
        }
        const g = Number(raw);
        setNewManualWeightG(g);
        if (!Number.isNaN(g)) {
            setNewManualWeightOz(parseFloat((g / 28.3495).toFixed(2)));
        }
    };

    // Mirrors the size_imperial/size_metric onChange pairing: fl oz → ml (29.5735 ml/fl oz).
    const handleHhVolumeFlOzChange = (raw: string) => {
        if (raw === "") {
            setNewHhVolumeFlOz(null);
            setNewHhVolumeMl(null);
            return;
        }
        const flOz = Number(raw);
        setNewHhVolumeFlOz(flOz);
        if (!Number.isNaN(flOz)) {
            setNewHhVolumeMl(Math.round(flOz * 29.5735));
        }
    };

    const handleHhVolumeMlChange = (raw: string) => {
        if (raw === "") {
            setNewHhVolumeMl(null);
            setNewHhVolumeFlOz(null);
            return;
        }
        const ml = Number(raw);
        setNewHhVolumeMl(ml);
        if (!Number.isNaN(ml)) {
            setNewHhVolumeFlOz(parseFloat((ml / 29.5735).toFixed(2)));
        }
    };

    const handleAddServing = () => {
        // Persist whatever view is currently on screen (the primary/base or an
        // alternative) before it gets replaced by the new serving's view.
        commitOutgoingView();
        // The primary is always the scaling base, regardless of which view
        // is currently displayed - use the live form values if we're viewing
        // the primary, otherwise the already-committed primaryNutrition state.
        const primary = selectedKey === "primary" || selectedKey === ""
            ? { ...(getValues("nutrition") as INutritionAlternative["nutrition"]) }
            : { ...primaryNutrition };

        const density = effectiveUnitType === "liquid" ? newLiquidDensity : null;
        // When the user directly entered paired oz/g or fl oz/ml values, use
        // those exact values for the serving size fields instead of
        // re-deriving them from newWeightG - otherwise the intermediate
        // rounding of newWeightG causes the redisplayed value to drift from
        // what the user actually typed (e.g. 6 fl oz becoming 5.99 fl oz).
        let newWeightG: number | null;
        let directImperial: number | null = null;
        let directMetric: number | null = null;
        if (isHouseholdUnit) {
            if (effectiveUnitType === "solid") {
                newWeightG = newManualWeightG;
                directImperial = newManualWeightOz;
                directMetric = newManualWeightG;
            } else {
                newWeightG = newHhVolumeMl != null && density != null ? newHhVolumeMl * density : null;
                directImperial = newHhVolumeFlOz;
                directMetric = newHhVolumeMl;
            }
        } else if (effectiveUnitType === "solid" && !["g", "oz", "kg", "lb", "mg"].includes(newUnit)) {
            // cup/tbsp/tsp toggled to solid have no fixed weight conversion.
            newWeightG = newManualWeightG;
            directImperial = newManualWeightOz;
            directMetric = newManualWeightG;
        } else if (effectiveUnitType === "liquid" && newUnit === "fl oz" && density != null) {
            newWeightG = newValue * density * 28.3495;
        } else {
            newWeightG = computeServingWeightG(effectiveUnitType, newValue, newUnit, density);
        }
        const primaryWeightG = servingSizeMetricToWeightG(primary?.serving_size_metric ?? 0, primaryMeta.serving_unit_kind);

        // The label reflects the user's new serving selections.
        const description = isHouseholdUnit
            ? `${newValue} ${newHhName || newUnit}`
            : `${newValue} ${newUnit}`;

        let nutrition: INutritionAlternative["nutrition"];
        if (newWeightG != null) {
            const { metric, imperial } = directMetric != null && directImperial != null
                ? { metric: directMetric, imperial: directImperial }
                : weightGToServingSize(newWeightG, effectiveUnitType);
            // A known serving weight determines its size even when the primary
            // has no weight yet. Only scale nutrients when a base weight exists.
            nutrition = primaryWeightG > 0
                ? scaleNutrition(primary, newWeightG / primaryWeightG, metric, imperial, description)
                : {
                    ...primary,
                    serving_size_description: description,
                    serving_size_metric: metric,
                    serving_size_imperial: imperial,
                };
        } else {
            // Fallback: copy the primary nutrition with the new description.
            nutrition = { ...primary, serving_size_description: description };
        }

        const newAlt: INutritionAlternative = {
            ordinal: localAlternatives.length,
            serving_value: newValue,
            serving_unit: isHouseholdUnit ? (newHhName || newUnit) : newUnit,
            serving_unit_kind: effectiveUnitType,
            is_primary: false,
            nutrition,
        };
        setLocalAlternatives(prev => [...prev, newAlt]);
        setSelectedKey(`alt-${localAlternatives.length}`);
        applyServingToForm({ ...nutrition });
        setIsAddingNew(false);
        // Reset the add form
        setNewValue(100);
        setNewUnit("g");
        setNewUnitType("solid");
        setNewHhName("");
        setNewManualWeightOz(null);
        setNewManualWeightG(null);
        setNewHhVolumeFlOz(null);
        setNewHhVolumeMl(null);
        setNewLiquidDensity(1);
    };

    const handleDeleteServing = () => {
        if (servingViews.length <= 1) return;

        if (selectedKey === "primary") {
            // Promote the first alternative to primary when the original
            // primary serving is deleted. The promoted serving is removed
            // from the alternatives list so it is not duplicated.
            const promotedAlt = localAlternatives[0];
            if (!promotedAlt) return;

            const nextPrimary = { ...promotedAlt.nutrition };
            setPrimaryNutrition(nextPrimary);
            setPrimaryMeta({
                id: promotedAlt.id,
                serving_value: promotedAlt.serving_value,
                serving_unit: promotedAlt.serving_unit,
                serving_unit_kind: promotedAlt.serving_unit_kind,
            });
            setLocalAlternatives(prev => prev.slice(1));
            setSelectedKey("primary");
            applyServingToForm(nextPrimary);
            return;
        }

        const idx = Number(selectedKey.replace("alt-", ""));
        const remainingAlternatives = localAlternatives.filter((_, i) => i !== idx);
        setLocalAlternatives(remainingAlternatives);
        if (isEditMode) {
            setSelectedKey("primary");
            applyServingToForm({ ...primaryNutrition });
        } else if (remainingAlternatives.length > 0) {
            setSelectedKey("alt-0");
            applyServingToForm({ ...remainingAlternatives[0].nutrition });
        } else {
            setSelectedKey("");
            applyServingToForm({ ...primaryNutrition });
        }
    };

    const onSubmit = async (data: FoodFormValues) => {
        if (!canWrite) {
            showToast("Your account is read-only.", 'error')
            return
        }

        // The form's nutrition fields reflect whatever serving view is currently
        // selected. The currently selected serving becomes the PRIMARY serving
        // on save; all other servings become non-primary alternatives.
        // primaryMeta (state) already holds the original primary's identity,
        // kept in sync with promotions via handleDeleteServing.

        // The live form fields always reflect the currently selected serving.
        const selectedNutrition = { ...(data.nutrition as INutritionAlternative["nutrition"]) };

        let primaryAlt: INutritionAlternative;
        let otherAlts: INutritionAlternative[];

        if (selectedKey === "primary") {
            // The primary view is selected: it stays primary with the edited values.
            primaryAlt = { ...primaryMeta, ordinal: 0, is_primary: true, nutrition: selectedNutrition };
            otherAlts = localAlternatives.map((alt, i) => ({ ...alt, ordinal: i + 1, is_primary: false }));
        } else {
            // An alternative view is selected: it becomes the new primary.
            const idx = Number(selectedKey.replace("alt-", ""));
            const selectedAlt = localAlternatives[idx];
            primaryAlt = {
                id: selectedAlt?.id,
                serving_value: selectedAlt?.serving_value ?? 1,
                serving_unit: selectedAlt?.serving_unit ?? selectedNutrition.serving_size_description,
                serving_unit_kind: selectedAlt?.serving_unit_kind ?? "solid",
                ordinal: 0,
                is_primary: true,
                nutrition: selectedNutrition,
            };
            // When editing, demote the old primary before the remaining
            // alternatives; a new food has no previous primary to retain.
            otherAlts = [
                ...(isEditMode ? [{ ...primaryMeta, ordinal: 1, is_primary: false, nutrition: { ...primaryNutrition } }] : []),
                ...localAlternatives
                    .filter((_, i) => i !== idx)
                    .map((alt, i) => ({ ...alt, ordinal: i + (isEditMode ? 2 : 1), is_primary: false })),
            ];
        }

        const payload = {
            ...data,
            nutrition: primaryAlt.nutrition,
            size_description_2: data.size_description_2 && data.size_description_2.trim().length > 0
                ? data.size_description_2
                : null,
            starter_food: isAdmin ? Boolean(data.starter_food) : false,
            nutrition_alternatives: [primaryAlt, ...otherAlts],
        };

        if (isEditMode)
            await updateFood(payload as IFood);
        else
            await addFood(payload as IFood);
        
        const returnPath = searchParams.get("returnTo") || "/foods"
        navigate(returnPath)
    }

    const handleCancel = (e: { preventDefault: () => void; }) => {
        e.preventDefault();
        const returnPath = searchParams.get("returnTo") || "/foods"
        navigate(returnPath)
    }

    return (
        <Box
            sx={{
                minHeight: '100vh',
                background: 'linear-gradient(135deg, #e3f2fd 0%, #fce4ec 100%)',
                py: { xs: 3, sm: 5 },
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
            }}
        >
            <TitleCard title={isEditMode ? 'Edit Food' : 'Add Food'} subtitle="Enter food and nutrition details" />
            <Paper elevation={3} sx={{ maxWidth: 1200, width: '95%', p: 4 }}>
            <form onSubmit={handleSubmit(onSubmit)} autoComplete="off" noValidate>
                {!canWrite ? (
                    <Alert severity="info" sx={{ mb: 2 }}>
                        This account is read-only. Saving changes is disabled.
                    </Alert>
                ) : null}
                <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, gap: 3, alignItems: 'flex-start' }}>
                <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
                <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6 }}>
                        <Controller
                            name="group"
                            control={control}
                            render={({ field }) => (
                                <TextField
                                    select
                                    label="Food Group"
                                    id="food-group"
                                    value={field.value ?? ""}
                                    onChange={field.onChange}
                                    onBlur={field.onBlur}
                                    inputRef={field.ref}
                                    error={!!errors.group}
                                    helperText={errors.group?.message}
                                    fullWidth
                                    required
                                >
                                    {foodGroups.map(option => (
                                        <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
                                    ))}
                                </TextField>
                            )}
                        />
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                        <TextField
                            label="Name"
                            id="name"
                            {...register("name")}
                            error={!!errors.name}
                            helperText={errors.name?.message}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                            required
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                        <TextField
                            label="Subtype"
                            id="subtype"
                            {...register("subtype")}
                            error={!!errors.subtype}
                            helperText={errors.subtype?.message}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                        <TextField
                            label="Brand"
                            id="brand"
                            {...register("brand")}
                            error={!!errors.brand}
                            helperText={errors.brand?.message}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                            required
                        />
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                        <TextField
                            label="Description"
                            id="description"
                            {...register("description")}
                            error={!!errors.description}
                            helperText={errors.description?.message}
                            inputProps={{ maxLength: 100 }}
                            fullWidth
                            multiline
                            minRows={2}
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                        <TextField
                            label="Size Description"
                            id="size_description"
                            {...register("size_description")}
                            error={!!errors.size_description}
                            helperText={errors.size_description?.message}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                        <TextField
                            label="Size Description 2"
                            id="size_description_2"
                            {...register("size_description_2")}
                            error={!!errors.size_description_2}
                            helperText={errors.size_description_2?.message}
                            inputProps={{ maxLength: 50 }}
                            fullWidth
                        />
                    </Grid>
                    <Grid size={{ xs: 6, sm: 3 }}>
                            <TextField
                                label="Servings"
                                id="servings"
                                type="number"
                                {...register("servings", { valueAsNumber: true })}
                                error={!!errors.servings}
                                helperText={errors.servings?.message}
                                inputProps={{ min: 0, step: 1 }}
                                fullWidth
                                required
                            />
                    </Grid>
                    <Grid size={{ xs: 6, sm: 3 }}>
                        <Controller
                            name="unit_type"
                            control={control}
                            render={({ field }) => (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pt: 1 }}>
                                    <Typography variant="body2" sx={{ color: field.value === "liquid" ? 'text.disabled' : 'text.primary', fontWeight: field.value === "liquid" ? 400 : 600 }}>
                                        Solid
                                    </Typography>
                                    <Switch
                                        checked={field.value === "liquid"}
                                        onChange={(_, checked) => field.onChange(checked ? "liquid" : "solid")}
                                        inputRef={field.ref}
                                    />
                                    <Typography variant="body2" sx={{ color: field.value === "liquid" ? 'text.primary' : 'text.disabled', fontWeight: field.value === "liquid" ? 600 : 400 }}>
                                        Liquid
                                    </Typography>
                                </Box>
                            )}
                        />
                    </Grid>
                    <Grid size={{ xs: 6, sm: 3 }}>
                        <TextField
                            label={unitType === "liquid" ? "Volume (fl oz)" : "Weight (oz)"}
                            id="size_imperial"
                            type="number"
                            {...register("size_imperial", {
                                valueAsNumber: true,
                                onChange: (event) => {
                                    const raw = event.target.value;
                                    if (raw === "") {
                                        setValue('size_metric', undefined as unknown as number, { shouldValidate: true });
                                        return;
                                    }
                                    const nextImperial = Number(raw);
                                    if (!Number.isNaN(nextImperial)) {
                                        // Solid: oz → g (28.3495 g/oz). Liquid: fl oz → ml (29.5735 ml/fl oz).
                                        const factor = unitType === "liquid" ? 29.5735 : 28.3495;
                                        setValue('size_metric', Math.round(nextImperial * factor), { shouldValidate: true });
                                    }
                                },
                            })}
                            error={!!errors.size_imperial}
                            helperText={errors.size_imperial?.message}
                            inputProps={{ min: 0, step: 0.01 }}
                            InputLabelProps={{ shrink: hasValue(sizeImperial) }}
                            fullWidth
                        />
                    </Grid>
                    <Grid size={{ xs: 6, sm: 3 }}>
                            <TextField
                                label={unitType === "liquid" ? "Volume (ml)" : "Weight (g)"}
                                id="size_metric"
                                type="number"
                                {...register("size_metric", {
                                    valueAsNumber: true,
                                    onChange: (event) => {
                                        const raw = event.target.value;
                                        if (raw === "") {
                                            setValue('size_imperial', undefined as unknown as number, { shouldValidate: true });
                                            return;
                                        }
                                        const nextMetric = Number(raw);
                                        if (!Number.isNaN(nextMetric)) {
                                            // Solid: g → oz (28.3495 g/oz). Liquid: ml → fl oz (29.5735 ml/fl oz).
                                            const factor = unitType === "liquid" ? 29.5735 : 28.3495;
                                            setValue('size_imperial', parseFloat((nextMetric / factor).toFixed(2)), { shouldValidate: true });
                                        }
                                    },
                                })}
                                error={!!errors.size_metric}
                                helperText={errors.size_metric?.message}
                                inputProps={{ min: 0, step: 1 }}
                                InputLabelProps={{ shrink: hasValue(sizeMetric) }}
                                fullWidth
                            />
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                        <TextField
                            label="Shelf Life"
                            id="shelf_life"
                            {...register("shelf_life")}
                            error={!!errors.shelf_life}
                            helperText={errors.shelf_life?.message}
                            inputProps={{ maxLength: 150 }}
                            fullWidth
                            multiline
                            minRows={2}
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 3 }}>
                        <TextField
                            label="Price ($)"
                            id="price"
                            type="number"
                            {...register("price", { valueAsNumber: true })}
                            error={!!errors.price}
                            helperText={errors.price?.message}
                            inputProps={{ min: 0, step: 0.01 }}
                            fullWidth
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6 }}>
                        <TextField
                            label="Price Date"
                            id="price_date"
                            type="date"
                            {...register("price_date")}
                            error={!!errors.price_date}
                            helperText={errors.price_date?.message}
                            InputLabelProps={{ shrink: true }}
                            fullWidth
                        />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 3 }} />

                    {isAdmin ? (
                        <Grid size={{ xs: 12 }}>
                            <Controller
                                name="starter_food"
                                control={control}
                                render={({ field }) => (
                                    <FormControlLabel
                                        control={
                                            <Checkbox
                                                checked={Boolean(field.value)}
                                                onChange={(event) => field.onChange(event.target.checked)}
                                            />
                                        }
                                        label="Starter food (included in new-user seed set)"
                                    />
                                )}
                            />
                        </Grid>
                    ) : null}

                    <Grid size={{ xs: 12 }}>
                        <Divider sx={{ my: 1.5 }} />
                    </Grid>
                    <Grid size={{ xs: 12 }} sx={{ display: 'flex', justifyContent: 'center', gap: 2 }}>
                        <Button
                            type="submit"
                            variant="contained"
                            color="primary"
                            disabled={!canWrite}
                        >
                            Save
                        </Button>
                        <Button variant="outlined" color="secondary" onClick={handleCancel}>
                            Cancel
                        </Button>
                    </Grid>
                </Grid>
                </Box>

                {/* ── NUTRITION FACTS PANEL ── */}
                <Box
                    sx={{
                        width: { xs: '100%', md: 380 },
                        boxSizing: 'border-box',
                        bgcolor: '#fff',
                        color: '#222',
                        border: '2px solid #222',
                        borderRadius: 2,
                        p: 2,
                        boxShadow: 2,
                        fontFamily: 'Arial Narrow, Arial, sans-serif',
                        '& .MuiInputLabel-root': { fontSize: '0.72rem' },
                        '& .MuiInputBase-input': { fontSize: '0.72rem', py: 0.35 },
                        '& .MuiFormHelperText-root': { fontSize: '0.62rem', lineHeight: 1.1, mt: 0.25 },
                        '& .nutrition-input-rows .MuiTypography-root': { fontSize: '0.78rem', lineHeight: 1.1 },
                    }}
                >
                    <Typography variant="h5" sx={{ fontWeight: 900, letterSpacing: 1, mb: 1 }}>
                        Nutrition Facts
                    </Typography>
                    <Divider sx={{ borderBottomWidth: 4, mb: 1 }} />

                    {/* ── Serving View Selector ── */}
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                        <FormControl
                            size="small"
                            fullWidth
                            required={!isEditMode}
                            error={!!errors.nutrition?.serving_size_description}
                            sx={{ mt: 0.5 }}
                        >
                            <InputLabel id="serving-select-label" shrink>Serving Size</InputLabel>
                            <Select
                                labelId="serving-select-label"
                                label="Serving Size"
                                value={selectedKey}
                                displayEmpty
                                renderValue={(key) => key === ""
                                    ? <em>Add a serving size</em>
                                    : servingViews.find(view => view.key === key)?.label ?? ""}
                                onChange={(e) => onSelectView(e.target.value)}
                            >
                                {servingViews.map(v => (
                                    <MenuItem key={v.key} value={v.key}>{v.label}</MenuItem>
                                ))}
                            </Select>
                            <FormHelperText>{errors.nutrition?.serving_size_description?.message}</FormHelperText>
                        </FormControl>
                        <IconButton size="small" color="primary" onClick={() => setIsAddingNew(true)}>
                            <AddCircleOutlineIcon fontSize="small" />
                        </IconButton>
                        {servingViews.length > 1 && (
                            <IconButton size="small" color="error" onClick={handleDeleteServing}>
                                <RemoveCircleOutlineIcon fontSize="small" />
                            </IconButton>
                        )}
                    </Box>

                    {/* ── Add New Serving Size (inline form) ── */}
                    {isAddingNew && (
                        <Box sx={{ bgcolor: '#f5f5f5', border: '1px solid #d5d5d5', borderRadius: 1, p: 1, pt: 0.5, mb: 1 }}>
                            <Typography variant="caption" sx={{ display: 'block', fontWeight: 600, lineHeight: 1.2, mb: 1.5 }}>New Serving Size</Typography>
                            <Grid container spacing={0.5}>
                                <Grid size={{ xs: 4 }}>
                                    <TextField
                                        select
                                        label="Unit"
                                        InputLabelProps={{ shrink: true }}
                                        size="small"
                                        value={newUnit}
                                        onChange={e => {
                                            const nextUnit = e.target.value;
                                            const previousOption = NEW_SERVING_UNITS.find(unit => unit.value === newUnit);
                                            const nextOption = NEW_SERVING_UNITS.find(unit => unit.value === nextUnit);
                                            setNewUnit(nextUnit);
                                            if (nextOption?.fixedKind) {
                                                setNewUnitType(nextOption.fixedKind);
                                            }
                                            if (newValue === (previousOption?.defaultAmount ?? 1)) {
                                                setNewValue(nextOption?.defaultAmount ?? 1);
                                            }
                                        }}
                                        fullWidth
                                        sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                    >
                                        {NEW_SERVING_UNITS.map(unit => (
                                            <MenuItem key={unit.value} value={unit.value}>{unit.label}</MenuItem>
                                        ))}
                                    </TextField>
                                </Grid>
                                <Grid size={{ xs: 3 }}>
                                    <TextField
                                        label="Amount"
                                        InputLabelProps={{ shrink: true }}
                                        type="number"
                                        size="small"
                                        value={newValue}
                                        onChange={e => setNewValue(Number(e.target.value))}
                                        inputProps={{ min: 0, step: 0.01 }}
                                        fullWidth
                                        sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                    />
                                </Grid>
                                {isHouseholdUnit && (
                                    <Grid size={{ xs: 5 }}>
                                        <TextField
                                            label="Name"
                                            InputLabelProps={{ shrink: true }}
                                            size="small"
                                            value={newHhName}
                                            onChange={e => setNewHhName(e.target.value)}
                                            inputProps={{ maxLength: 30 }}
                                            fullWidth
                                            sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                        />
                                    </Grid>
                                )}
                                {!isUnitTypeLocked && (
                                    <Grid size={{ xs: 12 }} sx={{ mt: 0.5 }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                            <Typography variant="caption" sx={{ color: newUnitType === "liquid" ? 'text.disabled' : 'text.primary', fontWeight: newUnitType === "liquid" ? 400 : 600 }}>
                                                Solid
                                            </Typography>
                                            <Switch
                                                size="small"
                                                checked={newUnitType === "liquid"}
                                                onChange={(_, checked) => setNewUnitType(checked ? "liquid" : "solid")}
                                            />
                                            <Typography variant="caption" sx={{ color: newUnitType === "liquid" ? 'text.primary' : 'text.disabled', fontWeight: newUnitType === "liquid" ? 600 : 400 }}>
                                                Liquid
                                            </Typography>
                                        </Box>
                                    </Grid>
                                )}
                                {effectiveUnitType === "solid" ? (
                                    (isHouseholdUnit || !["g", "oz", "kg", "lb", "mg"].includes(newUnit)) && (
                                        <>
                                            <Grid size={{ xs: 6 }} sx={{ mt: 1 }}>
                                                <TextField
                                                    label="Weight (oz)"
                                                    InputLabelProps={{ shrink: true }}
                                                    type="number"
                                                    size="small"
                                                    value={newManualWeightOz ?? ""}
                                                    onChange={e => handleManualWeightOzChange(e.target.value)}
                                                    inputProps={{ min: 0, step: 0.01 }}
                                                    fullWidth
                                                    sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                                />
                                            </Grid>
                                            <Grid size={{ xs: 6 }} sx={{ mt: 1 }}>
                                                <TextField
                                                    label="Weight (g)"
                                                    InputLabelProps={{ shrink: true }}
                                                    type="number"
                                                    size="small"
                                                    value={newManualWeightG ?? ""}
                                                    onChange={e => handleManualWeightGChange(e.target.value)}
                                                    helperText="Weight for this serving"
                                                    inputProps={{ min: 0, step: 0.1 }}
                                                    fullWidth
                                                    sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                                />
                                            </Grid>
                                        </>
                                    )
                                ) : (
                                    <>
                                        {isHouseholdUnit && (
                                            <>
                                                <Grid size={{ xs: 6 }} sx={{ mt: 1 }}>
                                                    <TextField
                                                        label="Volume (fl oz)"
                                                        InputLabelProps={{ shrink: true }}
                                                        type="number"
                                                        size="small"
                                                        value={newHhVolumeFlOz ?? ""}
                                                        onChange={e => handleHhVolumeFlOzChange(e.target.value)}
                                                        inputProps={{ min: 0, step: 0.01 }}
                                                        fullWidth
                                                        sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                                    />
                                                </Grid>
                                                <Grid size={{ xs: 6 }} sx={{ mt: 1 }}>
                                                    <TextField
                                                        label="Volume (ml)"
                                                        InputLabelProps={{ shrink: true }}
                                                        type="number"
                                                        size="small"
                                                        value={newHhVolumeMl ?? ""}
                                                        onChange={e => handleHhVolumeMlChange(e.target.value)}
                                                        helperText="Volume for this serving"
                                                        inputProps={{ min: 0, step: 0.1 }}
                                                        fullWidth
                                                        sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                                    />
                                                </Grid>
                                            </>
                                        )}
                                        <Grid size={{ xs: 12 }} sx={{ mt: 1 }}>
                                            <TextField
                                                label={newUnit === "fl oz" ? "Density (oz/fl oz)" : "Density (g/ml)"}
                                                InputLabelProps={{ shrink: true }}
                                                type="number"
                                                size="small"
                                                value={newLiquidDensity ?? ""}
                                                onChange={e => setNewLiquidDensity(e.target.value ? Number(e.target.value) : null)}
                                                helperText={newUnit === "fl oz" ? "Ounces per fluid ounce" : "Grams per milliliter"}
                                                inputProps={{ min: 0, step: 0.01 }}
                                                fullWidth
                                                sx={{ "& .MuiInputBase-root": { height: 40 } }}
                                            />
                                        </Grid>
                                    </>
                                )}
                                <Grid size={{ xs: 12 }} sx={{ display: 'flex', justifyContent: 'flex-start', gap: 1, mt: 0.5 }}>
                                    <Button size="small" variant="contained" onClick={handleAddServing} disabled={!isValidNewServing}>Add</Button>
                                    <Button size="small" onClick={() => setIsAddingNew(false)}>Cancel</Button>
                                </Grid>
                            </Grid>
                        </Box>
                    )}

                    {/* ── Serving Size oz/g ── */}
                    <Box sx={{ display: 'flex', gap: 1, mt: 1.5, mb: 1 }}>
                        <TextField label={currentServingUnitKind === "liquid" ? "Serving Size (fl oz)" : "Serving Size (oz)"} id="serving_size_imperial" type="number"
                            {...register("nutrition.serving_size_imperial", { valueAsNumber: true })}
                            error={!!errors.nutrition?.serving_size_imperial} helperText={errors.nutrition?.serving_size_imperial?.message}
                            inputProps={{ min: 0, step: 0.01, readOnly: true }} size="small" fullWidth
                            sx={{ backgroundColor: '#f5f5f5', '& .MuiInputBase-input': { py: 0.75 } }} />
                        <TextField label={currentServingUnitKind === "liquid" ? "Serving Size (ml)" : "Serving Size (g)"} id="serving_size_metric" type="number"
                            {...register("nutrition.serving_size_metric", { valueAsNumber: true })}
                            error={!!errors.nutrition?.serving_size_metric} helperText={errors.nutrition?.serving_size_metric?.message}
                            inputProps={{ min: 0, step: 0.01, readOnly: true }} size="small" fullWidth
                            sx={{ backgroundColor: '#f5f5f5', '& .MuiInputBase-input': { py: 0.75 } }} />
                    </Box>

                    <Divider sx={{ borderBottomWidth: 2, my: 1 }} />

                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                        <Typography variant="h5" sx={{ fontWeight: 900 }}>Calories</Typography>
                        <TextField id="calories" type="number" {...register("nutrition.calories", { valueAsNumber: true })}
                            error={!!errors.nutrition?.calories} inputProps={{ min: 0, step: 0.01 }} size="small"
                            sx={{ width: 110, '& .MuiInputBase-input': { py: 0.75, fontSize: '1rem', fontWeight: 700 } }} />
                    </Box>

                    <Divider sx={{ borderBottomWidth: 2, my: 1 }} />

                    <Box className="nutrition-input-rows" sx={{ display: 'flex', flexDirection: 'column', gap: 0.45 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Total Fat (g)</Typography>
                            <TextField id="total_fat_g" type="number" {...register("nutrition.total_fat_g", { valueAsNumber: true })} error={!!errors.nutrition?.total_fat_g} inputProps={{ min: 0, step: 0.1 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 2 }}>
                            <Typography>Saturated Fat (g)</Typography>
                            <TextField id="saturated_fat_g" type="number" {...register("nutrition.saturated_fat_g", { valueAsNumber: true })} error={!!errors.nutrition?.saturated_fat_g} inputProps={{ min: 0, step: 0.1 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 2 }}>
                            <Typography>Trans Fat (g)</Typography>
                            <TextField id="trans_fat_g" type="number" {...register("nutrition.trans_fat_g", { valueAsNumber: true })} error={!!errors.nutrition?.trans_fat_g} inputProps={{ min: 0, step: 0.1 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Cholesterol (mg)</Typography>
                            <TextField id="cholesterol_mg" type="number" {...register("nutrition.cholesterol_mg", { valueAsNumber: true })} error={!!errors.nutrition?.cholesterol_mg} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Sodium (mg)</Typography>
                            <TextField id="sodium_mg" type="number" {...register("nutrition.sodium_mg", { valueAsNumber: true })} error={!!errors.nutrition?.sodium_mg} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Total Carbohydrate (g)</Typography>
                            <TextField id="total_carbs_g" type="number" {...register("nutrition.total_carbs_g", { valueAsNumber: true })} error={!!errors.nutrition?.total_carbs_g} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 2 }}>
                            <Typography>Dietary Fiber (g)</Typography>
                            <TextField id="fiber_g" type="number" {...register("nutrition.fiber_g", { valueAsNumber: true })} error={!!errors.nutrition?.fiber_g} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 2 }}>
                            <Typography>Total Sugars (g)</Typography>
                            <TextField id="total_sugar_g" type="number" {...register("nutrition.total_sugar_g", { valueAsNumber: true })} error={!!errors.nutrition?.total_sugar_g} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 2 }}>
                            <Typography>Added Sugars (g)</Typography>
                            <TextField id="added_sugar_g" type="number" {...register("nutrition.added_sugar_g", { valueAsNumber: true })} error={!!errors.nutrition?.added_sugar_g} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Protein (g)</Typography>
                            <TextField id="protein_g" type="number" {...register("nutrition.protein_g", { valueAsNumber: true })} error={!!errors.nutrition?.protein_g} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Vitamin D (mcg)</Typography>
                            <TextField id="vitamin_d_mcg" type="number" {...register("nutrition.vitamin_d_mcg", { valueAsNumber: true })} error={!!errors.nutrition?.vitamin_d_mcg} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Calcium (mg)</Typography>
                            <TextField id="calcium_mg" type="number" {...register("nutrition.calcium_mg", { valueAsNumber: true })} error={!!errors.nutrition?.calcium_mg} inputProps={{ min: 0, step: 0.01 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Iron (mg)</Typography>
                            <TextField id="iron_mg" type="number" {...register("nutrition.iron_mg", { valueAsNumber: true })} error={!!errors.nutrition?.iron_mg} inputProps={{ min: 0, step: 0.1 }} size="small" sx={{ width: 110 }} />
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontWeight: 700 }}>Potassium (mg)</Typography>
                            <TextField id="potassium_mg" type="number" {...register("nutrition.potassium_mg", { valueAsNumber: true })} error={!!errors.nutrition?.potassium_mg} inputProps={{ min: 0, step: 0.1 }} size="small" sx={{ width: 110 }} />
                        </Box>
                    </Box>
                </Box>
                </Box>
            </form>
            </Paper>
        </Box>
    );
}

export default FoodForm;
