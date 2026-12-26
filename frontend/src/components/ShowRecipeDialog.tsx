import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { IFood, IIngredient, INutrition, IRecipe } from "@/contexts/DataProvider";
import { useData } from "@/utils/useData";
import { NutritionLabel } from "./NutritionLabel";
import { generateIngredientSummary } from "../utils/generateIngredientSummary";
import { resolveFoodServingNutrition } from "../utils/servingSizes";

type ShowRecipeDialogProps = {
    open: boolean;
    recipe: IRecipe | undefined;
    onClose: () => void;
};

type IngredientDisplay = IIngredient & { summary: string };

const NUTRITION_FIELDS: Array<Exclude<keyof INutrition, "serving_size_description">> = [
    "calories",
    "total_fat_g",
    "saturated_fat_g",
    "trans_fat_g",
    "cholesterol_mg",
    "sodium_mg",
    "total_carbs_g",
    "fiber_g",
    "total_sugar_g",
    "added_sugar_g",
    "protein_g",
    "vitamin_d_mcg",
    "calcium_mg",
    "iron_mg",
    "potassium_mg",
];

function getIngredientSummary(
    ingredient: IIngredient,
    foods: IFood[],
    recipes: IRecipe[],
): string {
    let food: IFood | undefined;
    let nestedRecipe: IRecipe | undefined;
    let nutrition: INutrition | undefined;

    if (ingredient.food_ingredient_id != null) {
        food = foods.find((item) => item.id === ingredient.food_ingredient_id);
        nutrition = resolveFoodServingNutrition(food, ingredient.food_serving_id);
    } else if (ingredient.recipe_ingredient_id != null) {
        nestedRecipe = recipes.find((item) => item.id === ingredient.recipe_ingredient_id);
        nutrition = nestedRecipe?.nutrition;
    }

    if (!nutrition || (!food && !nestedRecipe)) {
        throw new Error(`Unable to resolve ingredient ${ingredient.id ?? ""}`.trim());
    }

    const summary = generateIngredientSummary(nutrition, food, nestedRecipe, ingredient.servings);
    if (!summary) {
        throw new Error(`Unable to display ingredient ${ingredient.id ?? ""}`.trim());
    }
    return summary;
}

function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Please try again.";
}

export default function ShowRecipeDialog({ open, recipe, onClose }: ShowRecipeDialogProps) {
    const { foods, recipes } = useData();
    const recipeId = recipe?.id;
    const [ingredients, setIngredients] = useState<IngredientDisplay[]>([]);
    const [ingredientsLoading, setIngredientsLoading] = useState(false);
    const [ingredientsError, setIngredientsError] = useState<string | null>(null);
    const [retryCount, setRetryCount] = useState(0);

    useEffect(() => {
        if (!open || recipeId == null) return;

        let isCurrentRequest = true;
        const loadIngredients = async () => {
            await Promise.resolve();
            if (!isCurrentRequest) return;

            setIngredients([]);
            setIngredientsError(null);
            setIngredientsLoading(true);

            try {
                const { data } = await axios.get<IIngredient[]>(`/api/recipe/${recipeId}/ingredient`);
                const loadedIngredients = data.map((ingredient) => ({
                    ...ingredient,
                    summary: getIngredientSummary(ingredient, foods, recipes),
                }));
                if (isCurrentRequest) setIngredients(loadedIngredients);
            } catch (error: unknown) {
                if (isCurrentRequest) setIngredientsError(getErrorMessage(error));
            } finally {
                if (isCurrentRequest) setIngredientsLoading(false);
            }
        };
        void loadIngredients();

        return () => {
            isCurrentRequest = false;
        };
    }, [foods, open, recipeId, recipes, retryCount]);

    const nutritionPerServing = useMemo(() => {
        if (!recipe) return null;
        const servings = recipe.servings > 0 ? recipe.servings : 1;
        const nutrition = { ...recipe.nutrition };
        for (const field of NUTRITION_FIELDS) {
            nutrition[field] /= servings;
        }
        return nutrition;
    }, [recipe]);

    const sortedIngredients = useMemo(
        () => [...ingredients].sort((a, b) => a.ordinal - b.ordinal),
        [ingredients],
    );

    if (!recipe) return null;

    return (
        <Dialog
            open={open}
            onClose={onClose}
            fullWidth
            maxWidth="lg"
            aria-labelledby="show-recipe-title"
            PaperProps={{ sx: { borderRadius: 3, overflow: "hidden" } }}
        >
            <DialogTitle id="show-recipe-title" sx={{ px: { xs: 2.5, sm: 4 }, pt: 3, pb: 2, bgcolor: "#f3f5ed" }}>
                <Typography variant="overline" sx={{ color: "#52705b", fontWeight: 700, letterSpacing: 1.4 }}>
                    Cooking view
                </Typography>
                <Typography component="div" variant="h4" fontWeight={700} sx={{ color: "#203c2c", textWrap: "balance" }}>
                    {recipe.name}
                </Typography>
                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1.5 }}>
                    {recipe.cuisine && <Chip size="small" label={recipe.cuisine} />}
                    <Chip size="small" label={`${recipe.servings} servings`} />
                    {recipe.total_yield && <Chip size="small" label={`Yield: ${recipe.total_yield}`} />}
                </Stack>
            </DialogTitle>
            <DialogContent dividers sx={{ px: { xs: 2.5, sm: 4 }, py: 3, bgcolor: "#fffdf8" }}>
                <Box
                    sx={{
                        display: "grid",
                        gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "minmax(0, 1fr) 300px" },
                        gap: { xs: 3, md: 4 },
                        alignItems: "start",
                    }}
                >
                    <Stack spacing={3} sx={{ minWidth: 0 }}>
                        <Box>
                            <Typography variant="h6" fontWeight={700} gutterBottom sx={{ color: "#203c2c" }}>
                                Ingredients
                            </Typography>
                            {ingredientsLoading ? (
                                <Stack direction="row" alignItems="center" spacing={1.5} sx={{ py: 2 }}>
                                    <CircularProgress size={20} />
                                    <Typography color="text.secondary">Loading ingredients…</Typography>
                                </Stack>
                            ) : ingredientsError ? (
                                <Alert
                                    severity="error"
                                    action={
                                        <Button color="inherit" size="small" onClick={() => setRetryCount((count) => count + 1)}>
                                            Retry
                                        </Button>
                                    }
                                >
                                    Could not load ingredients: {ingredientsError}
                                </Alert>
                            ) : sortedIngredients.length > 0 ? (
                                <Stack component="ul" spacing={1.25} sx={{ m: 0, pl: 2.5 }}>
                                    {sortedIngredients.map((ingredient) => (
                                        <Box component="li" key={ingredient.id ?? ingredient.ordinal} sx={{ pl: 0.5 }}>
                                            <Typography variant="body1" sx={{ lineHeight: 1.6 }}>
                                                {ingredient.summary}
                                            </Typography>
                                        </Box>
                                    ))}
                                </Stack>
                            ) : (
                                <Typography color="text.secondary">No ingredients in this recipe.</Typography>
                            )}
                        </Box>

                        <Box>
                            <Divider sx={{ mb: 2 }} />
                            <Typography variant="h6" fontWeight={700} gutterBottom sx={{ color: "#203c2c" }}>
                                Instructions
                            </Typography>
                            {recipe.instructions.length > 0 ? (
                                <Stack component="ol" spacing={2} sx={{ m: 0, pl: 3 }}>
                                    {recipe.instructions.map((instruction, index) => (
                                        <Box component="li" key={`${recipe.id}-step-${index}`} sx={{ pl: 0.5 }}>
                                            <Typography sx={{ whiteSpace: "pre-wrap", lineHeight: 1.8 }}>
                                                {instruction}
                                            </Typography>
                                        </Box>
                                    ))}
                                </Stack>
                            ) : (
                                <Typography color="text.secondary">No instructions added.</Typography>
                            )}
                        </Box>

                        <Box>
                            <Divider sx={{ mb: 2 }} />
                            <Typography variant="h6" fontWeight={700} gutterBottom sx={{ color: "#203c2c" }}>
                                Comments
                            </Typography>
                            <Typography sx={{ whiteSpace: "pre-wrap", lineHeight: 1.75 }}>
                                {recipe.comments?.trim() || "No comments for this recipe."}
                            </Typography>
                        </Box>
                    </Stack>

                    <Box sx={{ display: "flex", justifyContent: "center", alignItems: "flex-start" }}>
                        {nutritionPerServing && (
                            <NutritionLabel
                                nutrition={nutritionPerServing}
                                pricePerServing={
                                    recipe.price_per_serving !== undefined
                                        ? recipe.price_per_serving
                                        : recipe.price / (recipe.servings > 0 ? recipe.servings : 1)
                                }
                            />
                        )}
                    </Box>
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button onClick={onClose} variant="contained">Close</Button>
            </DialogActions>
        </Dialog>
    );
}
