import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { MdAddCircleOutline, MdEdit, MdRemoveCircleOutline, MdCallSplit, MdMenuBook } from "react-icons/md";
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import { useData } from "@/utils/useData";
import RecipesTable from "./RecipesTable";
import { NutritionLabel } from "./NutritionLabel";
import MuiPagination from "@mui/material/Pagination";
import DataPageLayout from './DataPageLayout';
import ShowRecipeDialog from "./ShowRecipeDialog";

function RecipesPage() {
    // -- State and navigation --
    const navigate = useNavigate();
    const [selectedRowId, setSelectedRowId] = useState<number|null>(null)
    const [filteredCount, setFilteredCount] = useState<number>(0)
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
    const [showRecipeOpen, setShowRecipeOpen] = useState(false)
    const { recipes, deleteRecipe, canWrite } = useData();
    const selectedRecipe = recipes.find(recipe => recipe.id === selectedRowId);

    // -- Pagination management --
    // Read page from URL as 1-based, convert to 0-based for state
    const [searchParams, setSearchParams] = useSearchParams();
    const currentPage = Math.max(1, Number(searchParams.get("page")) || 1);
    const pageSize = Number(searchParams.get("pageSize")) || 10;
    const pagination = { pageIndex: currentPage - 1, pageSize };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const setPagination = (updater: any) => {
        const nextValue = typeof updater === "function" ? updater(pagination) : updater;
        // Write page to URL as 1-based
        setSearchParams({
            ...Object.fromEntries(searchParams),
            page: (nextValue.pageIndex + 1).toString(),
            pageSize: nextValue.pageSize.toString()
        });
    }

    // -- CRUD action handlers --
    const addRecord = () => {
        navigate("/recipe/add");
    }

    const editRecord = () => {
        if (selectedRowId) {
            const currentPath = window.location.pathname + window.location.search;
            const editUrl = `/recipe/edit/${selectedRowId}?returnTo=${encodeURIComponent(currentPath)}`;
            navigate(editUrl);
        }
    }

    const createVariation = () => {
        if (selectedRowId) {
            const currentPath = window.location.pathname + window.location.search;
            const url = `/recipe/add?copyFrom=${selectedRowId}&returnTo=${encodeURIComponent(currentPath)}`;
            navigate(url);
        }
    }

    const deleteRecord = () => {
        if (selectedRowId) {
            setConfirmDeleteOpen(true)
        }
    }

    const cancelDelete = () => {
        setConfirmDeleteOpen(false)
    }

    const confirmDelete = () => {
        if (selectedRowId) {
            deleteRecipe(selectedRowId)
            setConfirmDeleteOpen(false)
        }
    }

    return (
        <DataPageLayout
            title="Recipes"
            subtitle="Manage your recipes and nutritional info"
            topContent={
                !canWrite ? (
                    <Alert severity="info" sx={{ mb: 2 }}>
                        This account is read-only. Write actions are disabled.
                    </Alert>
                ) : null
            }
            controlBarLeft={
                recipes.length > 0 && Math.ceil(filteredCount / pageSize) > 1 ? (
                    <Stack direction="row" spacing={1} alignItems="center">
                        <Box component="span" sx={{ fontSize: 20, fontWeight: 'bold' }}>
                            Page:
                        </Box>
                        <MuiPagination
                            count={Math.ceil(filteredCount / pageSize)}
                            page={currentPage}
                            onChange={(_, p) => setPagination({ pageIndex: p - 1, pageSize })}
                            size="small"
                        />
                    </Stack>
                ) : null
            }
            controlBarRight={
                <Stack direction="row" spacing={2} justifyContent="center" sx={{ flexWrap: 'wrap' }}>
                    <Button
                        variant="contained"
                        color="success"
                        startIcon={<MdAddCircleOutline />}
                        onClick={addRecord}
                        title="Add Recipe"
                        disabled={!canWrite}
                    >
                        Add
                    </Button>
                    <Button
                        variant="contained"
                        startIcon={<MdMenuBook />}
                        onClick={() => setShowRecipeOpen(true)}
                        title="Show selected recipe"
                        disabled={!selectedRecipe}
                        sx={{
                            bgcolor: '#6A1B9A',
                            '&:hover': { bgcolor: '#4A148C' },
                        }}
                    >
                        Show Recipe
                    </Button>
                    <Button
                        variant="contained"
                        color="warning"
                        startIcon={<MdEdit />}
                        onClick={editRecord}
                        title="Edit Selected"
                        disabled={!canWrite || !selectedRowId}
                    >
                        Edit
                    </Button>
                    <Button
                        variant="contained"
                        color="info"
                        startIcon={<MdCallSplit />}
                        onClick={createVariation}
                        title="Create a variation of the selected recipe"
                        disabled={!canWrite || !selectedRowId}
                    >
                        Variation
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        startIcon={<MdRemoveCircleOutline />}
                        onClick={deleteRecord}
                        title="Delete Selected"
                        disabled={!canWrite || !selectedRowId}
                    >
                        Delete
                    </Button>
                </Stack>
            }
            main={
                <>
                    {/* ── Empty state check ── */}
                    {recipes.length === 0 ? (
                        <Box sx={{ textAlign: 'center', py: 8, color: 'text.secondary', fontSize: 20 }}>
                            Looks like you haven't added any recipes yet.<br />
                            Click <b>Add</b> to get started!
                        </Box>
                    ) : (
                        <Box
                            sx={{
                                overflowX: 'auto',
                                border: '1px solid',
                                borderColor: 'divider',
                                borderRadius: 1.5,
                                boxShadow: '0 2px 12px 0 rgba(0,0,0,0.07)',
                            }}
                        >
                            <RecipesTable
                                setSelectedRowId={setSelectedRowId}
                                pagination={pagination}
                                setPagination={setPagination}
                                setFilteredCount={setFilteredCount}
                            />
                        </Box>
                    )}

                    <Dialog open={confirmDeleteOpen} onClose={cancelDelete}>
                        <DialogTitle>Delete record?</DialogTitle>
                        <DialogContent>
                            <DialogContentText>
                                Are you sure? This action cannot be undone.
                            </DialogContentText>
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={cancelDelete}>Cancel</Button>
                            <Button onClick={confirmDelete} color="error" variant="contained">
                                Delete
                            </Button>
                        </DialogActions>
                    </Dialog>
                    <ShowRecipeDialog
                        open={showRecipeOpen}
                        recipe={selectedRecipe}
                        onClose={() => setShowRecipeOpen(false)}
                    />
                </>
            }
            sidebar={(() => {
                const recipe = recipes.find(r => r.id === selectedRowId);
                if (!recipe) return <NutritionLabel nutrition={null} />;
                const servings = recipe.servings || 1;
                const n = recipe.nutrition;
                const perServing = n ? {
                    ...n,
                    calories: n.calories / servings,
                    total_fat_g: n.total_fat_g / servings,
                    saturated_fat_g: n.saturated_fat_g / servings,
                    trans_fat_g: n.trans_fat_g / servings,
                    cholesterol_mg: n.cholesterol_mg / servings,
                    sodium_mg: n.sodium_mg / servings,
                    total_carbs_g: n.total_carbs_g / servings,
                    fiber_g: n.fiber_g / servings,
                    total_sugar_g: n.total_sugar_g / servings,
                    added_sugar_g: n.added_sugar_g / servings,
                    protein_g: n.protein_g / servings,
                    vitamin_d_mcg: n.vitamin_d_mcg / servings,
                    calcium_mg: n.calcium_mg / servings,
                    iron_mg: n.iron_mg / servings,
                    potassium_mg: n.potassium_mg / servings,
                } : null;
                const pricePerServing = recipe.price_per_serving !== undefined ? recipe.price_per_serving : (recipe.price ?? 0) / servings;
                return <NutritionLabel nutrition={perServing} pricePerServing={pricePerServing} />;
            })()}
        />
    )
}

export default RecipesPage;
