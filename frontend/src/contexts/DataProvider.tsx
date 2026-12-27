import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { DataContext } from '@/utils/useData';
import { useToast } from './useToast';
import {
    FOODS_COLUMNS_PREFERENCES_KEY,
    DEFAULT_FOODS_COLUMNS_PREFERENCES,
    RECIPES_COLUMNS_PREFERENCES_KEY,
    DEFAULT_RECIPES_COLUMNS_PREFERENCES,
    FOOD_INGREDIENTS_COLUMNS_PREFERENCES_KEY,
    DEFAULT_FOOD_INGREDIENTS_COLUMNS_PREFERENCES,
    RECIPE_INGREDIENTS_COLUMNS_PREFERENCES_KEY,
    DEFAULT_RECIPE_INGREDIENTS_COLUMNS_PREFERENCES,
    DAILYLOG_COLUMNS_PREFERENCES_KEY,
    DEFAULT_DAILYLOG_COLUMNS_PREFERENCES,
    AUTH_CHANGED_EVENT,
    RECIPE_RECALC_TIMEOUT_MS,
} from '@/utils/constants';
import { generateIngredientSummary } from "../utils/generateIngredientSummary";
import { resolveFoodServingNutrition } from "../utils/servingSizes";

const SOCIAL_SEED_PROMPT_SEEN_KEY = 'social_seed_prompt_seen';

// The purpose of this component is to provide a context that can be used to share
// data between components.  It wraps any child components in a context provider
// that provides data and functions that can be used to manipulate it.
// The data is stored in state variables.  Member functions update both the
// back end and the state variables.  Note that the getters, counterintuitively,
// don't actually return anything to the caller: they store the data they
// retrieve in local state variables which the caller monitors via useEffect().

const getStoredAccessToken = (): string => {
    const storedToken = sessionStorage.getItem("access_token")
    return storedToken ? JSON.parse(storedToken) : ""
}

const getStoredUsername = (): string => {
    const storedUsername = sessionStorage.getItem("username")
    return storedUsername ? JSON.parse(storedUsername) : ""
}

type JwtPayload = {
    roles?: unknown
}

const decodeJwtPayload = (token: string): JwtPayload | null => {
    try {
        const parts = token.split('.')
        if (parts.length !== 3) return null

        const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/')
        const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
        const decoded = atob(padded)
        return JSON.parse(decoded) as JwtPayload
    } catch {
        return null
    }
}

const getRolesFromToken = (token: string): string[] => {
    if (!token) return []
    const payload = decodeJwtPayload(token)
    if (!payload || !Array.isArray(payload.roles)) return []
    return payload.roles.filter((role): role is string => typeof role === 'string')
}

const getDefaultPreferencesForContext = (context: string): Record<string, unknown> | null => {
    if (context === FOODS_COLUMNS_PREFERENCES_KEY) {
        return {
            ...DEFAULT_FOODS_COLUMNS_PREFERENCES,
            columnVisibility: { ...DEFAULT_FOODS_COLUMNS_PREFERENCES.columnVisibility },
        }
    }

    if (context === RECIPES_COLUMNS_PREFERENCES_KEY) {
        return {
            ...DEFAULT_RECIPES_COLUMNS_PREFERENCES,
            columnVisibility: { ...DEFAULT_RECIPES_COLUMNS_PREFERENCES.columnVisibility },
        }
    }

    if (context === FOOD_INGREDIENTS_COLUMNS_PREFERENCES_KEY) {
        return {
            ...DEFAULT_FOOD_INGREDIENTS_COLUMNS_PREFERENCES,
            columnVisibility: { ...DEFAULT_FOOD_INGREDIENTS_COLUMNS_PREFERENCES.columnVisibility },
        }
    }

    if (context === RECIPE_INGREDIENTS_COLUMNS_PREFERENCES_KEY) {
        return {
            ...DEFAULT_RECIPE_INGREDIENTS_COLUMNS_PREFERENCES,
            columnVisibility: { ...DEFAULT_RECIPE_INGREDIENTS_COLUMNS_PREFERENCES.columnVisibility },
        }
    }

    if (context === DAILYLOG_COLUMNS_PREFERENCES_KEY) {
        return {
            ...DEFAULT_DAILYLOG_COLUMNS_PREFERENCES,
            columnVisibility: { ...DEFAULT_DAILYLOG_COLUMNS_PREFERENCES.columnVisibility },
        }
    }
    return null
}

export type IPreferences = {
    id?: number
    user_id: number
    context: string
    preferences: Record<string, Record<string,unknown>>
}

export type INutrition = {
    serving_size_description: string
    serving_size_imperial: number
    serving_size_metric: number
    calories: number
    total_fat_g: number
    saturated_fat_g: number
    trans_fat_g: number
    cholesterol_mg: number
    sodium_mg: number
    total_carbs_g: number
    fiber_g: number
    total_sugar_g: number
    added_sugar_g: number
    protein_g: number
    vitamin_d_mcg: number
    calcium_mg: number
    iron_mg: number
    potassium_mg: number
}

export type INutritionAlternative = {
    id?: number
    food_id?: number
    nutrition_id?: number
    serving_value: number
    serving_unit: string
    serving_unit_kind: "solid" | "liquid"
    ordinal: number
    is_primary: boolean
    nutrition: INutrition
}

export type IFood = {
    id?: number
    group: string
    brand: string
    name: string
    subtype: string
    description: string
    size_description: string
    size_description_2: string | null
    size_imperial: number | null
    size_metric: number | null
    unit_type: "solid" | "liquid"
    density: number | null
    size_oz: number
    size_g: number
    servings: number
    nutrition: INutrition
    nutrition_alternatives: INutritionAlternative[]
    price: number,
    price_per_serving: number,
    price_per_oz: number,
    price_per_calorie: number,
    price_date: string
    shelf_life: string
    source?: string | null
    fdc_id?: number | null
    fdc_data_type?: string | null
    starter_food?: boolean
}

type CatalogFoodsResponse = {
    items: IFood[]
    total: number
    pageNumber: number
    pageSize: number
    query: string
}

type CatalogCopyResponse = {
    requested_count: number
    created_count: number
    skipped_count: number
    failure_count: number
}

export type IIngredient = {
    id?: number,
    recipe_id?: number,
    food_ingredient_id?: number,
    food_serving_id?: number | null,
    recipe_ingredient_id?: number,
    ordinal: number,
    servings: number
    summary?: string,
}

export type IRecipe = {
    id?: number
    cuisine: string
    name: string
    total_yield: string
    servings: number
    size_oz: number
    size_g: number
    nutrition_id?: number
    nutrition: INutrition
    price: number
    price_per_serving?: number
    price_per_calorie: number
    parent_recipe_id?: number | null  // set when this recipe is a variation of another
    instructions: string[]
    comments: string | null
}

export type IDailyLogItem = {
    id?: number
    user_id?: number
    date: string           // ISO date string, e.g. "2026-04-02"
    recipe_id?: number | null
    recipe_name?: string | null
    food_id?: number | null
    food_serving_id?: number | null
    servings: number
    price?: number
    ordinal: number
    notes?: string
    nutrition_id?: number
    nutrition?: INutrition
}

type DailyLogPayload = {
    date: string
    servings: number
    notes?: string
    recipe_id?: number
    food_id?: number
    food_serving_id?: number | null
}

type DailyLogUpdatePayload = {
    date: string
    servings: number
    notes?: string
}

export type DataContextType = {
    username: string;
    roles: string[];
    isAdmin: boolean;
    isReadonly: boolean;
    canWrite: boolean;
    currentUser: { username: string } | null;
    preferences: Record<string, Record<string, unknown>>;
    foods: IFood[];
    recipes: IRecipe[];
    ingredients: IIngredient[];
    dailyLogItems: IDailyLogItem[];
    isLoading: boolean;
    isRecalculatingRecipes: boolean;
    deleteAccount: () => Promise<boolean>;
    getPreferences: (context: string) => Promise<void>;
    updatePreferences: (context: string, prefs: Record<string, unknown>) => Promise<void>;
    addFood: (food: IFood) => Promise<void>;
    refreshFoods: () => Promise<void>;
    updateFood: (food: IFood) => Promise<void>;
    deleteFood: (food_id: number) => Promise<void>;
    setStarterFoods: (foodIds: number[], starterFood: boolean) => Promise<boolean>;
    getCatalogFoods: (query: string, group: string, pageNumber: number, pageSize: number) => Promise<CatalogFoodsResponse | null>;
    copyCatalogFoods: (foodIds: number[]) => Promise<CatalogCopyResponse | null>;
    addRecipe: (recipe: IRecipe, ingredients: IIngredient[]) => Promise<number|undefined>;
    updateRecipe: (recipe: IRecipe, ingredients: IIngredient[]) => Promise<void>;
    deleteRecipe: (recipe_id: number) => Promise<void>;
    recalculateRecipeNutrition: (recipe_id: number | null) => Promise<void>;
    fetchIngredients: (recipe_id: number) => Promise<IIngredient[]>
    getIngredients: (recipe_id: number) => Promise<void>;
    addIngredients: (recipe_id: number, ingredients: IIngredient[]) => Promise<void>;
    removeIngredients: (recipe_id: number) => Promise<void>;
    getDailyLogItems: (start: string, end: string) => Promise<void>;
    addDailyLogItem: (item: IDailyLogItem) => Promise<IDailyLogItem | null>;
    updateDailyLogItem: (item: IDailyLogItem) => Promise<void>;
    deleteDailyLogItem: (id: number) => Promise<void>;
}

export const DataProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
    const { showToast } = useToast()
    const [username, setUsername] = useState<string>(getStoredUsername)
    const [roles, setRoles] = useState<string[]>(() => getRolesFromToken(getStoredAccessToken()))
    const isAdmin = roles.includes('admin')
    const isReadonly = roles.includes('readonly')
    const canWrite = !isReadonly
    const currentUser = username ? { username } : null
    const [preferences, setPreferences] = useState<Record<string, Record<string, unknown>>>({})
    const [foods, setFoods] = useState<IFood[]>([])
    const [recipes, setRecipes] = useState<IRecipe[]>([])
    const [ingredients, setIngredients] = useState<IIngredient[]>([])
    const [dailyLogItems, setDailyLogItems] = useState<IDailyLogItem[]>([])
    const [accessToken, setAccessToken] = useState<string>(getStoredAccessToken)

    // Store navigate in a ref so it never triggers re-renders or stale
    // dependency issues in useCallback/useEffect.
    const navigateRef = useRef(useNavigate())

    const removeToken = useCallback(() => {
        sessionStorage.removeItem("access_token")
        sessionStorage.removeItem("username")
        sessionStorage.removeItem("auth_method")
        window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
        setAccessToken("")
        setUsername("")
        setRoles([])
        setFoods([])
        setRecipes([])
        setIngredients([])
        setDailyLogItems([])
        setPreferences({})
    }, [])

    useEffect(() => {
        const syncAccessToken = () => {
            const nextAccessToken = getStoredAccessToken()
            const nextUsername = getStoredUsername()
            setAccessToken(nextAccessToken)
            setUsername(nextUsername)
            setRoles(getRolesFromToken(nextAccessToken))
            if (!nextAccessToken) {
                setFoods([])
                setRecipes([])
                setIngredients([])
                setDailyLogItems([])
                setPreferences({})
            }
        }

        window.addEventListener("storage", syncAccessToken)
        window.addEventListener(AUTH_CHANGED_EVENT, syncAccessToken)

        return () => {
            window.removeEventListener("storage", syncAccessToken)
            window.removeEventListener(AUTH_CHANGED_EVENT, syncAccessToken)
        }
    }, [])

    useEffect(() => {
        const requestInterceptor = axios.interceptors.request.use((config) => {
            const tok = sessionStorage.getItem("access_token");
            if (tok) {
                config.headers["Authorization"] = `Bearer ${JSON.parse(tok)}`;
            }
            return config;
        });

        const responseInterceptor = axios.interceptors.response.use(
            (response) => response,
            (error) => {
                const status = error.response?.status;
                const url = error.config?.url ?? "";
                // Check the request itself (not current sessionStorage) so concurrent
                // requests aren't missed once the first 401 clears the token.
                const hadToken = !!error.config?.headers?.Authorization;
                const isPublicAuthEndpoint = [
                    "/api/register",
                    "/api/resend_confirmation",
                    "/api/login",
                    "/api/confirm",
                    "/api/request_reset_password",
                    "/api/reset_password",
                ].some((path) => url.includes(path));

                if (status === 401 && hadToken && !isPublicAuthEndpoint) {
                    error.trackeatsSessionExpired = true;
                    removeToken();
                    navigateRef.current("/login", { state: { message: "Your token has expired and you have been logged out." } });
                }
                return Promise.reject(error);
            }
        );

        return () => {
            axios.interceptors.request.eject(requestInterceptor);
            axios.interceptors.response.eject(responseInterceptor);
        };
    }, [removeToken]);

    // "Loading screen"
    const [isLoading, setLoading] = useState(false)
    const [isRecalculatingRecipes, setIsRecalculatingRecipes] = useState(false)

    const buildDailyLogPayload = (item: IDailyLogItem): DailyLogPayload => {
        const payload: DailyLogPayload = {
            date: item.date,
            servings: item.servings,
            notes: item.notes,
        }

        // Backward-compatible behavior: if recipe_id is present, prefer it.
        if (item.recipe_id != null) {
            payload.recipe_id = item.recipe_id
            return payload
        }
        if (item.food_id != null) {
            payload.food_id = item.food_id
            if (item.food_serving_id != null) {
                payload.food_serving_id = item.food_serving_id
            }
            return payload
        }

        // Let backend validation produce the canonical 422 when neither is set.
        return payload
    }

    const buildDailyLogUpdatePayload = (item: IDailyLogItem): DailyLogUpdatePayload => ({
        date: item.date,
        servings: item.servings,
        notes: item.notes,
    })

    // Handle errors that occur when calling the back end.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleError = useCallback((error: any) => {
        console.log(error)
        setLoading(false)
        if (error?.trackeatsSessionExpired) {
            return
        }
        if (error.response)
            showToast(error.response.data.msg, 'error')
        else
            showToast(error.message, 'error')
    }, [showToast]);

    const ensureCanWrite = useCallback((): boolean => {
        if (!canWrite) {
            showToast("Your account is read-only.", 'error')
            return false
        }
        return true
    }, [canWrite, showToast])

    const getPreferences = useCallback(async (context: string): Promise<void> => {
        try {
            const response = await axios.get<IPreferences>("/api/preferences/" + context)
            const backendPreferences = response.data.preferences as Record<string, unknown> | undefined
            const hasBackendData = Boolean(backendPreferences && Object.keys(backendPreferences).length > 0)
            const defaultPreferences = getDefaultPreferencesForContext(context)
            const resolvedPreferences: Record<string, unknown> = (hasBackendData && backendPreferences)
                ? backendPreferences
                : (defaultPreferences ?? {})

            setPreferences(prev => ({ ...prev, [context]: resolvedPreferences }));
        } catch (error) {
            handleError(error)
        }
    }, [handleError])

    const getFoods = useCallback(async (): Promise<void> => {
        try {
            const response = await axios.get<IFood[]>("/api/food", { timeout: 10000 })
            setFoods(response.data);
        } catch(error) {
            handleError(error)
        }
    }, [handleError])

    const getRecipes = useCallback(async (): Promise<void> => {
        try {
            const response = await axios.get<IRecipe[]>("/api/recipe", { timeout: 10000 })
            setRecipes(response.data);
        } catch(error) {
            handleError(error)
        }
    }, [handleError])

    useEffect(() => {
        // If there's no token, state is already initialized to empty defaults — just return.
        if (!accessToken) {
            return;
        }
        const fetchData = async () => {
            setLoading(true)
            await Promise.all([
                getFoods(),
                getRecipes(),
                getPreferences(FOODS_COLUMNS_PREFERENCES_KEY),
                getPreferences(RECIPES_COLUMNS_PREFERENCES_KEY),
                getPreferences(FOOD_INGREDIENTS_COLUMNS_PREFERENCES_KEY),
                getPreferences(RECIPE_INGREDIENTS_COLUMNS_PREFERENCES_KEY),
                getPreferences(DAILYLOG_COLUMNS_PREFERENCES_KEY),
            ])
            setLoading(false)
        };

        fetchData();
    }, [accessToken, getFoods, getRecipes, getPreferences]);

    // Delete Account
    const deleteAccount = async (): Promise<boolean> => {
        if (!ensureCanWrite()) {
            return false
        }
        try {
            await axios.delete<void>("/api/user")
            try {
                window.localStorage.removeItem(SOCIAL_SEED_PROMPT_SEEN_KEY)
            } catch {
                // Ignore local storage failures and continue account cleanup.
            }
            removeToken()
            return true
        } catch (error) {
            handleError(error)
            return false
        }
    }

    const updatePreferences = useCallback(async (context: string, prefs: Record<string, unknown>): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            await axios.put<IPreferences>("/api/preferences/" + context, prefs)
            setPreferences(prev => ({ ...prev, [context]: prefs }));
        } catch (error) {
            handleError(error)
        } 
    }, [ensureCanWrite, handleError])

    // Add Food
    const addFood = async (food: IFood): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            const response = await axios.post<IFood>("/api/food", food)
            const newFood = response.data
            setFoods((prev_foods) => [...prev_foods, newFood])
        } catch (error) {
            handleError(error)
        }
    }

    // Update Food
    const updateFood = async (food: IFood): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            const response = await axios.put<IFood>("/api/food", food)
            const updatedFood = response.data
            setFoods(prevItems => prevItems.map(item => {
                if (item.id === updatedFood.id) {
                    return updatedFood;
                } else {
                    return item;
                }
            }))
        } catch (error) {
            handleError(error)
        }
    }

    const setStarterFoods = async (foodIds: number[], starterFood: boolean): Promise<boolean> => {
        if (!isAdmin || !ensureCanWrite()) return false
        try {
            const response = await axios.patch<{ food_ids: number[]; starter_food: boolean }>(
                "/api/catalog/food/starter", { food_ids: foodIds, starter_food: starterFood }
            )
            const updatedIds = new Set(response.data.food_ids)
            setFoods(previous => previous.map(food => food.id !== undefined && updatedIds.has(food.id)
                ? { ...food, starter_food: response.data.starter_food }
                : food))
            return true
        } catch (error) {
            handleError(error)
            return false
        }
    }

    // Delete Food
    const deleteFood = async (id: number): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            await axios.delete<void>("/api/food/" + id)
            setFoods(prevItems => prevItems.filter(_item => _item.id != id));
        } catch(error) {
            handleError(error)
        }
    }

    const getCatalogFoods = useCallback(async (query: string, group: string, pageNumber: number, pageSize: number): Promise<CatalogFoodsResponse | null> => {
        try {
            const response = await axios.get<CatalogFoodsResponse>("/api/catalog/food", {
                params: {
                    query,
                    group,
                    pageNumber,
                    pageSize,
                },
            })
            return response.data
        } catch (error) {
            handleError(error)
            return null
        }
    }, [handleError])

    const copyCatalogFoods = useCallback(async (foodIds: number[]): Promise<CatalogCopyResponse | null> => {
        if (!ensureCanWrite()) {
            return null
        }

        try {
            const response = await axios.post<CatalogCopyResponse>("/api/catalog/food/copy", {
                food_ids: foodIds,
            })
            await getFoods()
            return response.data
        } catch (error) {
            handleError(error)
            return null
        }
    }, [ensureCanWrite, getFoods, handleError])

    // Add Recipe
    const addRecipe = async (recipe: IRecipe, ingredients: IIngredient[]): Promise<number|undefined> => {
        if (!ensureCanWrite()) {
            return undefined
        }
        let recipe_id = undefined
        try {
            const payload = { ...recipe, ingredients };
            const response = await axios.post<IRecipe>("/api/recipe", payload)
            const new_recipe = response.data
            recipe_id = new_recipe.id
            setRecipes((prev_recipes) => [...prev_recipes, new_recipe])
        } catch (error) {
            handleError(error)
        }
        return recipe_id
    }

    // Update Recipe
    const updateRecipe = async (recipe: IRecipe, ingredients: IIngredient[]): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            const payload = { ...recipe, ingredients };
            const response = await axios.put<IRecipe>("/api/recipe", payload)
            const updatedRecipe = response.data
            setRecipes(prevItems => prevItems.map(item => {
                if (item.id === updatedRecipe.id) {
                    return updatedRecipe;
                } else {
                    return item;
                }
            }))
        } catch (error) {
            handleError(error)
        }
    }

    // Delete Recipe
    const deleteRecipe = async (id: number): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            await axios.delete<void>("/api/recipe/" + id)
            setRecipes(prevItems => prevItems
                .filter(item => item.id != id)
                .map(item => item.parent_recipe_id === id
                    ? { ...item, parent_recipe_id: null }
                    : item));
        } catch(error) {
            handleError(error)
        }
    }

    // Fetch Ingredients (get without updating the state)
    const fetchIngredients = useCallback(async (recipe_id: number): Promise<IIngredient[]> => {
        try {
            const response = await axios.get<IIngredient[]>(`/api/recipe/${recipe_id}/ingredient`);
            return response.data.map((ing: IIngredient) => {
                let food: IFood | undefined;
                let recipe: IRecipe | undefined;
                let nutrition: INutrition | undefined;

                if (ing.food_ingredient_id) {
                    food = foods.find(f => f.id === ing.food_ingredient_id);
                    nutrition = resolveFoodServingNutrition(food, ing.food_serving_id);
                } else if (ing.recipe_ingredient_id) {
                    recipe = recipes.find(r => r.id === ing.recipe_ingredient_id);
                    nutrition = recipe?.nutrition;
                }
                if (!nutrition) {
                    throw new Error(`Nutrition record not found for ingredient (id: ${ing.id ?? 'unknown'})`);
                }
                return {
                    ...ing,
                    summary: generateIngredientSummary(nutrition, food, recipe, ing.servings)
                };
            });
        } catch (error) {
            handleError(error);
            return [];
        }
    }, [foods, recipes, handleError]);

    // Get Ingredients
    const getIngredients = useCallback(async (recipe_id: number): Promise<void> => {
        const ingredients = await fetchIngredients(recipe_id);
        setIngredients(ingredients);
    }, [fetchIngredients]);

    // Add Ingredient(s)
    const addIngredients = async (recipe_id: number, ingredients: IIngredient[]): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            await axios.post<IIngredient>(`/api/recipe/${recipe_id}/ingredient`, ingredients)
        } catch(error) {
            handleError(error)
        }
    }

    // Remove all Ingredients from a Recipe
    const removeIngredients = async (recipe_id: number): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            await axios.delete<void>(`/api/recipe/${recipe_id}/ingredient`)
            setIngredients([])
        } catch(error) {
            handleError(error)
        }
    }

    // Recalculate nutrition totals for Recipes
    const recalculateRecipeNutrition = async (recipe_id: number | null): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        setIsRecalculatingRecipes(true)
        try {
            if (recipe_id) {
                await axios.post<void>(`/api/recipe/${recipe_id}/recalc`, undefined, {
                    timeout: RECIPE_RECALC_TIMEOUT_MS,
                })
            } else {
                await axios.post<void>("/api/recipe/recalc", undefined, {
                    timeout: RECIPE_RECALC_TIMEOUT_MS,
                })
            }

            const response = await axios.get<IRecipe[]>("/api/recipe", {
                timeout: RECIPE_RECALC_TIMEOUT_MS,
            })
            setRecipes(response.data)
        } catch(error) {
            handleError(error)
        } finally {
            setIsRecalculatingRecipes(false)
        }
    }

    // Get DailyLogItems for a date range.
    // Unlike foods and recipes, daily log items are fetched on demand rather
    // than at login, because the dataset grows unboundedly over time and the
    // page only ever needs a narrow window (a day, week, or month).
    const getDailyLogItems = useCallback(async (start: string, end: string): Promise<void> => {
        try {
            const response = await axios.get<IDailyLogItem[]>(`/api/dailylogitem?start=${start}&end=${end}`)
            setDailyLogItems(response.data)
        } catch (error) {
            handleError(error)
        }
    }, [handleError]);

    // Add DailyLogItem
    const addDailyLogItem = async (item: IDailyLogItem): Promise<IDailyLogItem | null> => {
        if (!ensureCanWrite()) {
            return null
        }
        try {
            const payload = buildDailyLogPayload(item)
            const response = await axios.post<IDailyLogItem>("/api/dailylogitem", payload)
            const newItem = response.data
            setDailyLogItems(prev => [...prev, newItem])
            return newItem
        } catch (error) {
            handleError(error)
            return null
        }
    }

    // Update DailyLogItem (date and/or servings and/or notes)
    const updateDailyLogItem = async (item: IDailyLogItem): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            const payload = buildDailyLogUpdatePayload(item)
            const response = await axios.put<IDailyLogItem>(`/api/dailylogitem/${item.id}`, payload)
            const updatedItem = response.data
            setDailyLogItems(prev => prev.map(i => i.id === updatedItem.id ? updatedItem : i))
        } catch (error) {
            handleError(error)
        }
    }

    // Delete DailyLogItem
    const deleteDailyLogItem = async (id: number): Promise<void> => {
        if (!ensureCanWrite()) {
            return
        }
        try {
            await axios.delete<void>(`/api/dailylogitem/${id}`)
            setDailyLogItems(prev => prev.filter(i => i.id !== id))
        } catch (error) {
            handleError(error)
        }
    }

    return (
        <DataContext.Provider value={{ 
            username,
            roles,
            isAdmin,
            isReadonly,
            canWrite,
            currentUser,
            preferences,
            foods, 
            recipes, 
            ingredients,
            dailyLogItems,
            isLoading,
            isRecalculatingRecipes,
            deleteAccount,
            getPreferences,
            updatePreferences,
            addFood, 
            refreshFoods: getFoods,
            updateFood, 
            deleteFood,
            setStarterFoods,
            getCatalogFoods,
            copyCatalogFoods,
            addRecipe, 
            updateRecipe, 
            deleteRecipe,
            recalculateRecipeNutrition,
            fetchIngredients,
            getIngredients,
            addIngredients,            
            removeIngredients,
            getDailyLogItems,
            addDailyLogItem,
            updateDailyLogItem,
            deleteDailyLogItem,
            }}> 
            {children}
        </DataContext.Provider>
    );
}
