import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MdAddCircleOutline, MdEdit, MdRemoveCircleOutline } from "react-icons/md";
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import CircularProgress from '@mui/material/CircularProgress';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import ClearIcon from '@mui/icons-material/Clear';
import Checkbox from '@mui/material/Checkbox';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import ListItemButton from '@mui/material/ListItemButton';
import Typography from '@mui/material/Typography';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogActions from '@mui/material/DialogActions';
import Alert from '@mui/material/Alert';
import { useData } from "@/utils/useData";
import FoodsTable from "./FoodsTable";
import { NutritionLabel } from "./NutritionLabel";
import MuiPagination from "@mui/material/Pagination";
import DataPageLayout from './DataPageLayout';
import MenuItem from '@mui/material/MenuItem';
import { foodGroups } from './FoodGroups';

const FoodsPage = () => {
    // -- State and navigation --
    const navigate = useNavigate();
    const [selectedRowId, setSelectedRowId] = useState<number|null>(null)
    const [filteredCount, setFilteredCount] = useState<number>(0)
    const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
    const [catalogOpen, setCatalogOpen] = useState(false)
    const [catalogLoading, setCatalogLoading] = useState(false)
    const [catalogAdding, setCatalogAdding] = useState(false)
    const [catalogLoadError, setCatalogLoadError] = useState(false)
    const [catalogQuery, setCatalogQuery] = useState("")
    const [catalogGroup, setCatalogGroup] = useState("")
    const [catalogPage, setCatalogPage] = useState(1)
    const [catalogPageSize] = useState(10)
    const [catalogFoods, setCatalogFoods] = useState<Array<ReturnType<typeof createCatalogItem>>>([])
    const [catalogSelection, setCatalogSelection] = useState<Set<number>>(new Set())
    const [catalogStatus, setCatalogStatus] = useState<string | null>(null)
    const catalogLoadId = useRef(0)
    const [selectedStarterIds, setSelectedStarterIds] = useState<Set<number>>(new Set())
    const [starterUpdating, setStarterUpdating] = useState(false)
    const [starterStatus, setStarterStatus] = useState<string | null>(null)
    const { foods, deleteFood, isLoading, canWrite, isAdmin, getCatalogFoods, copyCatalogFoods, setStarterFoods } = useData();

    const updateStarterStatus = async (starterFood: boolean) => {
        setStarterUpdating(true)
        setStarterStatus(null)
        try {
            const currentIds = new Set(foods.map(food => food.id))
            const ids = Array.from(selectedStarterIds).filter(id => currentIds.has(id))
            if (await setStarterFoods(ids, starterFood)) {
                setStarterStatus(`${ids.length} foods ${starterFood ? 'marked as starter foods' : 'removed from the starter set'}.`)
                setSelectedStarterIds(new Set())
            }
        } finally {
            setStarterUpdating(false)
        }
    }

    function createCatalogItem(food: { id?: number; group: string; name: string; subtype: string | null; vendor: string; nutrition: { calories: number } }) {
        return {
            id: food.id ?? 0,
            group: food.group,
            name: food.name,
            subtype: food.subtype,
            vendor: food.vendor,
            calories: food.nutrition.calories,
        }
    }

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
        navigate("/food/add");
    }

    const editRecord = () => {
        if (selectedRowId) {
            const currentPath = window.location.pathname + window.location.search;
            const editUrl = `/food/edit/${selectedRowId}?returnTo=${encodeURIComponent(currentPath)}`;
            navigate(editUrl);
        }
    }

    const deleteRecord = () => {
        if (selectedRowId) {
            setConfirmDeleteOpen(true)
        }
    }

    const loadCatalogFoods = async () => {
        const loadId = ++catalogLoadId.current
        const fetchPageSize = 200
        setCatalogLoading(true)
        setCatalogLoadError(false)

        try {
            const firstPage = await getCatalogFoods("", "", 1, fetchPageSize)
            if (catalogLoadId.current !== loadId) {
                return
            }
            if (!firstPage) {
                setCatalogLoadError(true)
                return
            }

            const remainingPages = Array.from(
                { length: Math.max(0, Math.ceil(firstPage.total / fetchPageSize) - 1) },
                (_, index) => index + 2
            )
            const remainingResponses = await Promise.all(
                remainingPages.map(pageNumber => getCatalogFoods("", "", pageNumber, fetchPageSize))
            )
            if (catalogLoadId.current !== loadId) {
                return
            }
            if (remainingResponses.some(response => response === null)) {
                setCatalogLoadError(true)
                return
            }

            const catalogItems = [firstPage, ...remainingResponses]
                .flatMap(response => response?.items.map(createCatalogItem) ?? [])
                .sort((first, second) => first.name.localeCompare(second.name, undefined, { sensitivity: "base" }))
            setCatalogFoods(catalogItems)
        } finally {
            if (catalogLoadId.current === loadId) {
                setCatalogLoading(false)
            }
        }
    }

    const openCatalogDialog = async () => {
        setCatalogOpen(true)
        setCatalogStatus(null)
        setCatalogFoods([])
        setCatalogQuery("")
        setCatalogGroup("")
        setCatalogPage(1)
        setCatalogSelection(new Set())
        await loadCatalogFoods()
    }

    const closeCatalogDialog = () => {
        catalogLoadId.current += 1
        setCatalogOpen(false)
        setCatalogLoading(false)
    }

    const handleCatalogPageChange = (_event: React.ChangeEvent<unknown>, nextPage: number) => {
        setCatalogPage(nextPage)
    }

    const filteredCatalogFoods = useMemo(() => {
        const query = catalogQuery.trim().toLowerCase()
        return catalogFoods.filter(food => {
            const matchesQuery = !query || [food.name, food.vendor, food.subtype]
                .some(value => (value ?? "").toLowerCase().includes(query))
            const matchesGroup = !catalogGroup || food.group === catalogGroup
            return matchesQuery && matchesGroup
        })
    }, [catalogFoods, catalogGroup, catalogQuery])
    const visibleCatalogFoods = filteredCatalogFoods.slice(
        (catalogPage - 1) * catalogPageSize,
        catalogPage * catalogPageSize
    )

    const selectAllFilteredCatalogFoods = () => {
        setCatalogSelection(new Set(filteredCatalogFoods.map(food => food.id)))
    }

    const toggleCatalogSelection = (foodId: number) => {
        setCatalogSelection(prev => {
            const next = new Set(prev)
            if (next.has(foodId)) {
                next.delete(foodId)
            } else {
                next.add(foodId)
            }
            return next
        })
    }

    const addSelectedCatalogFoods = async () => {
        const selectedIds = Array.from(catalogSelection)
        if (selectedIds.length === 0) {
            setCatalogStatus("Select at least one catalog food to add.")
            return
        }

        const dialogLoadId = catalogLoadId.current
        setCatalogAdding(true)
        try {
            const result = await copyCatalogFoods(selectedIds)
            if (!result || catalogLoadId.current !== dialogLoadId) {
                return
            }

            setCatalogStatus(`Added ${result.created_count}, skipped ${result.skipped_count}, failed ${result.failure_count}.`)
            setCatalogSelection(previous => {
                const remaining = new Set(previous)
                selectedIds.forEach(id => remaining.delete(id))
                return remaining
            })
        } finally {
            setCatalogAdding(false)
        }
    }

    const cancelDelete = () => {
        setConfirmDeleteOpen(false)
    }

    const confirmDelete = () => {
        if (selectedRowId) {
            deleteFood(selectedRowId)
            setConfirmDeleteOpen(false)
        }
    }

    if (isLoading) {
        return (<p style={{ textAlign: 'center' }}>Loading...</p>)
    }
    return (
        <DataPageLayout
            title="Foods"
            subtitle="Manage your ingredients and nutrition data"
            topContent={
                !canWrite ? (
                    <Alert severity="info" sx={{ mb: 2 }}>
                        This account is read-only. Write actions are disabled.
                    </Alert>
                ) : null
            }
            controlBarLeft={
                foods.length > 0 && Math.ceil(filteredCount / pageSize) > 1 ? (
                    <Stack direction="row" spacing={1} alignItems="center">
                        <Box component="span" sx={{fontSize: 20, fontWeight: 'bold' }}>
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
                <Stack direction="row" spacing={2} justifyContent="center">
                    <Button
                        variant="contained"
                        color="success"
                        startIcon={<MdAddCircleOutline />}
                        onClick={addRecord}
                        title="Add Food"
                        disabled={!canWrite}
                    >
                        Add
                    </Button>
                    <Button
                        variant="contained"
                        color="primary"
                        onClick={openCatalogDialog}
                        title="Add from Catalog"
                        disabled={!canWrite || isAdmin}
                    >
                        Add from Catalog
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
                    {isAdmin && foods.length > 0 && (
                        <Stack spacing={1} sx={{ mb: 2 }}>
                            <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                                <Typography variant="body2">{selectedStarterIds.size} selected</Typography>
                                <Button variant="outlined" disabled={!canWrite || starterUpdating || selectedStarterIds.size === 0} onClick={() => updateStarterStatus(true)}>
                                    Mark as starter
                                </Button>
                                <Button variant="outlined" disabled={!canWrite || starterUpdating || selectedStarterIds.size === 0} onClick={() => updateStarterStatus(false)}>
                                    Remove starter status
                                </Button>
                                <Button disabled={starterUpdating || selectedStarterIds.size === 0} onClick={() => setSelectedStarterIds(new Set())}>Clear selection</Button>
                            </Stack>
                            <Typography variant="caption" color="text.secondary">
                                Select foods individually or use the header checkbox to select all filtered foods across all pages. Starter foods are included when new users request starter data.
                            </Typography>
                            {starterUpdating && <Typography role="status" variant="body2">Updating starter foods…</Typography>}
                            {starterStatus && <Alert severity="success" onClose={() => setStarterStatus(null)}>{starterStatus}</Alert>}
                        </Stack>
                    )}
                    {/* ── Empty state check ── */}
                    {foods.length === 0 ? (
                        <Box sx={{ textAlign: 'center', py: 8, color: 'text.secondary', fontSize: 20 }}>
                            Looks like you haven't added any foods yet.<br />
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
                            <FoodsTable
                                setSelectedRowId={setSelectedRowId}
                                pagination={pagination}
                                setPagination={setPagination}
                                setFilteredCount={setFilteredCount}
                                selectedFoodIds={isAdmin ? selectedStarterIds : undefined}
                                setSelectedFoodIds={isAdmin ? setSelectedStarterIds : undefined}
                                bulkUpdating={starterUpdating || (isAdmin && !canWrite)}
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

                    <Dialog open={catalogOpen} onClose={closeCatalogDialog} maxWidth="md" fullWidth>
                        <DialogTitle>Add Foods from Catalog</DialogTitle>
                        <DialogContent>
                            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2, mt: 1 }}>
                                <TextField
                                    label="Search catalog"
                                    value={catalogQuery}
                                    onChange={(e) => {
                                        setCatalogQuery(e.target.value)
                                        setCatalogPage(1)
                                        setCatalogSelection(new Set())
                                    }}
                                    fullWidth
                                    InputProps={{
                                        endAdornment: catalogQuery ? (
                                            <InputAdornment position="end">
                                                <IconButton
                                                    aria-label="Clear search"
                                                    onClick={() => {
                                                        setCatalogQuery("")
                                                        setCatalogPage(1)
                                                        setCatalogSelection(new Set())
                                                    }}
                                                    edge="end"
                                                    size="small"
                                                >
                                                    <ClearIcon fontSize="small" />
                                                </IconButton>
                                            </InputAdornment>
                                        ) : null,
                                    }}
                                />
                                <TextField
                                    select
                                    label="Food Group"
                                    value={catalogGroup}
                                    onChange={(e) => {
                                        setCatalogGroup(e.target.value)
                                        setCatalogPage(1)
                                        setCatalogSelection(new Set())
                                    }}
                                    sx={{ minWidth: { sm: 220 } }}
                                >
                                    <MenuItem value="">All food groups</MenuItem>
                                    {foodGroups.filter(group => group.value !== "").map(group => (
                                        <MenuItem key={group.value} value={group.value}>{group.label}</MenuItem>
                                    ))}
                                </TextField>
                            </Stack>
                            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                                <Typography variant="body2" color="text.secondary" aria-live="polite">
                                    {catalogSelection.size} selected
                                </Typography>
                                <Button
                                    variant="outlined"
                                    onClick={selectAllFilteredCatalogFoods}
                                    disabled={catalogLoading || catalogLoadError || filteredCatalogFoods.length === 0 || catalogSelection.size === filteredCatalogFoods.length}
                                    title="Select all foods matching the current filters"
                                >
                                    Select all
                                </Button>
                            </Stack>
                            {catalogStatus ? <Alert severity="info" sx={{ mb: 2 }}>{catalogStatus}</Alert> : null}
                            {catalogLoadError ? (
                                <Alert severity="error" sx={{ mb: 2 }}>Catalog foods could not be loaded.</Alert>
                            ) : null}
                            {catalogLoading ? (
                                <Typography role="status" variant="body2" sx={{ mb: 2 }}>
                                    Loading catalog foods...
                                </Typography>
                            ) : null}
                            <List sx={{ maxHeight: 360, overflow: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                                {visibleCatalogFoods.map((food) => (
                                    <ListItem key={food.id} disablePadding secondaryAction={
                                        <Checkbox
                                            edge="end"
                                            checked={catalogSelection.has(food.id)}
                                            onChange={() => toggleCatalogSelection(food.id)}
                                        />
                                    }>
                                        <ListItemButton onClick={() => toggleCatalogSelection(food.id)}>
                                            <ListItemText
                                                primary={`${food.name}${food.subtype ? `, ${food.subtype}` : ''}`}
                                                secondary={`${food.vendor} • ${food.calories} cal`}
                                            />
                                        </ListItemButton>
                                    </ListItem>
                                ))}
                            </List>
                            {!catalogLoading && !catalogLoadError && filteredCatalogFoods.length === 0 ? (
                                <Typography variant="body2" sx={{ mt: 2, color: 'text.secondary' }}>
                                    No catalog foods found for this search.
                                </Typography>
                            ) : null}
                            {filteredCatalogFoods.length > catalogPageSize ? (
                                <Stack direction="row" justifyContent="center" sx={{ mt: 2 }}>
                                    <MuiPagination
                                        count={Math.ceil(filteredCatalogFoods.length / catalogPageSize)}
                                        page={catalogPage}
                                        onChange={handleCatalogPageChange}
                                        size="small"
                                    />
                                </Stack>
                            ) : null}
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={closeCatalogDialog}>Close</Button>
                            <Button
                                variant="contained"
                                onClick={addSelectedCatalogFoods}
                                disabled={!canWrite || catalogLoading || catalogAdding || catalogSelection.size === 0}
                                startIcon={catalogAdding ? <CircularProgress color="inherit" size={18} aria-label="Adding selected foods" /> : undefined}
                            >
                                {catalogAdding ? "Adding..." : "Add Selected"}
                            </Button>
                        </DialogActions>
                    </Dialog>
                </>
            }
            sidebar={(() => {
                const food = foods.find(f => f.id === selectedRowId);
                const pricePerServing = food ? (food.price ?? 0) / (food.servings || 1) : null;
                return (
                    <NutritionLabel
                        nutrition={food?.nutrition || null}
                        nutritionAlternatives={food?.nutrition_alternatives}
                        pricePerServing={pricePerServing}
                    />
                );
            })()}
        />
    )
}

export default FoodsPage;
