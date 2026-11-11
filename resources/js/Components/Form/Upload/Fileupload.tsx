import { ClipboardEvent, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import useT from '@/hooks/useT';
import FileDropzone from './Filedropzone';
import FileList from './Filelist';
import ImageEditorModal from './Imageeditormodal';
import FileLightbox from './Filelightbox';
import { css } from './animations';
import { downloadFile, fileKey, formatAccept, matchesAccept, type FileUploadProps, type UploadStatus } from './types';

/**
 * Generic file upload (no dependency): drag & drop, browse, paste,
 * per-file progress / cancel / retry, drag-to-reorder.
 *
 * <FileUpload
 *   multiple
 *   accept=".pdf,.docx,image/*"
 *   maxSizeMB={10}
 *   maxFiles={5}
 *   value={files}
 *   onChange={setFiles}
 *   upload={(file, onProgress, signal) => api.upload(file, { onProgress, signal })}
 * />
 */
export default function FileUpload({
    className,
    label,
    hint,
    error,
    required,
    disabled,
    accept,
    maxSizeMB = 10,
    maxFiles,
    multiple,
    editable = true,
    previewable = true,
    downloadable = true,
    currentUrl,
    currentUrls,
    onRemoveCurrent,
    value,
    onChange,
    upload,
    onStatusChange,
}: FileUploadProps) {
    const { t } = useT();
    const id = useId();

    const [statuses, setStatuses] = useState<Map<string, UploadStatus>>(new Map());
    const [localError, setLocalError] = useState<string | null>(null);
    const controllers = useRef(new Map<string, AbortController>());
    const dragFile = useRef<File | null>(null);
    const [shake, setShake] = useState(false);

    // Preview: images open in a lightbox, PDFs in a new tab
    const [viewing, setViewing] = useState<File | null>(null);
    const preview = (file: File) => {
        if (file.type.startsWith('image/')) return setViewing(file);
        const url = URL.createObjectURL(file);
        window.open(url, '_blank', 'noopener');
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };

    // Image editor: the file being edited + a preview URL for it
    const [editing, setEditing] = useState<File | null>(null);
    const [editingUrl, setEditingUrl] = useState<string | null>(null);
    const [editSrc, setEditSrc] = useState<string | null>(null);
    useEffect(() => {
        if (!editing) return setEditSrc(null);
        const url = URL.createObjectURL(editing);
        setEditSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [editing]);

    // Always call the latest callbacks without re-creating handlers
    const uploadRef = useRef(upload);
    uploadRef.current = upload;
    const statusCbRef = useRef(onStatusChange);
    statusCbRef.current = onStatusChange;

    useEffect(() => {
        const ctrls = controllers.current;
        return () => ctrls.forEach((c) => c.abort());
    }, []);

    // Files already saved on the server
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    const savedAll = [...(currentUrls ?? []), ...(currentUrl ? [currentUrl] : [])];
    const savedKey = savedAll.join('\n');
    useEffect(() => {
        setHidden(new Set());
    }, [savedKey]);
    // In single mode a newly picked file replaces the saved one
    const shownSaved = multiple || value.length === 0 ? savedAll.filter((u) => !hidden.has(u)) : [];
    const hideSaved = (url: string) => {
        setHidden((prev) => new Set(prev).add(url));
        onRemoveCurrent?.(url);
    };

    const limit = multiple ? maxFiles : 1;
    const canAdd = !disabled && (!multiple || !maxFiles || value.length + shownSaved.length < maxFiles);

    // Shake resets itself after the animation
    useEffect(() => {
        if (!shake) return;
        const id = window.setTimeout(() => setShake(false), 450);
        return () => window.clearTimeout(id);
    }, [shake]);

    /** Show / clear a validation message (shakes the panel when there is one) */
    const fail = (msg: string | null) => {
        setLocalError(msg);
        if (msg) setShake(true);
    };

    /* ---------- upload ---------- */
    const setStatus = (file: File, status: UploadStatus) => {
        const k = fileKey(file);
        setStatuses((prev) => new Map(prev).set(k, status));
        statusCbRef.current?.(file, status);
    };

    const runUpload = async (file: File) => {
        const fn = uploadRef.current;

        // No handler: you upload later (e.g. on form submit), so show the file as ready
        if (!fn) return setStatus(file, { state: 'success', progress: 100, label: t('Ready to upload') });

        const k = fileKey(file);
        controllers.current.get(k)?.abort();
        const ctrl = new AbortController();
        controllers.current.set(k, ctrl);

        setStatus(file, { state: 'uploading', progress: 0 });
        try {
            await fn(file, (p) => !ctrl.signal.aborted && setStatus(file, { state: 'uploading', progress: p }), ctrl.signal);
            if (ctrl.signal.aborted) throw new Error(t('Upload cancelled'));
            setStatus(file, { state: 'success', progress: 100 });
        } catch (e) {
            const msg = ctrl.signal.aborted
                ? t('Upload cancelled')
                : e instanceof Error && e.message
                  ? e.message
                  : t('Upload failed');
            setStatus(file, { state: 'error', progress: 0, error: msg });
        } finally {
            if (controllers.current.get(k) === ctrl) controllers.current.delete(k);
        }
    };

    const cancel = (file: File) => controllers.current.get(fileKey(file))?.abort();

    const forget = (file: File) => {
        const k = fileKey(file);
        cancel(file);
        controllers.current.delete(k);
        setStatuses((prev) => {
            if (!prev.has(k)) return prev;
            const next = new Map(prev);
            next.delete(k);
            return next;
        });
    };

    /* ---------- add / remove ---------- */
    const pick = (list: File[]) => {
        if (!list.length || !canAdd) return;

        const valid: File[] = [];
        let problem: string | null = null;

        for (const file of multiple ? list : list.slice(0, 1)) {
            if (!matchesAccept(file, accept)) problem = t('This file type is not allowed');
            else if (file.size > maxSizeMB * 1024 * 1024) problem = `${t('File must be smaller than')} ${maxSizeMB} MB`;
            else if (value.some((f) => fileKey(f) === fileKey(file))) problem = t('This file was already added');
            else valid.push(file);
        }

        let accepted = valid;
        if (valid.length) {
            if (multiple) {
                let next = [...value, ...valid];
                const room = limit ? Math.max(limit - shownSaved.length, 0) : undefined;
                if (room !== undefined && next.length > room) {
                    next = next.slice(0, room);
                    problem = `${t('Maximum number of files')}: ${limit}`;
                }
                accepted = valid.filter((f) => next.includes(f));
                onChange(next);
            } else {
                value.forEach(forget);
                shownSaved.forEach(hideSaved);
                accepted = [valid[0]];
                onChange([valid[0]]);
            }
        }

        accepted.forEach((f) => void runUpload(f));
        fail(problem);
    };

    const remove = (file: File) => {
        setLocalError(null);
        forget(file);
        onChange(value.filter((f) => fileKey(f) !== fileKey(file)));
    };

    /** The editor returned a new file: swap it in and upload it like a fresh pick */
    const applyEdit = (old: File, edited: File) => {
        setEditing(null);
        setLocalError(null);
        forget(old);
        onChange(value.map((f) => (fileKey(f) === fileKey(old) ? edited : f)));
        void runUpload(edited);
    };

    /** The editor returned a new file made from a saved one */
    const applyEditSaved = (url: string, edited: File) => {
        setEditingUrl(null);
        setLocalError(null);
        hideSaved(url);
        onChange(multiple ? [...value, edited] : [edited]);
        void runUpload(edited);
    };

    const previewSaved = (url: string) => window.open(url, '_blank', 'noopener');
    const downloadSaved = (url: string) => {
        const a = document.createElement('a');
        a.href = url;
        a.download = url.split('?')[0].split('/').pop() ?? 'file';
        a.target = '_blank';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
    };

    const onPaste = (e: ClipboardEvent) => {
        const pasted = Array.from(e.clipboardData.files);
        if (!pasted.length) return;
        e.preventDefault();
        pick(pasted);
    };

    /* ---------- summary ---------- */
    const all = value.map((f) => statuses.get(fileKey(f))).filter(Boolean) as UploadStatus[];
    const anyError = all.some((s) => s.state === 'error');
    const allSuccess = all.length > 0 && all.length === value.length && all.every((s) => s.state === 'success');
    const message = error ?? localError ?? undefined;

    // Shake once when an upload fails
    const prevError = useRef(false);
    useEffect(() => {
        if (anyError && !prevError.current) setShake(true);
        prevError.current = anyError;
    }, [anyError]);

    return (
        <div className={className} onPaste={onPaste}>
            <style>{css}</style>

            {label && (
                <label htmlFor={id} className="mb-2 block text-sm font-medium text-gray-900 dark:text-gray-100">
                    {label}
                    {required && (
                        <span className="ml-0.5 text-red-500" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>
            )}

            <FileDropzone
                onFiles={pick}
                accept={accept}
                formats={formatAccept(accept)}
                maxSizeMB={maxSizeMB}
                counter={multiple && maxFiles ? `${value.length + shownSaved.length}/${maxFiles}` : undefined}
                multiple={multiple}
                disabled={!canAdd}
                shake={shake}
                ignoreDrop={() => !!dragFile.current}
            >
                <FileList
                    files={value}
                    statuses={statuses}
                    disabled={disabled}
                    reorderable={multiple}
                    dragFileRef={dragFile}
                    onReorder={onChange}
                    onRemove={remove}
                    onCancel={cancel}
                    onRetry={(f) => void runUpload(f)}
                    onPreview={previewable ? preview : undefined}
                    onDownload={downloadable ? downloadFile : undefined}
                    onEdit={editable ? setEditing : undefined}
                    savedUrls={shownSaved}
                    onRemoveSaved={hideSaved}
                    onEditSaved={editable ? setEditingUrl : undefined}
                    onPreviewSaved={previewable ? previewSaved : undefined}
                    onDownloadSaved={downloadable ? downloadSaved : undefined}
                />
            </FileDropzone>

            {viewing && (
                <FileLightbox
                    file={viewing}
                    onClose={() => setViewing(null)}
                    onDownload={downloadable ? () => downloadFile(viewing) : undefined}
                />
            )}

            {((editing && editSrc) || editingUrl) && (
                <ImageEditorModal
                    src={editing ? (editSrc as string) : (editingUrl as string)}
                    fileName={editing?.name ?? editingUrl?.split('?')[0].split('/').pop() ?? 'image.jpg'}
                    mime={
                        editing?.type ??
                        (/\.png$/i.test(editingUrl ?? '') ? 'image/png' : /\.webp$/i.test(editingUrl ?? '') ? 'image/webp' : 'image/jpeg')
                    }
                    maxBytes={maxSizeMB * 1024 * 1024}
                    onCancel={() => {
                        setEditing(null);
                        setEditingUrl(null);
                    }}
                    onDone={(edited) => (editing ? applyEdit(editing, edited) : applyEditSaved(editingUrl as string, edited))}
                />
            )}

            {message ? (
                <p key={message} role="alert" className="iu-down mt-2 flex items-center gap-1.5 text-sm text-[#c44e47]">
                    <AlertCircle className="size-4 shrink-0" />
                    {message}
                </p>
            ) : anyError ? (
                <p role="alert" className="iu-down mt-2 flex items-center gap-1.5 text-sm text-[#c44e47]">
                    <AlertCircle className="size-4 shrink-0" />
                    {t('Some files failed to upload. Retry or remove them.')}
                </p>
            ) : allSuccess ? (
                <p className="iu-down mt-2 flex items-center gap-1.5 text-sm text-[#2b7a50] dark:text-[#5fc08c]">
                    <Check className="iu-pop size-4 shrink-0" strokeWidth={3} />
                    {all.length > 1 ? t('All files uploaded') : t('File uploaded')}
                </p>
            ) : (
                hint && <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{hint}</p>
            )}
        </div>
    );
}