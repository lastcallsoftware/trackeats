import { useRef, useState } from 'react';
import axios from 'axios';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';

export type TransferMode = 'import' | 'export';

type Props = {
    mode: TransferMode;
    onClose: () => void;
    users?: ReadonlyArray<{ id: number; username: string | null }>;
    scope?: 'catalog';
};

type SavePicker = (options: {
    suggestedName: string;
    types: Array<{ description: string; accept: Record<string, string[]> }>;
}) => Promise<FileSystemFileHandle>;

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const savePicker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;

async function transferError(error: unknown, fallback: string): Promise<string> {
    if (!axios.isAxiosError(error)) return fallback;
    let body: unknown = error.response?.data;
    if (body instanceof Blob && body.type.includes('application/json')) {
        try {
            body = JSON.parse(await body.text());
        } catch {
            return fallback;
        }
    }
    if (body && typeof body === 'object' && 'msg' in body && typeof body.msg === 'string') {
        return body.msg;
    }
    if (error.response?.status === 413) return 'The file is too large for the server.';
    if (error.response?.status === 403) return 'You do not have permission for this transfer.';
    return fallback;
}

async function saveData(endpoint: string, userId: string, filename: string) {
    // The native picker needs to run directly from the click, before fetching.
    let handle: FileSystemFileHandle | undefined;
    if (savePicker) {
        try {
            handle = await savePicker.call(window, {
                suggestedName: filename,
                types: [{ description: 'JSON data file', accept: { 'application/json': ['.json'] } }],
            });
        } catch (error) {
            if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
            // A browser may expose the picker but disallow it in the current context.
        }
    }

    const { data } = await axios.get<Blob>(endpoint, {
        params: userId ? { user_id: userId } : undefined,
        responseType: 'blob',
        timeout: 120_000,
    });
    if (handle) {
        const writable = await handle.createWritable();
        try {
            await writable.write(data);
            await writable.close();
        } catch (error) {
            await writable.abort().catch(() => undefined);
            throw error;
        }
        return;
    }

    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export default function DataTransferDialog({ mode, onClose, users, scope }: Props) {
    const [userId, setUserId] = useState('');
    const [additive, setAdditive] = useState(false);
    const [file, setFile] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const fileInput = useRef<HTMLInputElement>(null);
    const importing = mode === 'import';
    const catalog = scope === 'catalog';
    const admin = users !== undefined || catalog;
    const confirming = importing && file !== null && !success;
    const replacing = confirming && !additive;
    const importScope = admin
        ? catalog
            ? 'the shared food catalog'
            : (userId ? `${users?.find(user => String(user.id) === userId)?.username || 'Account'} (#${userId})` : 'every account in this file')
        : 'your account';
    const endpoint = catalog
        ? `/api/catalog/food/${mode}`
        : `${admin ? '/api/db' : '/api/data'}/${mode}`;
    const filename = catalog
        ? 'trackeats-catalog.json'
        : `trackeats-${admin ? (userId ? `user-${userId}` : 'all-users') : 'my-data'}.json`;

    const close = () => {
        if (busy) return;
        if (importing && success) {
            // Reset cached lists, preferences and any open editor using old record IDs.
            if (/^\/(food|recipe)\//.test(window.location.pathname)) {
                window.location.assign('/home');
            } else {
                window.location.reload();
            }
        } else {
            onClose();
        }
    };

    const transfer = async () => {
        if (busy || success || (importing && !file)) return;
        setBusy(true);
        setError('');
        try {
            if (importing && file) {
                const response = await axios.post<{ users_restored?: number }>(endpoint, file, {
                    params: {
                        user_id: userId || undefined,
                        mode: additive ? 'add' : 'replace',
                    },
                    headers: { 'Content-Type': 'application/json' },
                    timeout: 120_000,
                });
                const count = response.data.users_restored;
                setSuccess(catalog
                    ? 'Catalog foods imported successfully.'
                    : admin
                        ? `Data imported for ${count} ${count === 1 ? 'account' : 'accounts'}.`
                        : 'Your data was imported.');
            } else {
                await saveData(endpoint, userId, filename);
                setSuccess('Export ready. Check your chosen file or browser downloads.');
            }
        } catch (failure) {
            if (failure instanceof DOMException && failure.name === 'AbortError') return;
            setError(await transferError(failure, importing
                ? 'Import could not be confirmed. Check your data before trying again.'
                : 'The export could not be saved.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open onClose={close} fullWidth maxWidth="xs" aria-labelledby="data-transfer-title"
            aria-describedby={confirming ? 'data-transfer-warning' : undefined}
            slotProps={{ paper: { role: replacing ? 'alertdialog' : 'dialog' } }}>
            <DialogTitle id="data-transfer-title">
                {replacing ? (catalog ? 'Permanently replace catalog?' : 'Permanently replace existing data?') :
                    confirming ? (catalog ? 'Add to existing catalog?' : 'Add to existing data?') :
                        `${importing ? 'Import' : 'Export'} ${catalog ? 'catalog foods' : admin ? 'user data' : 'my data'}`}
            </DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    {success ? <Alert severity="success">{success}</Alert> : (
                        <>
                            {confirming && (
                                <>
                                    <Alert severity={replacing ? 'error' : 'info'} variant="outlined" role="presentation">
                                        <Typography id="data-transfer-warning" variant="body2">
                                            {replacing ? (
                                                <>
                                                    <strong>This cannot be undone.</strong> Importing will delete all existing
                                                    {catalog ? ' catalog food data in ' : ' app data for '}
                                                    <strong>{importScope}</strong> and replace it with the contents of this
                                                    file. Any changes made since the backup will be lost.
                                                </>
                                            ) : (
                                                catalog ? (
                                                    <>
                                                        Existing foods in <strong>{importScope}</strong> will stay in place.
                                                        Matching USDA foods are kept as-is; other foods may be duplicated if you import them again.
                                                    </>
                                                ) : (
                                                    <>
                                                        Existing data for <strong>{importScope}</strong> will stay in place.
                                                        Matched USDA foods and existing preferences will be kept as-is.
                                                        Other records may be duplicated if you import them again.
                                                    </>
                                                )
                                            )}
                                        </Typography>
                                    </Alert>
                                    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                                        File: <strong>{file.name}</strong>
                                    </Typography>
                                </>
                            )}
                            {!confirming && users && !catalog && (
                                <TextField select label={importing ? 'Destination' : 'Account'} value={userId} disabled={busy}
                                    onChange={(event) => {
                                        setUserId(event.target.value);
                                        setError('');
                                    }}>
                                    <MenuItem value="">{importing ? 'Match accounts from the file' : 'All accounts'}</MenuItem>
                                    {users.map((user) => (
                                        <MenuItem key={user.id} value={String(user.id)}>
                                            {user.username || 'Unnamed account'} (#{user.id})
                                        </MenuItem>
                                    ))}
                                </TextField>
                            )}
                            {!confirming && (importing ? (
                                <>
                                    <DialogContentText>
                                        {catalog
                                            ? 'Import a catalog JSON file into the shared food catalog.'
                                            : !admin
                                            ? 'Import a single-account backup into your account. The backup can come from another user or server.'
                                            : userId
                                                ? 'Import a single-account backup into the selected destination, or restore its matching account from a multi-account backup.'
                                                : 'Restore all accounts in the file. The accounts must match existing accounts on this server.'}
                                        {' '}Sign-in settings and account access will not change.
                                    </DialogContentText>
                                    <TextField select label="Import mode" value={additive ? 'add' : 'replace'}
                                        onChange={(event) => {
                                            setAdditive(event.target.value === 'add');
                                            setError('');
                                        }}>
                                        <MenuItem value="replace">{catalog ? 'Replace catalog' : 'Replace existing data'}</MenuItem>
                                        <MenuItem value="add">{catalog ? 'Add to existing catalog' : 'Add to existing data'}</MenuItem>
                                    </TextField>
                                    <Button variant="outlined" disabled={busy} onClick={() => fileInput.current?.click()}>
                                        Choose JSON file
                                    </Button>
                                    <input ref={fileInput} type="file" accept=".json,application/json" hidden
                                        onChange={(event) => {
                                            const selected = event.currentTarget.files?.[0];
                                            event.currentTarget.value = '';
                                            if (!selected) return;
                                            setFile(selected.size <= MAX_FILE_BYTES ? selected : null);
                                            setError(selected.size > MAX_FILE_BYTES ? 'Choose a file no larger than 64 MiB.' : '');
                                        }}
                                    />
                                </>
                            ) : (
                                <DialogContentText>
                                    {catalog
                                        ? 'Save the shared catalog foods in a standard TrackEats JSON export file.'
                                        : 'Save all app data in one JSON file.'} If your browser doesn't open a save dialog,
                                    it uses your download settings.
                                </DialogContentText>
                            ))}
                            {error && <Alert severity="error">{error}</Alert>}
                        </>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button key={confirming ? 'confirm-cancel' : 'cancel'} autoFocus={confirming} onClick={close} disabled={busy}>
                    {success ? 'Done' : 'Cancel'}
                </Button>
                {confirming && (
                    <Button disabled={busy} onClick={() => { setFile(null); setError(''); }}>
                        Back
                    </Button>
                )}
                {!success && (!importing || confirming) && (
                    <Button variant="contained" color={replacing ? 'error' : 'primary'} onClick={transfer}
                        loading={busy}>
                        {replacing
                            ? catalog ? 'Delete catalog and import' : 'Delete data and import'
                            : importing ? catalog ? 'Add to catalog' : 'Add data' : 'Save JSON'}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
