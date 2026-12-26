/**
 * RecipeDetailScreen - displays complete recipe details with composition
 * Fetches recipe from useRecipes hook and ingredients from useIngredients hook
 * Renders nutrition label and ingredient breakdown
 */

import React from 'react'
import { ScrollView, Text, View, ActivityIndicator, TouchableOpacity, StyleSheet } from 'react-native'
import { useRoute } from '@react-navigation/native'
import { useRouter } from 'expo-router'
import { useRecipes } from '@/hooks/useRecipes'
import { useIngredients } from '@/hooks/useIngredients'
import { useFoods } from '@/hooks/useFoods'
import { NutritionLabel } from '@/components/NutritionLabel'
import { RecipeCompositionView } from '@/components/RecipeCompositionView'
import { INutrition } from '@/types/food'
import { formatRecipeMetaLine, formatRecipeSizeLine } from '@/utils/recipeFormatting'

type NumericNutritionField = Exclude<keyof INutrition, 'serving_size_description'>

// Decimal places per field, matching the backend's Recipe.recalculate() rounding
// policy: whole numbers for calories/mg/most g fields, 1 decimal for fats and iron,
// 2 decimals for the imperial serving size.
const NUTRITION_FIELD_PRECISION: Record<NumericNutritionField, number> = {
  serving_size_imperial: 2,
  serving_size_metric: 0,
  calories: 0,
  total_fat_g: 1,
  saturated_fat_g: 1,
  trans_fat_g: 1,
  cholesterol_mg: 0,
  sodium_mg: 0,
  total_carbs_g: 0,
  fiber_g: 0,
  total_sugar_g: 0,
  added_sugar_g: 0,
  protein_g: 0,
  vitamin_d_mcg: 0,
  calcium_mg: 0,
  iron_mg: 1,
  potassium_mg: 0,
}

function roundToPrecision(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function divideNutritionPerServing(nutrition: INutrition, servings?: number): INutrition {
  if (!servings || servings <= 0) {
    return nutrition
  }

  const perServing: INutrition = { ...nutrition }

  ;(Object.keys(NUTRITION_FIELD_PRECISION) as NumericNutritionField[]).forEach((field) => {
    const sourceValue = nutrition[field] ?? 0
    const dividedValue = sourceValue / servings

    perServing[field] = roundToPrecision(dividedValue, NUTRITION_FIELD_PRECISION[field])
  })

  return perServing
}

function formatCurrency(value: number | null): string {
  if (value == null || !Number.isFinite(value)) {
    return '—'
  }
  return `$${value.toFixed(2)}`
}

interface RecipeDetailScreenProps {
  recipeId?: number
}

export const RecipeDetailScreen: React.FC<RecipeDetailScreenProps> = ({
  recipeId: propRecipeId,
}) => {
  // Support both passed prop and route params (for React Navigation)
  const route = useRoute()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const routeRecipeId = (route.params as any)?.recipeId
  const recipeId = propRecipeId ?? routeRecipeId
  const router = useRouter()

  const { data: recipes, isLoading: recipesLoading, error: recipesError } = useRecipes()
  const { data: ingredients, isLoading: ingredientsLoading, error: ingredientsError, refetch: refetchIngredients } = useIngredients(recipeId || 0)
  const { data: foods } = useFoods()

  // Find the recipe by id from the full list
  const recipe = recipes?.find((r) => r.id === recipeId)

  // Type-safe arrays
  const ingredientsArray = ingredients && Array.isArray(ingredients) ? ingredients : []
  const foodsArray = foods && Array.isArray(foods) ? foods : []
  const recipesArray = recipes && Array.isArray(recipes) ? recipes : []

  // Loading state - recipe
  if (recipesLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#007AFF" />
      </View>
    )
  }

  // Error state - recipe fetch
  if (recipesError) {
    return (
      <ScrollView style={styles.errorContainer}>
        <Text style={styles.errorText}>Error loading recipe</Text>
        <Text style={styles.errorMessage}>
          {(recipesError as Error)?.message}
        </Text>
      </ScrollView>
    )
  }

  // Recipe not found
  if (!recipe) {
    return (
      <ScrollView style={styles.errorContainer}>
        <Text style={styles.errorText}>Recipe not found</Text>
      </ScrollView>
    )
  }

  // Error state - ingredients fetch
  if (ingredientsError) {
    return (
      <ScrollView style={styles.errorContainer}>
        <Text style={styles.errorText}>Error loading ingredients</Text>
        <Text style={styles.errorMessage}>
          {(ingredientsError as Error)?.message}
        </Text>
        <TouchableOpacity style={styles.retryButton} onPress={() => refetchIngredients()} activeOpacity={0.7}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </ScrollView>
    )
  }

  // Divide totals by servings and round non-float nutrition fields to nearest integer.
  const nutritionPerServing = divideNutritionPerServing(recipe.nutrition, recipe.servings)

  const servingsCount = recipe.servings ?? 0
  const caloriesPerServing = nutritionPerServing.calories ?? 0

  const pricePerServing = servingsCount > 0 ? recipe.price / servingsCount : null
  const pricePer100Calories =
    pricePerServing != null && caloriesPerServing > 0
      ? (pricePerServing * 100) / caloriesPerServing
      : null

  const sizeLine = formatRecipeSizeLine(recipe.size_g, recipe.size_oz)

  // Related recipes: the base this is a variation of (if any), and this recipe's own
  // variations.  Read-only navigation between related recipes.
  const baseRecipe =
    recipe.parent_recipe_id != null
      ? recipesArray.find((r) => r.id === recipe.parent_recipe_id)
      : undefined
  const variations = recipesArray
    .filter((r) => r.parent_recipe_id === recipe.id)
    .sort((a, b) => a.name.localeCompare(b.name))

  return (
    <ScrollView style={styles.container} stickyHeaderIndices={[0]}>
      <View style={styles.stickyHeader}>
        <Text style={styles.stickyHeaderTitle} numberOfLines={1}>
          {recipe.name}
        </Text>
      </View>

      {/* Recipe header */}
      <View style={styles.headerSection}>
        {recipe.cuisine && (
          <Text style={styles.cuisineLabel}>{recipe.cuisine.charAt(0).toUpperCase() + recipe.cuisine.slice(1)}</Text>
        )}
        <Text style={styles.metaSummary}>
          {formatRecipeMetaLine(
            recipe.total_yield,
            Math.round(recipe.nutrition.calories),
            recipe.price,
          )}
        </Text>
        {sizeLine && (
          <Text style={styles.metaSummary}>Total weight: {sizeLine}</Text>
        )}

        {recipe.parent_recipe_id != null && (
          <View style={styles.relationRow}>
            <Text style={styles.relationLabel}>Variation of </Text>
            {baseRecipe ? (
              <TouchableOpacity
                onPress={() => router.push(`/(recipes)/${baseRecipe.id}`)}
                activeOpacity={0.7}
              >
                <Text style={styles.relationLink}>{baseRecipe.name}</Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.relationLabel}>another recipe</Text>
            )}
          </View>
        )}

        {variations.length > 0 && (
          <View style={styles.relationBlock}>
            <Text style={styles.relationLabel}>Variations</Text>
            {variations.map((v) => (
              <TouchableOpacity
                key={v.id}
                onPress={() => router.push(`/(recipes)/${v.id}`)}
                activeOpacity={0.7}
                style={styles.variationLinkRow}
              >
                <Text style={styles.relationLink}>↳ {v.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {/* Nutrition label */}
      <View style={styles.divider} />
      <View style={styles.nutritionSection}>
        <NutritionLabel
          nutrition={nutritionPerServing}
          servingSizeDescription={recipe.nutrition.serving_size_description}
          excludeFields={['serving_size_imperial', 'serving_size_metric']}
          trailingRows={[
            { label: 'Price / serving', value: formatCurrency(pricePerServing) },
            { label: 'Price / 100 calories', value: formatCurrency(pricePer100Calories) },
          ]}
        />
      </View>

      {recipe.comments?.trim() ? (
        <>
          <View style={styles.divider} />
          <View style={styles.commentsSection}>
            <Text style={styles.sectionTitle}>Comments</Text>
            <Text style={styles.commentsText}>{recipe.comments}</Text>
          </View>
        </>
      ) : null}

      {(recipe.instructions ?? []).length > 0 ? (
        <>
          <View style={styles.divider} />
          <View style={styles.instructionsSection}>
            <Text style={styles.sectionTitle}>Instructions</Text>
            {(recipe.instructions ?? []).map((instruction, index) => (
              <View key={`${recipe.id}-instruction-${index}`} style={styles.instructionRow}>
                <Text style={styles.instructionNumber}>{index + 1}.</Text>
                <Text style={styles.instructionText}>{instruction}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}

      {/* Ingredients composition */}
      {ingredientsLoading ? (
        <View style={styles.loadingSection}>
          <ActivityIndicator size="small" color="#007AFF" />
          <Text style={styles.loadingText}>Loading ingredients...</Text>
        </View>
      ) : (
        <RecipeCompositionView
          ingredients={ingredientsArray}
          foods={foodsArray}
          recipes={recipesArray}
        />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  stickyHeader: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e8e8e8',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stickyHeaderTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  headerSection: {
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  cuisineLabel: {
    fontSize: 16,
    color: '#666',
    marginBottom: 4,
  },
  metaSummary: {
    fontSize: 13,
    color: '#999',
    marginBottom: 4,
  },
  relationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  relationBlock: {
    marginTop: 8,
  },
  relationLabel: {
    fontSize: 13,
    color: '#666',
  },
  relationLink: {
    fontSize: 13,
    color: '#007AFF',
    fontWeight: '500',
  },
  variationLinkRow: {
    marginTop: 4,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 8,
    gap: 12,
  },
  metaItem: {
    fontSize: 13,
    color: '#999',
  },
  nutritionSection: {
    marginBottom: 8,
  },
  instructionsSection: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  commentsSection: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  commentsText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#444',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  instructionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  instructionNumber: {
    width: 28,
    fontSize: 14,
    fontWeight: '600',
    color: '#333',
  },
  instructionText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: '#444',
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: '#e0e0e0',
    marginVertical: 12,
  },
  loadingSection: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 8,
    fontSize: 14,
    color: '#999',
  },
  errorText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#d32f2f',
    marginBottom: 8,
  },
  errorMessage: {
    fontSize: 14,
    color: '#666',
    marginBottom: 16,
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    backgroundColor: '#007AFF',
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
})
