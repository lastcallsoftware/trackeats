import { useState, useEffect, useMemo } from 'react';
import { MdAddCircleOutline, MdRemoveCircleOutline, MdEdit, MdChevronLeft, MdChevronRight } from 'react-icons/md';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Alert from '@mui/material/Alert';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import DataPageLayout from './DataPageLayout';
import DailyLogTable from './DailyLogTable';
import { NutritionLabel } from './NutritionLabel';
import FoodPickerTable from './FoodPickerTable';
import RecipePickerTable from './RecipePickerTable';
import { useData, DailyLogItem } from '@/utils/useData';
import { IDailyLogItem, IFood, INutrition } from '../contexts/DataProvider';
import { formatServingLabel, getDefaultServingId } from '../utils/servingSizes';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

function toISODate(d: Date): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function startOfWeek(d: Date): Date {
    const result = new Date(d);
    result.setDate(d.getDate() - d.getDay());
    return result;
}

function startOfMonth(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function fromISODate(isoDate: string): Date {
    const [year, month, day] = isoDate.split('-').map(Number);
    return new Date(year, month - 1, day);
}

function weekSundayIso(isoDate: string): string {
    return toISODate(startOfWeek(fromISODate(isoDate)));
}

function formatDateRange(start: Date, end: Date, mode: ViewMode): string {
    const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
    if (mode === 'day') return start.toLocaleDateString('en-US', opts);
    if (mode === 'week') {
        const s = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        const e = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        return `${s} – ${e}`;
    }
    return start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

type ViewMode = 'day' | 'week' | 'month';
type EntrySource = 'food' | 'recipe';

function getEntrySource(entry: IDailyLogItem): EntrySource {
    return entry.food_id != null ? 'food' : 'recipe';
}

type DailyLogEntryFormProps = {
    title: string;
    entry: IDailyLogItem;
    selectedFood?: IFood;
    selectedEntryLabel: string | null;
    onOpenEntryPicker: () => void;
    onEntryChange: (updater: (prev: IDailyLogItem) => IDailyLogItem) => void;
    onIncrementServings: () => void;
    onDecrementServings: () => void;
    onSave: () => void;
    onCancel: () => void;
    readOnly?: boolean;
};

function DailyLogEntryForm({
    title,
    entry,
    selectedFood,
    selectedEntryLabel,
    onOpenEntryPicker,
    onEntryChange,
    onIncrementServings,
    onDecrementServings,
    onSave,
    onCancel,
    readOnly = false,
}: DailyLogEntryFormProps) {
    const servingAlternatives = selectedFood?.nutrition_alternatives ?? [];
    return (
        <Paper variant="outlined" sx={{ mt: 0, p: 2, mb: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>{title}</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="flex-end">
                <TextField
                    label="Date"
                    type="date"
                    size="small"
                    value={entry.date}
                    onChange={e => onEntryChange(prev => ({ ...prev, date: e.target.value }))}
                    InputLabelProps={{ shrink: true }}
                    sx={{ minWidth: 150 }}
                    disabled={readOnly}
                />
                <Box sx={{ minWidth: 260, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    <Button
                        variant="outlined"
                        onClick={onOpenEntryPicker}
                        sx={{ justifyContent: 'flex-start', textTransform: 'none' }}
                        disabled={readOnly}
                    >
                        {selectedEntryLabel ?? 'Select Food or Recipe'}
                    </Button>
                </Box>
                <TextField
                    label="Servings"
                    type="number"
                    size="small"
                    value={entry.servings}
                    onChange={e => onEntryChange(prev => ({ ...prev, servings: Number(e.target.value) }))}
                    inputProps={{ min: 0.25, step: 0.25 }}
                    sx={{ width: 100 }}
                    disabled={readOnly}
                    slotProps={{
                        input: {
                            endAdornment: (
                                <InputAdornment position="end">
                                    <Stack spacing={0} sx={{ ml: 0.25 }}>
                                        <IconButton
                                            type="button"
                                            size="small"
                                            aria-label="Increase servings"
                                            onClick={onIncrementServings}
                                            disabled={readOnly}
                                            sx={{ p: 0.25 }}
                                        >
                                            <KeyboardArrowUpIcon fontSize="small" />
                                        </IconButton>
                                        <IconButton
                                            type="button"
                                            size="small"
                                            aria-label="Decrease servings"
                                            onClick={onDecrementServings}
                                            disabled={readOnly}
                                            sx={{ p: 0.25 }}
                                        >
                                            <KeyboardArrowDownIcon fontSize="small" />
                                        </IconButton>
                                    </Stack>
                                </InputAdornment>
                            ),
                        },
                    }}
                />
                {entry.food_id != null && servingAlternatives.length > 1 && (
                    <TextField
                        select
                        label="Serving Size"
                        size="small"
                        value={entry.food_serving_id ?? ''}
                        onChange={e => onEntryChange(prev => ({
                            ...prev,
                            food_serving_id: e.target.value === '' ? null : Number(e.target.value),
                        }))}
                        sx={{ minWidth: 160 }}
                        disabled={readOnly}
                    >
                        {servingAlternatives.map(alt => (
                            <MenuItem key={alt.id ?? `${alt.serving_value}-${alt.serving_unit}`} value={alt.id ?? ''}>
                                {formatServingLabel(alt)}
                            </MenuItem>
                        ))}
                    </TextField>
                )}
                <TextField
                    label="Notes"
                    size="small"
                    value={entry.notes ?? ''}
                    onChange={e => onEntryChange(prev => ({ ...prev, notes: e.target.value }))}
                    sx={{ flex: 1, minWidth: 160 }}
                    disabled={readOnly}
                />
                <Button
                    variant="contained"
                    color="primary"
                    onClick={onSave}
                    disabled={readOnly || (!(entry.recipe_id != null || entry.food_id != null) || !entry.servings)}
                >
                    Save
                </Button>
                <Button variant="outlined" onClick={onCancel}>
                    Cancel
                </Button>
            </Stack>
        </Paper>
    );
}

// ---------------------------------------------------------------------------
// DailyLogPage
// ---------------------------------------------------------------------------

function DailyLogPage() {
    const { foods, recipes, dailyLogItems, getDailyLogItems, addDailyLogItem, updateDailyLogItem, deleteDailyLogItem, canWrite } = useData();

    // -- View mode & date range --
    const [viewMode, setViewMode] = useState<ViewMode>('week');
    const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());

    const { rangeStart, rangeEnd } = useMemo(() => {
        let start: Date;
        let end: Date;
        if (viewMode === 'day') {
            start = new Date(anchorDate);
            end   = new Date(anchorDate);
        } else if (viewMode === 'week') {
            start = startOfWeek(anchorDate);
            end   = new Date(start);
            end.setDate(start.getDate() + 6);
        } else {
            start = startOfMonth(anchorDate);
            end   = endOfMonth(anchorDate);
        }
        return { rangeStart: start, rangeEnd: end };
    }, [viewMode, anchorDate]);

    useEffect(() => {
        getDailyLogItems(toISODate(rangeStart), toISODate(rangeEnd));
    }, [rangeStart, rangeEnd, getDailyLogItems]);

    const navigatePeriod = (direction: -1 | 1) => {
        const next = new Date(anchorDate);
        if (viewMode === 'day') next.setDate(anchorDate.getDate() + direction);
        else if (viewMode === 'week') next.setDate(anchorDate.getDate() + direction * 7);
        else next.setMonth(anchorDate.getMonth() + direction);
        setAnchorDate(next);
    };

    const goToToday = () => setAnchorDate(new Date());

    // -- Selection state --
    // selectedDateKey: ISO date string of the selected date row, e.g. "2026-04-02"
    // selectedWeekKey: ISO date string for the Sunday that starts the selected week row
    // selectedItemId:  id of the selected leaf item row
    // Selecting a summary row clears item selection; selecting an item clears summary selection.
    const [selectedWeekKey, setSelectedWeekKey] = useState<string | null>(null);
    const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
    const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
    const [selectedSummaryKey, setSelectedSummaryKey] = useState<string | null>(null);

    const handleSelectDate = (dateKey: string | null) => {
        setSelectedWeekKey(null);
        setSelectedDateKey(dateKey);
        setSelectedItemId(null);
        setSelectedSummaryKey(null);
    };

    const handleSelectWeek = (weekKey: string | null) => {
        setSelectedWeekKey(weekKey);
        setSelectedDateKey(null);
        setSelectedItemId(null);
        setSelectedSummaryKey(null);
    };

    const handleSelectItem = (itemId: number | null) => {
        setSelectedWeekKey(null);
        setSelectedItemId(itemId);
        setSelectedDateKey(null);
        setSelectedSummaryKey(null);
    };

    const handleSelectSummary = (summaryKey: string | null) => {
        setSelectedWeekKey(null);
        setSelectedDateKey(null);
        setSelectedItemId(null);
        setSelectedSummaryKey(summaryKey);
    };

    // Derive what to show in the nutrition panel:
    // - If an item is selected, show that item's nutrition
    // - If a date is selected, show the summed nutrition for that date
    // - Otherwise show nothing
    const selectedItem = dailyLogItems.find(i => i.id === selectedItemId) ?? null;

    const resolveDailyLogEntryLabel = (entry: IDailyLogItem | null): string | null => {
        if (!entry) return null;
        if (entry.food_id != null) {
            return foods.find(f => f.id === entry.food_id)?.name ?? `Food ${entry.food_id}`;
        }
        if (entry.recipe_id != null) {
            return recipes.find(r => r.id === entry.recipe_id)?.name ?? `Recipe ${entry.recipe_id}`;
        }
        return null;
    };

    const selectedDateNutrition: INutrition | null = useMemo(() => {
        if (!selectedDateKey) return null;
        const dateItems = dailyLogItems.filter(i => i.date === selectedDateKey && i.nutrition);
        if (dateItems.length === 0) return null;
        return dateItems.reduce((acc, i) => {
            const n = i.nutrition!;
            return {
                serving_size_description: '',
                serving_size_imperial:  acc.serving_size_imperial  + (n.serving_size_imperial  ?? 0),
                serving_size_metric:   acc.serving_size_metric   + (n.serving_size_metric   ?? 0),
                calories:         acc.calories         + (n.calories         ?? 0),
                total_fat_g:      acc.total_fat_g      + (n.total_fat_g      ?? 0),
                saturated_fat_g:  acc.saturated_fat_g  + (n.saturated_fat_g  ?? 0),
                trans_fat_g:      acc.trans_fat_g      + (n.trans_fat_g      ?? 0),
                cholesterol_mg:   acc.cholesterol_mg   + (n.cholesterol_mg   ?? 0),
                sodium_mg:        acc.sodium_mg        + (n.sodium_mg        ?? 0),
                total_carbs_g:    acc.total_carbs_g    + (n.total_carbs_g    ?? 0),
                fiber_g:          acc.fiber_g          + (n.fiber_g          ?? 0),
                total_sugar_g:    acc.total_sugar_g    + (n.total_sugar_g    ?? 0),
                added_sugar_g:    acc.added_sugar_g    + (n.added_sugar_g    ?? 0),
                protein_g:        acc.protein_g        + (n.protein_g        ?? 0),
                vitamin_d_mcg:    acc.vitamin_d_mcg    + (n.vitamin_d_mcg    ?? 0),
                calcium_mg:       acc.calcium_mg       + (n.calcium_mg       ?? 0),
                iron_mg:          acc.iron_mg          + (n.iron_mg          ?? 0),
                potassium_mg:     acc.potassium_mg     + (n.potassium_mg     ?? 0),
            };
        }, {
            serving_size_description: '',
            serving_size_imperial: 0, serving_size_metric: 0, calories: 0,
            total_fat_g: 0, saturated_fat_g: 0, trans_fat_g: 0,
            cholesterol_mg: 0, sodium_mg: 0, total_carbs_g: 0,
            fiber_g: 0, total_sugar_g: 0, added_sugar_g: 0,
            protein_g: 0, vitamin_d_mcg: 0, calcium_mg: 0,
            iron_mg: 0, potassium_mg: 0,
        } as INutrition);
    }, [selectedDateKey, dailyLogItems]);

    const activeSelectedWeekKey = viewMode === 'month' ? selectedWeekKey : null;
    const weekSummaryKey = `summary-week-${toISODate(rangeStart)}-${toISODate(rangeEnd)}`;
    const monthSummaryKey = `summary-month-${toISODate(rangeStart)}-${toISODate(rangeEnd)}`;

    const selectedWeekNutrition: INutrition | null = useMemo(() => {
        if (!activeSelectedWeekKey) return null;
        const weekItems = dailyLogItems.filter(i => weekSundayIso(i.date) === activeSelectedWeekKey && i.nutrition);
        if (weekItems.length === 0) return null;
        return weekItems.reduce((acc, i) => {
            const n = i.nutrition!;
            return {
                serving_size_description: '',
                serving_size_imperial: acc.serving_size_imperial + (n.serving_size_imperial ?? 0),
                serving_size_metric: acc.serving_size_metric + (n.serving_size_metric ?? 0),
                calories: acc.calories + (n.calories ?? 0),
                total_fat_g: acc.total_fat_g + (n.total_fat_g ?? 0),
                saturated_fat_g: acc.saturated_fat_g + (n.saturated_fat_g ?? 0),
                trans_fat_g: acc.trans_fat_g + (n.trans_fat_g ?? 0),
                cholesterol_mg: acc.cholesterol_mg + (n.cholesterol_mg ?? 0),
                sodium_mg: acc.sodium_mg + (n.sodium_mg ?? 0),
                total_carbs_g: acc.total_carbs_g + (n.total_carbs_g ?? 0),
                fiber_g: acc.fiber_g + (n.fiber_g ?? 0),
                total_sugar_g: acc.total_sugar_g + (n.total_sugar_g ?? 0),
                added_sugar_g: acc.added_sugar_g + (n.added_sugar_g ?? 0),
                protein_g: acc.protein_g + (n.protein_g ?? 0),
                vitamin_d_mcg: acc.vitamin_d_mcg + (n.vitamin_d_mcg ?? 0),
                calcium_mg: acc.calcium_mg + (n.calcium_mg ?? 0),
                iron_mg: acc.iron_mg + (n.iron_mg ?? 0),
                potassium_mg: acc.potassium_mg + (n.potassium_mg ?? 0),
            };
        }, {
            serving_size_description: '',
            serving_size_imperial: 0, serving_size_metric: 0, calories: 0,
            total_fat_g: 0, saturated_fat_g: 0, trans_fat_g: 0,
            cholesterol_mg: 0, sodium_mg: 0, total_carbs_g: 0,
            fiber_g: 0, total_sugar_g: 0, added_sugar_g: 0,
            protein_g: 0, vitamin_d_mcg: 0, calcium_mg: 0,
            iron_mg: 0, potassium_mg: 0,
        } as INutrition);
    }, [activeSelectedWeekKey, dailyLogItems]);

    const selectedWeekLabel = useMemo(() => {
        if (!activeSelectedWeekKey) return null;

        const weekStart = fromISODate(activeSelectedWeekKey);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        const clampedStart = weekStart < rangeStart ? rangeStart : weekStart;
        const clampedEnd = weekEnd > rangeEnd ? rangeEnd : weekEnd;
        return `Total for ${formatDateRange(clampedStart, clampedEnd, 'week')}`;
    }, [activeSelectedWeekKey, rangeEnd, rangeStart]);

    const selectedSummaryNutrition: INutrition | null = useMemo(() => {
        const isWeekSummary = viewMode === 'week' && selectedSummaryKey === weekSummaryKey;
        const isMonthSummary = viewMode === 'month' && selectedSummaryKey === monthSummaryKey;
        if (!isWeekSummary && !isMonthSummary) return null;

        const summaryItems = dailyLogItems.filter(i => i.nutrition);
        if (summaryItems.length === 0) return null;

        return summaryItems.reduce((acc, i) => {
            const n = i.nutrition!;
            return {
                serving_size_description: '',
                serving_size_imperial: acc.serving_size_imperial + (n.serving_size_imperial ?? 0),
                serving_size_metric: acc.serving_size_metric + (n.serving_size_metric ?? 0),
                calories: acc.calories + (n.calories ?? 0),
                total_fat_g: acc.total_fat_g + (n.total_fat_g ?? 0),
                saturated_fat_g: acc.saturated_fat_g + (n.saturated_fat_g ?? 0),
                trans_fat_g: acc.trans_fat_g + (n.trans_fat_g ?? 0),
                cholesterol_mg: acc.cholesterol_mg + (n.cholesterol_mg ?? 0),
                sodium_mg: acc.sodium_mg + (n.sodium_mg ?? 0),
                total_carbs_g: acc.total_carbs_g + (n.total_carbs_g ?? 0),
                fiber_g: acc.fiber_g + (n.fiber_g ?? 0),
                total_sugar_g: acc.total_sugar_g + (n.total_sugar_g ?? 0),
                added_sugar_g: acc.added_sugar_g + (n.added_sugar_g ?? 0),
                protein_g: acc.protein_g + (n.protein_g ?? 0),
                vitamin_d_mcg: acc.vitamin_d_mcg + (n.vitamin_d_mcg ?? 0),
                calcium_mg: acc.calcium_mg + (n.calcium_mg ?? 0),
                iron_mg: acc.iron_mg + (n.iron_mg ?? 0),
                potassium_mg: acc.potassium_mg + (n.potassium_mg ?? 0),
            };
        }, {
            serving_size_description: '',
            serving_size_imperial: 0, serving_size_metric: 0, calories: 0,
            total_fat_g: 0, saturated_fat_g: 0, trans_fat_g: 0,
            cholesterol_mg: 0, sodium_mg: 0, total_carbs_g: 0,
            fiber_g: 0, total_sugar_g: 0, added_sugar_g: 0,
            protein_g: 0, vitamin_d_mcg: 0, calcium_mg: 0,
            iron_mg: 0, potassium_mg: 0,
        } as INutrition);
    }, [dailyLogItems, monthSummaryKey, selectedSummaryKey, viewMode, weekSummaryKey]);

    const selectedSummaryLabel = useMemo(() => {
        if (viewMode === 'week' && selectedSummaryKey === weekSummaryKey) {
            return `Total for ${formatDateRange(rangeStart, rangeEnd, 'week')}`;
        }
        if (viewMode === 'month' && selectedSummaryKey === monthSummaryKey) {
            return `Total for ${formatDateRange(rangeStart, rangeEnd, 'month')}`;
        }
        return null;
    }, [monthSummaryKey, rangeEnd, rangeStart, selectedSummaryKey, viewMode, weekSummaryKey]);

    const panelNutrition = selectedItem?.nutrition ?? selectedDateNutrition ?? selectedWeekNutrition ?? selectedSummaryNutrition;
    const panelLabel = selectedItem
        ? resolveDailyLogEntryLabel(selectedItem) ?? 'Selected Entry'
        : selectedDateKey
            ? `Total for ${selectedDateKey}`
            : selectedWeekLabel ?? selectedSummaryLabel;

    const selectedFood = selectedItem?.food_id != null
        ? foods.find(f => f.id === selectedItem.food_id)
        : undefined;

    // When a food item is selected, look up the food's nutrition alternatives
    // so the user can switch between serving size views in the panel.
    const selectedFoodAlternatives = selectedFood
        ? selectedFood.nutrition_alternatives
        : undefined;

    // For week selection in month view, count days with calories > 0
    let weekDvDivisor: number | undefined = undefined;
    if (viewMode === 'month' && activeSelectedWeekKey && !selectedItem && !selectedDateKey) {
        const weekDates = Array.from({ length: 7 }, (_, i) => {
            const d = new Date(fromISODate(activeSelectedWeekKey));
            d.setDate(d.getDate() + i);
            return toISODate(d);
        });
        weekDvDivisor = weekDates.filter(date => {
            return dailyLogItems.some(i => i.date === date && i.nutrition && (i.nutrition.calories ?? 0) > 0);
        }).length;
        if (weekDvDivisor === 0) weekDvDivisor = undefined;
    }

    // -- Add form --
    const [showAddForm, setShowAddForm] = useState(false);
    const [addForm, setAddForm] = useState<IDailyLogItem>(() => ({
        ...new DailyLogItem(),
        date: toISODate(anchorDate),
    }));
    const [showPickerDialog, setShowPickerDialog] = useState(false);
    const [pickerTarget, setPickerTarget] = useState<'add' | 'edit' | null>(null);
    const [pickerSource, setPickerSource] = useState<EntrySource>('recipe');
    const [pickerSelectedRowId, setPickerSelectedRowId] = useState<number | null>(null);

    const getSelectedEntryId = (entry: IDailyLogItem): number | null => {
        return getEntrySource(entry) === 'food' ? (entry.food_id ?? null) : (entry.recipe_id ?? null);
    };

    const applyPickedEntry = (entry: IDailyLogItem, source: EntrySource, selectedId: number | null): IDailyLogItem => {
        if (source === 'food') {
            const food = selectedId != null ? foods.find(f => f.id === selectedId) : undefined;
            return {
                ...entry,
                food_id: selectedId,
                recipe_id: null,
                food_serving_id: getDefaultServingId(food),
            };
        }
        return { ...entry, recipe_id: selectedId, food_id: null, food_serving_id: null };
    };

    const openEntryPicker = (target: 'add' | 'edit', entry: IDailyLogItem) => {
        const source = getEntrySource(entry);
        setPickerTarget(target);
        setPickerSource(source);
        setPickerSelectedRowId(getSelectedEntryId(entry));
        setShowPickerDialog(true);
    };

    const closeEntryPicker = () => {
        setShowPickerDialog(false);
        setPickerTarget(null);
    };

    const confirmEntryPicker = () => {
        if (pickerTarget === 'add') {
            setAddForm(prev => applyPickedEntry(prev, pickerSource, pickerSelectedRowId));
        } else if (pickerTarget === 'edit') {
            setEditForm(prev => (prev ? applyPickedEntry(prev, pickerSource, pickerSelectedRowId) : prev));
        }
        closeEntryPicker();
    };

    const incrementAddServings = () => {
        setAddForm(prev => ({ ...prev, servings: Number(prev.servings ?? 0) + 1 }));
    };

    const decrementAddServings = () => {
        setAddForm(prev => ({ ...prev, servings: Math.max(0, Number(prev.servings ?? 0) - 1) }));
    };

    const handleAdd = async () => {
        if (!canWrite) return;
        const newItem = await addDailyLogItem(addForm);
        if (!newItem) return;

        const newItemId = newItem.id ?? null;
        setAnchorDate(new Date(`${newItem.date}T00:00:00`));
        setSelectedWeekKey(null);
        setSelectedDateKey(newItemId ? null : newItem.date);
        setSelectedItemId(newItemId);
        setShowAddForm(false);
        setAddForm({ ...new DailyLogItem(), date: toISODate(anchorDate) });
    };

    const toggleAddForm = () => {
        if (!canWrite) return;
        setAddForm(prev => ({
            ...prev,
            date: selectedDateKey ?? toISODate(anchorDate),
        }));
        setShowAddForm(true);
        setShowEditForm(false);
    };

    // -- Edit form -- (item selection only)
    const [showEditForm, setShowEditForm] = useState(false);
    const [editForm, setEditForm] = useState<IDailyLogItem | null>(null);
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);

    const incrementEditServings = () => {
        setEditForm(prev => prev ? ({ ...prev, servings: Number(prev.servings ?? 0) + 1 }) : prev);
    };

    const decrementEditServings = () => {
        setEditForm(prev => prev ? ({ ...prev, servings: Math.max(0, Number(prev.servings ?? 0) - 1) }) : prev);
    };

    const handleEditOpen = () => {
        if (!canWrite) return;
        if (!selectedItem) return;
        const food = selectedItem.food_id != null
            ? foods.find(f => f.id === selectedItem.food_id)
            : undefined;
        // DailyLogItem snapshots nutrition instead of persisting food_serving_id,
        // so match the stored serving_size_description when opening Edit.
        const matchedAlt = food?.nutrition_alternatives?.find(
            a => a.nutrition.serving_size_description === selectedItem.nutrition?.serving_size_description
        );
        const primaryAlt = food?.nutrition_alternatives?.find(a => a.is_primary);
        setEditForm({
            ...selectedItem,
            food_serving_id: selectedItem.food_id != null
                ? (matchedAlt?.id ?? primaryAlt?.id ?? null)
                : null,
        });
        setShowEditForm(true);
    };

    const handleEditSave = async () => {
        if (!canWrite) return;
        if (!editForm) return;
        await updateDailyLogItem(editForm);
        await getDailyLogItems(toISODate(rangeStart), toISODate(rangeEnd));
        setShowEditForm(false);
        setEditForm(null);
        setSelectedItemId(null);
    };

    const handleDeleteOpen = () => {
        if (!canWrite) return;
        if (!selectedItemId) return;
        setShowDeleteDialog(true);
    };

    const handleDeleteConfirm = async () => {
        if (!canWrite) return;
        if (!selectedItemId) return;
        await deleteDailyLogItem(selectedItemId);
        setSelectedItemId(null);
        setShowDeleteDialog(false);
    };

    const isAddInProgress = showAddForm;
    const isEditInProgress = showEditForm;
    const isFormInProgress = isAddInProgress || isEditInProgress;

    return (
        <DataPageLayout
            title="Daily Log"
            subtitle="Track your daily nutritional intake"
            topContent={
                !canWrite ? (
                    <Alert severity="info" sx={{ mb: 2 }}>
                        This account is read-only. Write actions are disabled.
                    </Alert>
                ) : null
            }
            controlBarLeft={
                <>
                    <Stack direction="row" spacing={0}>
                        {(['day', 'week', 'month'] as ViewMode[]).map(mode => (
                            <Button
                                key={mode}
                                variant={viewMode === mode ? 'contained' : 'outlined'}
                                size="small"
                                onClick={() => setViewMode(mode)}
                                sx={{
                                    textTransform: 'capitalize',
                                    borderRadius: 0,
                                    '&:first-of-type': { borderRadius: '4px 0 0 4px' },
                                    '&:last-of-type': { borderRadius: '0 4px 4px 0' },
                                }}
                            >
                                {mode}
                            </Button>
                        ))}
                    </Stack>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <IconButton size="small" onClick={() => navigatePeriod(-1)}><MdChevronLeft size={22} /></IconButton>
                        <Typography variant="body1" sx={{ minWidth: 200, textAlign: 'center', fontWeight: 500 }}>
                            {formatDateRange(rangeStart, rangeEnd, viewMode)}
                        </Typography>
                        <IconButton size="small" onClick={() => navigatePeriod(1)}><MdChevronRight size={22} /></IconButton>
                    </Box>
                    <Button size="small" variant="outlined" onClick={goToToday} sx={{ textTransform: 'none' }}>
                        Today
                    </Button>
                </>
            }
            controlBarRight={
                <Stack direction="row" spacing={2} justifyContent="center">
                    <Button
                        variant="contained"
                        color="success"
                        startIcon={<MdAddCircleOutline />}
                        onClick={toggleAddForm}
                        disabled={!canWrite || isFormInProgress}
                    >
                        Add
                    </Button>
                    <Button
                        variant="contained"
                        color="warning"
                        startIcon={<MdEdit />}
                        disabled={!canWrite || isFormInProgress || !selectedItemId}
                        onClick={handleEditOpen}
                    >
                        Edit
                    </Button>
                    <Button
                        variant="contained"
                        color="error"
                        startIcon={<MdRemoveCircleOutline />}
                        disabled={!canWrite || isFormInProgress || !selectedItemId}
                        onClick={handleDeleteOpen}
                    >
                        Delete
                    </Button>
                </Stack>
            }
            aboveMain={
                <>
                    {/* ── Add form ── */}
                    {showAddForm && (
                        <DailyLogEntryForm
                            title="Add Entry"
                            entry={addForm}
                            selectedFood={addForm.food_id != null ? foods.find(f => f.id === addForm.food_id) : undefined}
                            selectedEntryLabel={resolveDailyLogEntryLabel(addForm)}
                            onOpenEntryPicker={() => openEntryPicker('add', addForm)}
                            onEntryChange={(updater) => setAddForm(prev => updater(prev))}
                            onIncrementServings={incrementAddServings}
                            onDecrementServings={decrementAddServings}
                            onSave={handleAdd}
                            onCancel={() => setShowAddForm(false)}
                            readOnly={!canWrite}
                        />
                    )}

                    {/* ── Edit form ── */}
                    {showEditForm && editForm && (
                        <DailyLogEntryForm
                            title="Edit Entry"
                            entry={editForm}
                            selectedFood={editForm.food_id != null ? foods.find(f => f.id === editForm.food_id) : undefined}
                            selectedEntryLabel={resolveDailyLogEntryLabel(editForm)}
                            onOpenEntryPicker={() => openEntryPicker('edit', editForm)}
                            onEntryChange={(updater) => setEditForm(prev => (prev ? updater(prev) : prev))}
                            onIncrementServings={incrementEditServings}
                            onDecrementServings={decrementEditServings}
                            onSave={handleEditSave}
                            onCancel={() => setShowEditForm(false)}
                            readOnly={!canWrite}
                        />
                    )}
                </>
            }
            main={
                <>
                    <Box sx={{ overflowX: 'auto', border: '1px solid', borderColor: 'divider', borderRadius: 1.5, boxShadow: '0 2px 12px 0 rgba(0,0,0,0.07)' }}>
                        <DailyLogTable
                            viewMode={viewMode}
                            rangeStart={rangeStart}
                            rangeEnd={rangeEnd}
                            selectedWeekKey={activeSelectedWeekKey}
                            setSelectedWeekKey={handleSelectWeek}
                            selectedDateKey={selectedDateKey}
                            setSelectedDateKey={handleSelectDate}
                            selectedItemId={selectedItemId}
                            setSelectedItemId={handleSelectItem}
                            selectedSummaryKey={selectedSummaryKey}
                            setSelectedSummaryKey={handleSelectSummary}
                        />
                    </Box>
                    <Dialog
                        open={showPickerDialog}
                        onClose={closeEntryPicker}
                        maxWidth="lg"
                        fullWidth
                        aria-labelledby="daily-log-picker-dialog-title"
                    >
                        <DialogTitle id="daily-log-picker-dialog-title">
                            Select {pickerSource === 'food' ? 'Food' : 'Recipe'}
                        </DialogTitle>
                        <DialogContent>
                            <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
                                <Button
                                    variant={pickerSource === 'food' ? 'contained' : 'outlined'}
                                    size="small"
                                    onClick={() => {
                                        setPickerSource('food');
                                        setPickerSelectedRowId(null);
                                    }}
                                >
                                    Foods
                                </Button>
                                <Button
                                    variant={pickerSource === 'recipe' ? 'contained' : 'outlined'}
                                    size="small"
                                    onClick={() => {
                                        setPickerSource('recipe');
                                        setPickerSelectedRowId(null);
                                    }}
                                >
                                    Recipes
                                </Button>
                            </Stack>
                            {pickerSource === 'food' ? (
                                <FoodPickerTable
                                    selectedRowId={pickerSelectedRowId}
                                    setSelectedRowId={setPickerSelectedRowId}
                                />
                            ) : (
                                <RecipePickerTable
                                    selectedRowId={pickerSelectedRowId}
                                    setSelectedRowId={setPickerSelectedRowId}
                                />
                            )}
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={closeEntryPicker}>Cancel</Button>
                            <Button variant="contained" onClick={confirmEntryPicker} disabled={pickerSelectedRowId == null}>
                                Select
                            </Button>
                        </DialogActions>
                    </Dialog>
                    <Dialog
                        open={showDeleteDialog}
                        onClose={() => setShowDeleteDialog(false)}
                        aria-labelledby="daily-log-delete-dialog-title"
                        aria-describedby="daily-log-delete-dialog-description"
                    >
                        <DialogTitle id="daily-log-delete-dialog-title">
                            Delete Entry?
                        </DialogTitle>
                        <DialogContent>
                            <DialogContentText id="daily-log-delete-dialog-description">
                                This will permanently remove the selected daily log entry. This action cannot be undone.
                            </DialogContentText>
                        </DialogContent>
                        <DialogActions>
                            <Button onClick={() => setShowDeleteDialog(false)}>
                                Cancel
                            </Button>
                            <Button color="error" variant="contained" onClick={handleDeleteConfirm}>
                                Delete
                            </Button>
                        </DialogActions>
                    </Dialog>
                </>
            }
            sidebar={
                <>
                    {panelLabel && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', mb: 1, fontWeight: 500 }}>
                            {panelLabel}
                        </Typography>
                    )}
                    <NutritionLabel nutrition={panelNutrition} nutritionAlternatives={selectedFoodAlternatives} dvDivisor={weekDvDivisor} pricePerServing={selectedItem?.price && selectedItem.servings ? selectedItem.price / selectedItem.servings : null} />
                </>
            }
        />
    );
}

export default DailyLogPage;