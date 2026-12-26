import { formatNutritionAmount } from "../utils/nutritionRounding";
import {
    VisibilityState,
    ColumnFiltersState,
    createColumnHelper, 
    flexRender,
    getCoreRowModel, 
    getFilteredRowModel, 
    getPaginationRowModel, 
    getSortedRowModel, 
    Row, 
    SortingState, 
    useReactTable 
} from '@tanstack/react-table';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { IFood } from "../contexts/DataProvider";
import { useData } from "@/utils/useData";
import {
    enforceMandatoryColumns,
    FOODS_COLUMNS_PREFERENCES_KEY,
    getDefaultColumnsPreferences,
    TABLE_PREFERENCES_DEBOUNCE_MS,
    toVisibilityState,
} from "@/utils/constants";
import { foodGroups, getFoodGroupLabel } from './FoodGroups';
//import TruncatedCellWithTooltip from './TruncatedCellWithTooltip';
import TruncatedCell from './TruncatedCell';
import ColumnVisibilityPicker from './ColumnVisibilityPicker';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Paper from '@mui/material/Paper';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import ClearIcon from '@mui/icons-material/Clear';
import Checkbox from '@mui/material/Checkbox';
import MenuItem from '@mui/material/MenuItem';


// Define the table's columns
const columnHelper = createColumnHelper<IFood>()
const formatPrice = (value: number): string => Number.isFinite(value) ? value.toFixed(2) : "0.00"
// Round milliliters for display without changing stored descriptions or volumes.
const formatSizeDescription = (value: string | null | undefined): string =>
    (value ?? "").replace(/\b(\d+\.\d+)(\s*ml)\b/gi, (_match, amount: string, unit: string) =>
        `${Math.round(Number(amount))}${unit}`);
const foodColumns = [
    columnHelper.group({
        id: "general_info",
        header: () => <span>General Info</span>,
        columns: [
            columnHelper.accessor("id", {
                header: () => <span>ID</span>,
                cell: info => info.getValue(),
                size: 55
            }),
            columnHelper.accessor("fdc_id", {
                header: () => <span>USDA FDC ID</span>,
                cell: info => info.getValue() ?? "",
                size: 115,
            }),
            columnHelper.accessor("group", {
                header: () => <span>Group</span>,
                cell: info => getFoodGroupLabel(info.getValue()),
                filterFn: 'equals',
                size: 85,
            }),
            columnHelper.accessor("brand", {
                header: () => <span>Brand</span>,
                cell: info => info.getValue(),
                size: 150,
            }),
            columnHelper.accessor("name", {
                header: () => <span>Name</span>,
                cell: info => info.getValue(),
                size: 150,
            }),
            columnHelper.accessor("subtype", {
                header: () => <span>Subtype</span>,
                cell: info => info.getValue(),
                size: 100,
            }),
            columnHelper.accessor("description", {
                header: () => <span>Description</span>,
                cell: info => info.getValue(),
                size: 200,
            }),
            columnHelper.accessor("size_description", {
                header: () => <span>Size Desc</span>,
                cell: info => formatSizeDescription(info.getValue()),
                size: 120
            }),
            columnHelper.accessor("size_description_2", {
                header: () => <span>Size Desc 2</span>,
                cell: info => formatSizeDescription(info.getValue()),
                size: 120
            }),
            columnHelper.accessor("size_imperial", {
                header: () => <span>Size (oz / fl oz)</span>,
                cell: info => info.getValue(),
                size: 80
            }),
            columnHelper.accessor("size_metric", {
                header: () => <span>Size (g / ml)</span>,
                cell: info => info.getValue(),
                size: 80
            }),
            columnHelper.accessor("servings", {
                header: () => <span>Servings</span>,
                cell: info => info.getValue(),
                size: 80
            }),
        ]
    }),
    columnHelper.group({
        id: "nutrition_data",
        header: () => <span>Nutrition Info (per serving)</span>,
        columns: [
            columnHelper.accessor("nutrition.serving_size_description", {
                header: () => <span>Serving Size Desc</span>,
                cell: info => formatSizeDescription(info.getValue()),
                size: 120
            }),
            columnHelper.accessor("nutrition.serving_size_imperial", {
                header: () => <span>Serving Size (oz / fl oz)</span>,
                cell: info => info.getValue(),
                size: 100
            }),
            columnHelper.accessor("nutrition.serving_size_metric", {
                header: () => <span>Serving Size (g / ml)</span>,
                cell: info => info.getValue(),
                size: 100
            }),
            columnHelper.accessor("nutrition.calories", {
                header: () => <span>Calories</span>,
                cell: info => formatNutritionAmount("calories", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.total_fat_g", {
                header: () => <span>Total Fat (g)</span>,
                cell: info => formatNutritionAmount("total_fat_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.saturated_fat_g", {
                header: () => <span>Sat. Fat (g)</span>,
                cell: info => formatNutritionAmount("saturated_fat_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.trans_fat_g", {
                header: () => <span>Trans Fat (g)</span>,
                cell: info => formatNutritionAmount("trans_fat_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.cholesterol_mg", {
                header: () => <span>Cholest. (mg)</span>,
                cell: info => formatNutritionAmount("cholesterol_mg", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.sodium_mg", {
                header: () => <span>Sodium (mg)</span>,
                cell: info => formatNutritionAmount("sodium_mg", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.total_carbs_g", {
                header: () => <span>Total Carbs (g)</span>,
                cell: info => formatNutritionAmount("total_carbs_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.fiber_g", {
                header: () => <span>Fiber (g)</span>,
                cell: info => formatNutritionAmount("fiber_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.total_sugar_g", {
                header: () => <span>Total Sugar (g)</span>,
                cell: info => formatNutritionAmount("total_sugar_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.added_sugar_g", {
                header: () => <span>Added Sugar (g)</span>,
                cell: info => formatNutritionAmount("added_sugar_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.protein_g", {
                header: () => <span>Protein (g)</span>,
                cell: info => formatNutritionAmount("protein_g", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.vitamin_d_mcg", {
                header: () => <span>Vitamin D (mcg)</span>,
                cell: info => formatNutritionAmount("vitamin_d_mcg", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.calcium_mg", {
                header: () => <span>Calcium (mg)</span>,
                cell: info => formatNutritionAmount("calcium_mg", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.iron_mg", {
                header: () => <span>Iron (mg)</span>,
                cell: info => formatNutritionAmount("iron_mg", info.getValue()),
                size: 80
            }),
            columnHelper.accessor("nutrition.potassium_mg", {
                header: () => <span>Potassium (mg)</span>,
                cell: info => formatNutritionAmount("potassium_mg", info.getValue()),
                size: 80
            }),
        ]
    }),
    columnHelper.group({
        id: "price_info",
        header: () => <span>Price Info</span>,
        columns: [
            columnHelper.accessor("price", {
                header: () => <span>Total Price</span>,
                cell: info => formatPrice(info.getValue() ?? 0),
                size: 65
            }),
            columnHelper.accessor("price_per_serving", {
                header: () => <span>Price / serving</span>,
                cell: info => formatPrice((info.row.original.price ?? 0) / info.row.original.servings),
                sortingFn: (rowA, rowB) => {
                    const val1 = rowA.original.price/rowA.original.servings
                    const val2 = rowB.original.price/rowB.original.servings
                    return val1 < val2 ? -1 : (val1 > val2 ? 1 : 0);
                },
                size: 65
            }),
            columnHelper.accessor("price_per_oz", {
                header: () => <span>Price / oz</span>,
                cell: info => formatPrice((info.row.original.price ?? 0) / info.row.original.size_oz),
                sortingFn: (rowA, rowB) => {
                    const val1 = rowA.original.price/rowA.original.size_oz
                    const val2 = rowB.original.price/rowB.original.size_oz
                    return val1 < val2 ? -1 : (val1 > val2 ? 1 : 0);
                },
                size: 65
            }),
            columnHelper.accessor("price_per_calorie", {
                header: () => <span>Price / 100 cal</span>,
                cell: info => formatPrice(
                    info.row.original.nutrition.calories == 0
                        ? 0
                        : info.row.original.price * 100 / info.row.original.servings / info.row.original.nutrition.calories
                ),
                sortingFn: (rowA, rowB) => {
                    const val1 = rowA.original.price/rowA.original.servings/rowA.original.nutrition.calories
                    const val2 = rowB.original.price/rowB.original.servings/rowB.original.nutrition.calories
                    return val1 < val2 ? -1 : (val1 > val2 ? 1 : 0);
                },
                size: 65
            }),
            columnHelper.accessor("price_date", {
                header: () => <span>Price Date</span>,
                cell: info => {
                    const val = info.getValue();
                    if (typeof val === 'string' && val.trim().length > 0)
                        return new Date(val.replace(/-/g, '/').replace(/T.+/, '')).toLocaleDateString('en-US', {year: 'numeric', month: 'short', day: 'numeric'})
                    else
                        return "";
                },
                size: 100
            }),
        ]
    }),
    columnHelper.accessor("shelf_life", {
        header: () => <span>Shelf Life</span>,
        cell: info => info.getValue(),
        size: 400
    }),
]

interface FoodsTableProps {
    setSelectedRowId: React.Dispatch<React.SetStateAction<number | null>>,
    pagination: { pageIndex: number, pageSize: number },
    setPagination: React.Dispatch<React.SetStateAction<{ pageIndex: number, pageSize: number }>>,
    setFilteredCount: React.Dispatch<React.SetStateAction<number>>,
    isRecipesForm?: boolean,
    selectedFoodIds?: Set<number>,
    setSelectedFoodIds?: React.Dispatch<React.SetStateAction<Set<number>>>,
    bulkUpdating?: boolean,
}

// Now declare the foods table itself
const FoodsTable: React.FC<FoodsTableProps> = ({setSelectedRowId, pagination, setPagination, setFilteredCount, isRecipesForm = false, selectedFoodIds, setSelectedFoodIds, bulkUpdating = false}) => {
    const navigate = useNavigate()
    const [sorting, setSorting] = React.useState<SortingState>([])
    const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([])
    const SESSION_STORAGE = 'FoodsTable.globalFilter';
    const [globalFilter, setGlobalFilter] = React.useState(() => {
        return sessionStorage.getItem(SESSION_STORAGE) || "";
    });
    const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({})
    const [preferencesReady, setPreferencesReady] = React.useState(false)
    const preferencesLoadedRef = useRef(false)
    const visibilitySaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const { foods, preferences, updatePreferences } = useData();
    const columnsPreferencesKey = FOODS_COLUMNS_PREFERENCES_KEY
    const bulkEnabled = Boolean(selectedFoodIds && setSelectedFoodIds)
    const columns = useMemo(() => !selectedFoodIds || !setSelectedFoodIds ? foodColumns : [
        columnHelper.display({
            id: '_select',
            size: 55,
            enableHiding: false,
            header: ({ table }) => {
                const ids = table.getFilteredRowModel().rows.flatMap(row => row.original.id === undefined ? [] : [row.original.id])
                const selectedCount = ids.filter(id => selectedFoodIds.has(id)).length
                return <Checkbox
                    size="small"
                    disabled={bulkUpdating || ids.length === 0}
                    checked={ids.length > 0 && selectedCount === ids.length}
                    indeterminate={selectedCount > 0 && selectedCount < ids.length}
                    inputProps={{ 'aria-label': 'Select all filtered foods across all pages' }}
                    onChange={(_, checked) => setSelectedFoodIds(checked ? new Set(ids) : new Set())}
                />
            },
            cell: ({ row }) => <Checkbox
                size="small"
                disabled={bulkUpdating}
                checked={row.original.id !== undefined && selectedFoodIds.has(row.original.id)}
                inputProps={{ 'aria-label': `Select ${row.original.name}` }}
                onClick={event => event.stopPropagation()}
                onDoubleClick={event => event.stopPropagation()}
                onChange={(_, checked) => {
                    const id = row.original.id
                    if (id === undefined) return
                    setSelectedFoodIds(previous => {
                        const next = new Set(previous)
                        if (checked) next.add(id)
                        else next.delete(id)
                        return next
                    })
                }}
            />,
        }),
        columnHelper.accessor(food => Boolean(food.starter_food), {
            id: 'starter_food',
            header: 'Starter',
            cell: info => info.getValue() ? 'Yes' : 'No',
            filterFn: 'equals',
            enableHiding: false,
            size: 85,
        }),
        ...foodColumns,
    ], [selectedFoodIds, setSelectedFoodIds, bulkUpdating])

    const saveColumnVisibility = useCallback((next: VisibilityState) => {
        const withMandatory = enforceMandatoryColumns(columnsPreferencesKey, next as Record<string, boolean>)
        void updatePreferences(columnsPreferencesKey, {
            columnVisibility: withMandatory,
        })
    }, [columnsPreferencesKey, updatePreferences])

    useEffect(() => {
        const tablePreferences = preferences[columnsPreferencesKey]

        if (!tablePreferences || preferencesLoadedRef.current) {
            return
        }

        preferencesLoadedRef.current = true
        setPreferencesReady(true)

        if (tablePreferences.columnVisibility) {
            const loadedVisibility = tablePreferences.columnVisibility as Record<string, boolean>
            setColumnVisibility(enforceMandatoryColumns(columnsPreferencesKey, loadedVisibility) as VisibilityState)
        } else {
            const defaults = getDefaultColumnsPreferences(columnsPreferencesKey)
            if (defaults) {
                setColumnVisibility(toVisibilityState(defaults.columnVisibility) as VisibilityState)
            }
        }

        if (tablePreferences.columnFilters) {
            saveColumnVisibility((tablePreferences.columnVisibility as VisibilityState | undefined) ?? {})
        }
    }, [preferences, columnsPreferencesKey, saveColumnVisibility])

    useEffect(() => {
        return () => {
            if (visibilitySaveTimeoutRef.current) {
                clearTimeout(visibilitySaveTimeoutRef.current)
            }
        }
    }, [])

    // Persist globalFilter to sessionStorage
    React.useEffect(() => {
        sessionStorage.setItem(SESSION_STORAGE, globalFilter);
    }, [globalFilter]);

    // Global filter function for foods
    const foodsGlobalFilter = (row: Row<IFood>, _columnId: string, filterValue: string): boolean => {
        if (!filterValue) return true;
        const q = filterValue.toLowerCase();
        const food = row.original;
        return (
            (food.name ?? "").toLowerCase().includes(q) ||
            (food.brand ?? "").toLowerCase().includes(q) ||
            (food.subtype ?? "").toLowerCase().includes(q)
        );
    };

    // Define the table's properties.
    // eslint-disable-next-line react-hooks/incompatible-library
    const table = useReactTable({
        data: foods,
        columns,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        globalFilterFn: foodsGlobalFilter,
        autoResetPageIndex: false,
        enableMultiRowSelection: false,
        onSortingChange: setSorting,
        onGlobalFilterChange: setGlobalFilter,
        onColumnFiltersChange: setColumnFilters,
        onPaginationChange: setPagination,
        onColumnVisibilityChange: (updater) => {
            setColumnVisibility(prev => {
                const rawNext = typeof updater === 'function' ? updater(prev) : updater;
                const next = enforceMandatoryColumns(columnsPreferencesKey, rawNext as Record<string, boolean>) as VisibilityState
                if (visibilitySaveTimeoutRef.current) {
                    clearTimeout(visibilitySaveTimeoutRef.current)
                }
                visibilitySaveTimeoutRef.current = setTimeout(() => {
                    saveColumnVisibility(next)
                }, TABLE_PREFERENCES_DEBOUNCE_MS)
                return next;
            });
        },
        state: {
            sorting,
            columnVisibility: bulkEnabled ? { ...columnVisibility, _select: true, starter_food: true } : columnVisibility,
            globalFilter, columnFilters, pagination,
        },
        initialState: {
            pagination: {
                pageSize: 10
            }
        }
    })

    // If a column filter causes the list to shrink such that the current page
    // is greater than the maximum page, go to the last page.
    const totalPages = table.getPageCount()
    useEffect(() => {
        if (pagination.pageIndex >= totalPages) {
            setPagination((prev) => ({...prev, pageIndex: Math.max(0, totalPages - 1)}))
        }
    }, [totalPages, pagination.pageIndex, setPagination])

    const filteredCount = table.getFilteredRowModel().rows.length
    useEffect(() => {
        setFilteredCount(filteredCount)
    }, [filteredCount, setFilteredCount])

    const handleClick = (row: Row<IFood>) => {
        row.toggleSelected()
        if (row.getIsSelected())
            setSelectedRowId(null)
        else
            setSelectedRowId(row.getValue("id"))
    }

    const handleDoubleClick = (row: Row<IFood>) => {
        if (!row.getIsSelected())
            row.toggleSelected()
        const record_id:number = row.getValue("id")
        const currentPath = window.location.pathname + window.location.search;
        const editUrl = `/food/edit/${record_id}?returnTo=${encodeURIComponent(currentPath)}`;
        navigate(editUrl);
    }


    
    return (
        <Box
            sx={{
                visibility: preferencesReady ? 'visible' : 'hidden',
                display: 'flex',
                flexDirection: 'column',
                height: 695,
            }}
        >
            {/* Toolbar: search, admin starter filter and column visibility picker */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.75 }}>
                <TextField
                    select
                    label="Food group"
                    size="small"
                    value={columnFilters.find(filter => filter.id === 'group')?.value ?? 'all'}
                    disabled={bulkUpdating}
                    sx={{ minWidth: 180 }}
                    onChange={event => {
                        const value = event.target.value
                        setColumnFilters(previous => {
                            const filters = previous.filter(filter => filter.id !== 'group')
                            return value === 'all' ? filters : [...filters, { id: 'group', value }]
                        })
                        table.setPageIndex(0)
                        setSelectedFoodIds?.(new Set())
                    }}
                >
                    <MenuItem value="all">All groups</MenuItem>
                    {foodGroups.filter(group => group.value !== "").map(group => (
                        <MenuItem key={group.value} value={group.value}>{group.label}</MenuItem>
                    ))}
                </TextField>
                <TextField
                    variant="outlined"
                    size="small"
                    fullWidth
                    placeholder="Filter by name, brand, subtype…"
                    value={globalFilter}
                    disabled={bulkUpdating}
                    onChange={e => { setGlobalFilter(e.target.value); table.setPageIndex(0); setSelectedFoodIds?.(new Set()); }}
                    InputProps={{
                        endAdornment: globalFilter ? (
                            <InputAdornment position="end">
                                <IconButton
                                    aria-label="Clear filter"
                                    onClick={() => { setGlobalFilter(""); table.setPageIndex(0); setSelectedFoodIds?.(new Set()); }}
                                    edge="end"
                                    size="small"
                                >
                                    <ClearIcon fontSize="small" />
                                </IconButton>
                            </InputAdornment>
                        ) : null,
                    }}
                />
                {bulkEnabled && <TextField
                    select
                    label="Starter status"
                    size="small"
                    value={columnFilters.find(filter => filter.id === 'starter_food')?.value === true
                        ? 'starter'
                        : columnFilters.find(filter => filter.id === 'starter_food')?.value === false
                            ? 'nonstarter'
                            : 'all'}
                    disabled={bulkUpdating}
                    sx={{ minWidth: 170 }}
                    onChange={event => {
                        const value = event.target.value
                        setColumnFilters(previous => {
                            const filters = previous.filter(filter => filter.id !== 'starter_food')
                            return value === 'all'
                                ? filters
                                : [...filters, { id: 'starter_food', value: value === 'starter' }]
                        })
                        table.setPageIndex(0)
                        setSelectedFoodIds?.(new Set())
                    }}
                >
                    <MenuItem value="all">All foods</MenuItem>
                    <MenuItem value="starter">Starter foods</MenuItem>
                    <MenuItem value="nonstarter">Non-starter foods</MenuItem>
                </TextField>}
                <ColumnVisibilityPicker table={table} storageKey={columnsPreferencesKey} />
            </Box>

            <TableContainer
                component={Paper}
                sx={{
                    overflowX: 'auto',
                    overflowY: 'auto',
                    boxShadow: 2,
                    borderRadius: 2,
                    flex: 1,
                    minHeight: 0,
                }}
            >
                <Table size="small" sx={{ minWidth: 650, tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0 }}>
                    <colgroup>
                        {table.getVisibleLeafColumns().map((col) => (
                            <col key={col.id} style={{ width: col.getSize() }} />
                        ))}
                    </colgroup>
                    <TableHead>
                        {table.getHeaderGroups().map((headerGroup) => (
                            <TableRow key={headerGroup.id} sx={{ height: '2.5rem' }}>
                                {headerGroup.headers.map((header) =>
                                    header.isPlaceholder ? (
                                        <TableCell
                                            key={header.id}
                                            colSpan={header.colSpan}
                                            sx={theme => ({
                                                background: theme.palette.table.headerBg,
                                                borderRight: `1px solid ${theme.palette.table.headerBorder}`,
                                                borderBottom: `1px solid ${theme.palette.table.headerBorder}`,
                                                p: 1,
                                            })}
                                        />
                                    ) : (
                                        <TableCell
                                            key={header.id}
                                            sx={theme => ({
                                                width: header.getSize(),
                                                userSelect: 'none',
                                                fontWeight: 'bold',
                                                fontSize: 14,
                                                color: theme.palette.table.headerColor,
                                                background: theme.palette.table.headerBg,
                                                borderRight: `1px solid ${theme.palette.table.headerBorder}`,
                                                borderBottom: `1px solid ${theme.palette.table.headerBorder}`,
                                                p: 1,
                                                textAlign: 'center',
                                                lineHeight: 1.2,
                                            })}
                                            colSpan={header.colSpan}
                                            onClick={header.column.getToggleSortingHandler()}
                                        >
                                            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
                                                    {flexRender(header.column.columnDef.header, header.getContext())}
                                                    <Box component="span" sx={{ ml: 1 }}>
                                                        {{asc: '🔼', desc: '🔽'}[header.column.getIsSorted() as string] ?? null}
                                                    </Box>
                                                </Box>
                                            </Box>
                                        </TableCell>
                                    )
                                )}
                            </TableRow>
                        ))}
                    </TableHead>
                    <TableBody>
                        {table.getRowModel().rows.map((row) => (
                            <TableRow
                                key={row.id}
                                hover
                                onClick={() => handleClick(row)}
                                onDoubleClick={isRecipesForm ? undefined : () => handleDoubleClick(row)}
                                sx={theme => ({
                                    ...(row.getIsSelected() ? { backgroundColor: `${theme.palette.table.rowSelectedBg} !important` } : {}),
                                    height: '2.5rem',
                                })}
                            >
                                {row.getVisibleCells().map((cell) => (
                                    <TableCell
                                        key={cell.id}
                                        sx={theme => ({
                                            borderRight: `1px solid ${theme.palette.table.rowBorder}`,
                                            borderBottom: `1px solid ${theme.palette.table.rowBorder}`,
                                            fontSize: 14,
                                            padding: '2px',
                                            height: '2.5rem',
                                            maxHeight: '2.5rem',
                                            textAlign: 'center',
                                            whiteSpace: 'normal',
                                            color: row.getIsSelected() ? theme.palette.common.white : 'inherit',
                                        })}
                                    >
                                    <TruncatedCell>
                                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                                    </TruncatedCell>
                                    </TableCell>
                                ))}
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
}

export default FoodsTable;
