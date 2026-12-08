import { formatNutritionAmount } from "../utils/nutritionRounding";
import { 
    VisibilityState,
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
import React, { useCallback, useEffect, useRef } from 'react';
import { IRecipe } from "../contexts/DataProvider";
import { useData } from "@/utils/useData";
import {
    enforceMandatoryColumns,
    getDefaultColumnsPreferences,
    RECIPES_COLUMNS_PREFERENCES_KEY,
    TABLE_PREFERENCES_DEBOUNCE_MS,
    toVisibilityState,
} from "@/utils/constants";
import { getCuisineLabel } from './Cuisines';
import { useNavigate } from 'react-router-dom';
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


// Define the table's columns
const columnHelper = createColumnHelper<IRecipe>()
const formatPrice = (value: number): string => Number.isFinite(value) ? value.toFixed(2) : "0.00"
const formatSignificantDigit = (value: number | null | undefined): string => {
    if (value === null || value === undefined || !Number.isFinite(value)) {
        return ""
    }

    return new Intl.NumberFormat('en-US', {
        maximumSignificantDigits: 2,
        minimumSignificantDigits: 2,
    }).format(value)
}
const columns = [
    columnHelper.group({
        id: "general_info",
        header: () => <span>General Info</span>,
        columns: [
            columnHelper.accessor("id", {
                header: () => <span>ID</span>,
                cell: info => info.getValue(),
                size: 55
            }),
            columnHelper.accessor("cuisine", {
                header: () => <span>Cuisine</span>,
                cell: info => getCuisineLabel(info.getValue()),
                size: 150,
            }),
            columnHelper.accessor("name", {
                header: () => <span>Name</span>,
                cell: info => info.row.original.parent_recipe_id != null
                    ? (
                        <Box component="span" sx={{ pl: 2, fontStyle: 'italic', color: 'text.secondary' }}>
                            ↳ {info.getValue()}
                        </Box>
                    )
                    : info.getValue(),
                size: 150,
            }),
            columnHelper.accessor("total_yield", {
                header: () => <span>Yield</span>,
                cell: info => info.getValue(),
                size: 120,
            }),
            columnHelper.accessor("size_oz", {
                header: () => <span>Size (oz)</span>,
                cell: info => formatSignificantDigit(info.getValue() as number | null | undefined),
                size: 90,
            }),
            columnHelper.accessor("size_g", {
                header: () => <span>Size (g)</span>,
                cell: info => info.getValue(),
                size: 90,
            }),
            columnHelper.accessor("servings", {
                header: () => <span>Servings</span>,
                cell: info => info.getValue(),
                size: 80,
            }),
        ]
    }),
    columnHelper.group({
        id: "nutrition_data",
        header: () => <span>Nutrition Info (per serving)</span>,
        columns: [
            columnHelper.accessor("nutrition_id", {
                header: () => <span>Nutrition ID</span>,
                cell: info => info.row.original.nutrition_id ?? "",
                size: 80
            }),
            columnHelper.accessor("nutrition.serving_size_description", {
                header: () => <span>Serving Size Desc</span>,
                cell: info => info.getValue(),
                size: 120
            }),
            columnHelper.accessor("nutrition.serving_size_imperial", {
                header: () => <span>Serving Size (oz)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatSignificantDigit((val / servings) as number | null | undefined);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.serving_size_metric", {
                header: () => <span>Serving Size (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return (val / servings).toFixed(0);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.calories", {
                header: () => <span>Calories</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("calories", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.total_fat_g", {
                header: () => <span>Total Fat (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("total_fat_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.saturated_fat_g", {
                header: () => <span>Sat. Fat (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("saturated_fat_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.trans_fat_g", {
                header: () => <span>Trans Fat (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("trans_fat_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.cholesterol_mg", {
                header: () => <span>Cholest. (mg)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("cholesterol_mg", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.sodium_mg", {
                header: () => <span>Sodium (mg)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("sodium_mg", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.total_carbs_g", {
                header: () => <span>Total Carbs (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("total_carbs_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.fiber_g", {
                header: () => <span>Fiber (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("fiber_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.total_sugar_g", {
                header: () => <span>Total Sugar (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("total_sugar_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.added_sugar_g", {
                header: () => <span>Added Sugar (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("added_sugar_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.protein_g", {
                header: () => <span>Protein (g)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("protein_g", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.vitamin_d_mcg", {
                header: () => <span>Vitamin D (mcg)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("vitamin_d_mcg", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.calcium_mg", {
                header: () => <span>Calcium (mg)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("calcium_mg", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.iron_mg", {
                header: () => <span>Iron (mg)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("iron_mg", val / servings);
                },
                size: 80
            }),
            columnHelper.accessor("nutrition.potassium_mg", {
                header: () => <span>Potassium (mg)</span>,
                cell: info => {
                    const servings = info.row.original.servings || 1;
                    const val = info.getValue();
                    return formatNutritionAmount("potassium_mg", val / servings);
                },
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
                size: 80
            }),
            columnHelper.accessor("price_per_serving" as keyof IRecipe, {
                header: () => <span>Price / serving</span>,
                cell: info => {
                    const val = info.getValue();
                    if (val !== undefined && val !== null) return formatPrice(Number(val));
                    const price = info.row.original.price ?? 0;
                    const servings = info.row.original.servings || 1;
                    return formatPrice(price / servings);
                },
                sortingFn: (rowA, rowB) => {
                    const val1 = (rowA.original.price_per_serving !== undefined)
                        ? rowA.original.price_per_serving
                        : (rowA.original.price ?? 0) / (rowA.original.servings || 1);
                    const val2 = (rowB.original.price_per_serving !== undefined)
                        ? rowB.original.price_per_serving
                        : (rowB.original.price ?? 0) / (rowB.original.servings || 1);
                    return val1 < val2 ? -1 : (val1 > val2 ? 1 : 0);
                },
                size: 80
            }),
            columnHelper.accessor("price_per_calorie", {
                header: () => <span>Price / 100 cal</span>,
                cell: info => formatPrice(
                    info.row.original.nutrition.calories == 0
                        ? 0
                        : info.row.original.price * 100 / info.row.original.nutrition.calories
                ),
                sortingFn: (rowA, rowB) => {
                    const val1 = rowA.original.nutrition.calories === 0
                        ? 0
                        : rowA.original.price * 100 / rowA.original.nutrition.calories;
                    const val2 = rowB.original.nutrition.calories === 0
                        ? 0
                        : rowB.original.price * 100 / rowB.original.nutrition.calories;
                    return val1 < val2 ? -1 : (val1 > val2 ? 1 : 0);
                },
                size: 80
            }),
        ]
    }),
]

interface IRecipesTableProps {
    setSelectedRowId: React.Dispatch<React.SetStateAction<number | null>>,
    pagination: { pageIndex: number, pageSize: number };
    setPagination: React.Dispatch<React.SetStateAction<{ pageIndex: number, pageSize: number }>>,
    setFilteredCount: React.Dispatch<React.SetStateAction<number>>,
}

// Declare the Recipes table itself
const RecipesTable: React.FC<IRecipesTableProps> = ({setSelectedRowId, pagination, setPagination, setFilteredCount}) => {
    const navigate = useNavigate()
    const [sorting, setSorting] = React.useState<SortingState>([])
    const SESSION_STORAGE = 'RecipesTable.globalFilter';
    const [globalFilter, setGlobalFilter] = React.useState(() => {
        return sessionStorage.getItem(SESSION_STORAGE) || "";
    });
    const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({})
    const [preferencesReady, setPreferencesReady] = React.useState(false)
    const preferencesLoadedRef = useRef(false)
    const visibilitySaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const { recipes, preferences, updatePreferences } = useData();
    const columnsPreferencesKey = RECIPES_COLUMNS_PREFERENCES_KEY

    // Group variations directly beneath the recipe they were copied from, preserving the
    // backend's cuisine/name ordering for base recipes.  (This grouping only holds in the
    // default, unsorted view; sorting by a column re-sorts the rows flat.)
    const orderedRecipes = React.useMemo(() => {
        const ids = new Set(recipes.map(r => r.id))
        const childrenByParent = new Map<number, IRecipe[]>()
        for (const r of recipes) {
            if (r.parent_recipe_id != null && ids.has(r.parent_recipe_id)) {
                const list = childrenByParent.get(r.parent_recipe_id) ?? []
                list.push(r)
                childrenByParent.set(r.parent_recipe_id, list)
            }
        }
        const ordered: IRecipe[] = []
        for (const r of recipes) {
            // A variation whose base is present is emitted right after that base, below.
            if (r.parent_recipe_id != null && ids.has(r.parent_recipe_id)) continue
            ordered.push(r)
            const children = r.id != null ? childrenByParent.get(r.id) : undefined
            if (children) ordered.push(...children)
        }
        return ordered
    }, [recipes])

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

    // Global filter function for recipes
    const recipesGlobalFilter = (row: Row<IRecipe>, _columnId: string, filterValue: string): boolean => {
        if (!filterValue) return true;
        const q = filterValue.toLowerCase();
        const recipe = row.original;
        return (
            (recipe.name ?? "").toLowerCase().includes(q) ||
            (getCuisineLabel(recipe.cuisine ?? "") ?? "").toLowerCase().includes(q)
        );
    };

    // Define the table's properties.
    // eslint-disable-next-line react-hooks/incompatible-library
    const table = useReactTable({
        data: orderedRecipes,
        columns: columns,
        getCoreRowModel: getCoreRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        globalFilterFn: recipesGlobalFilter,
        autoResetPageIndex: false,
        enableMultiRowSelection: false,
        onSortingChange: setSorting,
        onGlobalFilterChange: setGlobalFilter,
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
        state: { sorting, columnVisibility, globalFilter },
    })

    // Pagination state for the table
    React.useEffect(() => {
        table.setPageIndex(pagination.pageIndex);
        table.setPageSize(pagination.pageSize);
    }, [pagination.pageIndex, pagination.pageSize, table]);

    const totalPages = table.getPageCount()
    useEffect(() => {
        if (pagination.pageIndex >= totalPages) {
            setPagination((prev) => ({ ...prev, pageIndex: Math.max(0, totalPages - 1) }))
        }
    }, [totalPages, pagination.pageIndex, setPagination])

    useEffect(() => {
        setFilteredCount(table.getFilteredRowModel().rows.length)
    }, [table, globalFilter, setFilteredCount])

    const handleClick = (row: Row<IRecipe>) => {
        row.toggleSelected()
        if (row.getIsSelected())
            setSelectedRowId(null)
        else
            setSelectedRowId(row.getValue("id"))
    }

    const handleDoubleClick = (row: Row<IRecipe>) => {
        if (!row.getIsSelected())
            row.toggleSelected()
        const record_id:number = row.getValue("id")
        const currentPath = window.location.pathname + window.location.search;
        const editUrl = `/recipe/edit/${record_id}?returnTo=${encodeURIComponent(currentPath)}`;
        navigate(editUrl);
    }



    return (
        <Box
            sx={{
                visibility: preferencesReady ? 'visible' : 'hidden',
                display: 'flex',
                flexDirection: 'column',
                height: 680,
            }}
        >
            {/* Toolbar: search box + column visibility picker */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1, py: 0.75 }}>
                <TextField
                    variant="outlined"
                    size="small"
                    fullWidth
                    placeholder="Filter by name, cuisine…"
                    value={globalFilter}
                    onChange={e => { setGlobalFilter(e.target.value); table.setPageIndex(0); }}
                    InputProps={{
                        endAdornment: globalFilter ? (
                            <InputAdornment position="end">
                                <IconButton
                                    aria-label="Clear filter"
                                    onClick={() => { setGlobalFilter(""); table.setPageIndex(0); }}
                                    edge="end"
                                    size="small"
                                >
                                    <ClearIcon fontSize="small" />
                                </IconButton>
                            </InputAdornment>
                        ) : null,
                    }}
                />
                <ColumnVisibilityPicker table={table} storageKey={columnsPreferencesKey} />
            </Box>

            <TableContainer
                component={Paper}
                sx={{
                    overflowX: 'auto',
                    overflowY: 'auto',
                    borderRadius: 2,
                    boxShadow: 2,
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
                                                cursor: 'pointer',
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
                                                        {({asc: '🔼', desc: '🔽'} as Record<string, string>)[header.column.getIsSorted() as string] ?? null}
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
                                onDoubleClick={() => handleDoubleClick(row)}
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

export default RecipesTable;