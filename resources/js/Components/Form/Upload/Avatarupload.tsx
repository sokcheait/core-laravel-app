import { ClipboardEvent, DragEvent, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, Camera, Eye, Pencil, User, X } from 'lucide-react';
import useT from '@/hooks/useT';
import FileLightbox from './Filelightbox';
import ImageEditorModal from './Imageeditormodal';
import UploadProgress from './Uploadprogress';
import { css, EXIT_MS } from './animations';
import {
    downloadFile,
    formatAccept,
    formatBytes,
    matchesAccept,
    type AvatarShape,
    type AvatarSize,
    type AvatarUploadProps,
    type UploadStatus,
} from './types';

const SIZE: Record<AvatarSize, string> = { sm: 'size-20', md: 'size-28', lg: 'size-36', xl: 'size-48' };

/** Inner image radius (percent so it scales with the size) and SVG ring radius (viewBox 0..100) */
const INNER: Record<AvatarShape, string> = { circle: 'rounded-full', rounded: 'rounded-[22%]', square: 'rounded-[6%]' };
const RING_RX: Record<AvatarShape, number> = { circle: 50, rounded: 24, square: 8 };

const PULSE_RADIUS: Record<AvatarShape, string> = { circle: '9999px', rounded: '24%', square: '8%' };

const BG = {
    idle: 'bg-[#64605e]',
    uploading: 'bg-[#64605e]',
    success: 'bg-[#369763]',
    error: 'bg-[#c44e47]',
};
const STROKE = {
    idle: 'stroke-transparent',
    uploading: 'stroke-indigo-500',
    success: 'stroke-[#369763]',
    error: 'stroke-[#c44e47]',
};

const roundButton =
    'grid size-[1.625rem] shrink-0 place-items-center rounded-full bg-[#292625] text-white outline-none transition duration-200 hover:ring-2 hover:ring-white/80 focus-visible:ring-2 focus-visible:ring-white/80 active:scale-90 disabled:cursor-not-allowed disabled:opacity-60';

/** Ring drawn around the avatar; pathLength=100 makes the dash maths the same for every shape */
function Ring({ shape, className, progress, width = 3 }: { shape: AvatarShape; className: string; progress?: number; width?: number }) {
    const common = {
        fill: 'none',
        strokeWidth: width,
        pathLength: 100,
        strokeLinecap: 'round' as const,
    };
    const dash =
        progress === undefined ? {} : { strokeDasharray: 100, strokeDashoffset: 100 - Math.min(Math.max(progress, 0), 100) };

    return shape === 'circle' ? (
        <circle cx="50" cy="50" r="48" className={className} {...common} {...dash} />
    ) : (
        <rect x="2" y="2" width="96" height="96" rx={RING_RX[shape]} className={className} {...common} {...dash} />
    );
}

export default function AvatarUpload({
    className,
    label,
    hint,
    error,
    required,
    disabled,
    accept = 'image/png,image/jpeg,image/webp',
    maxSizeMB = 2,
    size = 'lg',
    shape = 'circle',
    align = 'center',
    fallback,
    editable = true,
    previewable = true,
    showInfo = false,
    value,
    onChange,
    currentUrl,
    onRemoveCurrent,
    upload,
    onStatusChange,
}: AvatarUploadProps) {
    const { t } = useT();
    const id = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const ctrl = useRef<AbortController | null>(null);
    const timer = useRef<number | undefined>(undefined);

    const [status, setStatus] = useState<UploadStatus | undefined>();
    const [fileUrl, setFileUrl] = useState<string | null>(null);
    const [hiddenUrl, setHiddenUrl] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const [shake, setShake] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [localError, setLocalError] = useState<string | null>(null);
    const [editing, setEditing] = useState(false);
    const [viewing, setViewing] = useState(false);

    const uploadRef = useRef(upload);
    uploadRef.current = upload;
    const statusCbRef = useRef(onStatusChange);
    statusCbRef.current = onStatusChange;

    // Preview URL for the chosen file
    useEffect(() => {
        if (!value) return setFileUrl(null);
        const url = URL.createObjectURL(value);
        setFileUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [value]);

    useEffect(() => setHiddenUrl(null), [currentUrl]);

    useEffect(
        () => () => {
            window.clearTimeout(timer.current);
            ctrl.current?.abort();
        },
        [],
    );

    // Shake resets itself
    useEffect(() => {
        if (!shake) return;
        const tid = window.setTimeout(() => setShake(false), 450);
        return () => window.clearTimeout(tid);
    }, [shake]);

    const saved = currentUrl && currentUrl !== hiddenUrl ? currentUrl : null;
    const src = fileUrl ?? saved;
    const state = status?.state ?? (value ? 'idle' : saved ? 'success' : 'idle');
    const canAdd = !disabled;

    const message = error ?? localError ?? undefined;
    const fail = (msg: string | null) => {
        setLocalError(msg);
        if (msg) setShake(true);
    };

    // Shake once when an upload fails
    const prevError = useRef(false);
    useEffect(() => {
        const failed = status?.state === 'error';
        if (failed && !prevError.current) setShake(true);
        prevError.current = failed;
    }, [status]);

    /* ---------- upload ---------- */
    const update = (file: File, s: UploadStatus) => {
        setStatus(s);
        statusCbRef.current?.(file, s);
    };

    const runUpload = async (file: File) => {
        const fn = uploadRef.current;
        if (!fn) return update(file, { state: 'success', progress: 100, label: t('Ready to upload') });

        ctrl.current?.abort();
        const c = new AbortController();
        ctrl.current = c;

        update(file, { state: 'uploading', progress: 0 });
        try {
            await fn(file, (p) => !c.signal.aborted && update(file, { state: 'uploading', progress: p }), c.signal);
            if (c.signal.aborted) throw new Error(t('Upload cancelled'));
            update(file, { state: 'success', progress: 100 });
        } catch (e) {
            const msg = c.signal.aborted
                ? t('Upload cancelled')
                : e instanceof Error && e.message
                  ? e.message
                  : t('Upload failed');
            update(file, { state: 'error', progress: 0, error: msg });
        } finally {
            if (ctrl.current === c) ctrl.current = null;
        }
    };

    /* ---------- pick / remove / edit ---------- */
    const pick = (list: File[]) => {
        const file = list[0];
        if (!file || !canAdd) return;

        if (!matchesAccept(file, accept)) return fail(t('Please choose a valid image file'));
        if (file.size > maxSizeMB * 1024 * 1024) return fail(`${t('Image must be smaller than')} ${maxSizeMB} MB`);

        setLocalError(null);
        ctrl.current?.abort();
        onChange(file);
        void runUpload(file);
    };

    const clear = () => {
        ctrl.current?.abort();
        setStatus(undefined);
        setLocalError(null);
        onChange(null);
        if (saved) {
            setHiddenUrl(saved);
            onRemoveCurrent?.();
        }
    };

    /** Play the exit animation, then clear */
    const requestRemove = () => {
        if (leaving) return;
        setLeaving(true);
        timer.current = window.setTimeout(() => {
            clear();
            setLeaving(false);
        }, EXIT_MS);
    };

    const applyEdit = (edited: File) => {
        setEditing(false);
        setLocalError(null);
        ctrl.current?.abort();
        if (!value && saved) {
            setHiddenUrl(saved);
            onRemoveCurrent?.();
        }
        onChange(edited);
        void runUpload(edited);
    };

    const preview = () => {
        if (value) setViewing(true);
        else if (saved) window.open(saved, '_blank', 'noopener');
    };

    const open = () => canAdd && inputRef.current?.click();

    const onDrop = (e: DragEvent) => {
        e.preventDefault();
        setDragging(false);
        pick(Array.from(e.dataTransfer.files));
    };

    const onPaste = (e: ClipboardEvent) => {
        const pasted = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
        if (!pasted.length) return;
        e.preventDefault();
        pick(pasted);
    };

    const formats = formatAccept(accept);

    return (
        <div className={className} onPaste={onPaste}>
            <style>{css}</style>

            {label && (
                <label htmlFor={id} className={`mb-2 block text-sm font-medium text-gray-900 dark:text-gray-100 ${align === 'center' ? 'text-center' : ''}`}>
                    {label}
                    {required && (
                        <span className="ml-0.5 text-red-500" aria-hidden="true">
                            *
                        </span>
                    )}
                </label>
            )}

            <div
                onDragOver={(e) => {
                    e.preventDefault();
                    if (canAdd) setDragging(true);
                }}
                onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={onDrop}
                className={`group relative ${align === 'center' ? 'mx-auto' : ''} ${SIZE[size]} ${
                    leaving ? 'iu-out-full' : 'iu-fade'
                } ${shake ? 'iu-shake' : ''} ${dragging ? 'iu-pulse' : ''} ${disabled ? 'opacity-60' : ''}`}
                style={{ borderRadius: PULSE_RADIUS[shape] }}
            >
                {/* ring: track + progress */}
                <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 size-full" aria-hidden="true">
                    <g className={shape === 'circle' ? '-rotate-90 origin-center' : ''}>
                        <Ring shape={shape} className="stroke-black/10 dark:stroke-white/10" />
                        {(status || (!value && saved)) && (
                            <Ring
                                shape={shape}
                                width={3.5}
                                progress={status?.state === 'uploading' ? status.progress : 100}
                                className={`${STROKE[state]} transition-[stroke-dashoffset,stroke] duration-300 ease-out`}
                            />
                        )}
                    </g>
                </svg>

                {/* picture */}
                <button
                    type="button"
                    onClick={open}
                    disabled={!canAdd}
                    aria-label={src ? t('Change photo') : t('Browse')}
                    className={`absolute inset-[7px] overflow-hidden outline-none transition duration-300 focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed ${INNER[shape]} ${
                        src ? BG[state] : 'bg-white text-[#4f4f4f] dark:bg-white/10 dark:text-gray-300'
                    } ${dragging ? 'scale-105' : ''}`}
                >
                    {src ? (
                        <img
                            src={src}
                            alt={t('Image preview')}
                            className={`size-full object-cover transition duration-500 group-hover:scale-110 ${
                                state === 'uploading' ? 'opacity-70' : ''
                            } ${state === 'error' ? 'opacity-50 grayscale' : ''}`}
                        />
                    ) : fallback ? (
                        <span className="grid size-full place-items-center bg-primary-100 text-2xl font-semibold uppercase text-primary-700 dark:bg-primary-500/20 dark:text-primary-300">
                            {fallback.slice(0, 2)}
                        </span>
                    ) : (
                        <span className="grid size-full place-items-center text-[#a7a4a4]">
                            <User className="size-1/2" strokeWidth={1.5} />
                        </span>
                    )}

                    {/* hover / drag overlay */}
                    {canAdd && (
                        <span
                            className={`absolute inset-0 grid place-items-center bg-black/45 text-white transition-opacity duration-300 ${
                                dragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                            }`}
                        >
                            <span className="flex flex-col items-center gap-1 text-xs font-semibold">
                                <Camera className={`size-6 ${dragging ? 'iu-bounce' : ''}`} />
                                {dragging ? t('Drop to upload') : src ? t('Change') : t('Upload')}
                            </span>
                        </span>
                    )}
                </button>

                {/* remove: top-left */}
                {src && !disabled && (
                    <button
                        type="button"
                        onClick={requestRemove}
                        aria-label={t('Remove')}
                        title={t('Remove')}
                        className={`${roundButton} iu-in absolute left-0 top-0 hover:rotate-90`}
                    >
                        <X className="size-3.5" strokeWidth={3} />
                    </button>
                )}

                {/* edit: top-right */}
                {src && editable && !disabled && (
                    <button
                        type="button"
                        onClick={() => setEditing(true)}
                        aria-label={t('Edit image')}
                        title={t('Edit image')}
                        className={`${roundButton} iu-in absolute right-0 top-0 hover:-translate-y-0.5`}
                    >
                        <Pencil className="size-3.5" strokeWidth={2.5} />
                    </button>
                )}

                {/* preview: bottom-left */}
                {src && previewable && (
                    <button
                        type="button"
                        onClick={preview}
                        aria-label={t('Preview')}
                        title={t('Preview')}
                        className={`${roundButton} iu-in absolute bottom-0 left-0 hover:scale-110`}
                    >
                        <Eye className="size-3.5" strokeWidth={2.5} />
                    </button>
                )}

                {/* status: bottom-right */}
                {value && status && status.state !== 'idle' && (
                    <div className="absolute bottom-0 right-0 rounded-full bg-[#292625] p-0.5">
                        <UploadProgress
                            status={status}
                            disabled={disabled}
                            onCancel={() => ctrl.current?.abort()}
                            onRetry={() => void runUpload(value)}
                        />
                    </div>
                )}
            </div>

            <input
                ref={inputRef}
                id={id}
                type="file"
                accept={accept}
                disabled={disabled}
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                    pick(Array.from(e.target.files ?? []));
                    e.target.value = '';
                }}
            />

            {/* captions */}
            <div className={align === 'center' ? 'text-center' : ''}>
                {showInfo && value && (
                    <p className="iu-fade mt-3 truncate text-sm text-gray-600 dark:text-gray-300">
                        {value.name} · {formatBytes(value.size)}
                    </p>
                )}

                {message ? (
                    <p key={message} role="alert" className={`iu-down mt-2 inline-flex items-center gap-1.5 text-sm text-[#c44e47]`}>
                        <AlertCircle className="size-4 shrink-0" />
                        {message}
                    </p>
                ) : status?.state === 'error' ? (
                    <p role="alert" className="iu-down mt-2 inline-flex items-center gap-1.5 text-sm text-[#c44e47]">
                        <AlertCircle className="size-4 shrink-0" />
                        {status.error}
                    </p>
                ) : (
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                        {hint ?? `${formats} ${t('up to')} ${maxSizeMB} MB`}
                    </p>
                )}
            </div>

            {viewing && value && (
                <FileLightbox file={value} onClose={() => setViewing(false)} onDownload={() => downloadFile(value)} />
            )}

            {editing && src && (
                <ImageEditorModal
                    src={src}
                    fileName={value?.name ?? saved?.split('?')[0].split('/').pop() ?? 'avatar.jpg'}
                    mime={value?.type ?? 'image/jpeg'}
                    maxBytes={maxSizeMB * 1024 * 1024}
                    onCancel={() => setEditing(false)}
                    onDone={applyEdit}
                />
            )}
        </div>
    );
}