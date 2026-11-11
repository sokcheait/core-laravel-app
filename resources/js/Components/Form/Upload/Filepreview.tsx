import { DragEvent, useEffect, useState } from 'react';
import { Download, Eye, File as FileIcon, FileText, Pencil, X } from 'lucide-react';
import useT from '@/hooks/useT';
import UploadProgress from './Uploadprogress';
import { formatBytes, type UploadState, type UploadStatus } from './types';

const ROW: Record<UploadState, string> = {
    idle: 'bg-[#64605e]',
    uploading: 'bg-[#64605e]',
    success: 'bg-[#369763]',
    error: 'bg-[#c44e47]',
};

/* Thin progress strip along the bottom of the row */
const STRIP: Record<UploadState, string> = {
    idle: 'bg-transparent',
    uploading: 'bg-indigo-400',
    success: 'bg-[#5fd08f]',
    error: 'bg-[#ff8f88]',
};

/* Small round action button on the right of the row */
const action =
    'grid size-[1.625rem] shrink-0 place-items-center rounded-full bg-black/25 text-white outline-none transition duration-200 hover:-translate-y-0.5 hover:bg-black/40 focus-visible:ring-2 focus-visible:ring-white/80 active:scale-90';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp)$/i;

/** File name from a saved URL: https://x.com/a/b%20c.png?v=1 -> "b c.png" */
export const nameFromUrl = (url: string) => {
    const last = url.split('?')[0].split('/').pop() ?? '';
    try {
        return decodeURIComponent(last) || 'file';
    } catch {
        return last || 'file';
    }
};

interface Props {
    /** A file picked in the browser... */
    file?: File;
    /** ...or a file already saved on the server */
    url?: string;
    /** Position in the list (used to stagger the enter animation) */
    index?: number;
    status?: UploadStatus;
    disabled?: boolean;
    /** Playing the exit animation */
    leaving?: boolean;
    dragging?: boolean;
    draggable?: boolean;
    onRemove: () => void;
    onCancel?: () => void;
    onRetry?: () => void;
    /** Each button shows only when its handler is provided */
    onPreview?: () => void;
    onDownload?: () => void;
    onEdit?: () => void;
    onDragStart?: (e: DragEvent) => void;
    onDragEnter?: (e: DragEvent) => void;
    onDragEnd?: () => void;
}

export default function FilePreview({
    file,
    url,
    index = 0,
    status,
    disabled,
    leaving,
    dragging,
    draggable,
    onRemove,
    onCancel,
    onRetry,
    onPreview,
    onDownload,
    onEdit,
    onDragStart,
    onDragEnter,
    onDragEnd,
}: Props) {
    const { t } = useT();
    const [blobThumb, setBlobThumb] = useState<string | null>(null);

    // Thumbnail for picked images only; revoke on unmount / file change
    useEffect(() => {
        if (!file || !file.type.startsWith('image/')) return setBlobThumb(null);
        const u = URL.createObjectURL(file);
        setBlobThumb(u);
        return () => URL.revokeObjectURL(u);
    }, [file]);

    const name = file?.name ?? nameFromUrl(url ?? '');
    const thumb = file ? blobThumb : url && IMAGE_EXT.test(name) ? url : null;

    // Saved files have no upload status: show them as done (green)
    const state: UploadState = file ? (status?.state ?? 'idle') : 'success';
    const sub = !file
        ? t('Saved')
        : state === 'success'
          ? (status?.label ?? t('Upload complete'))
          : state === 'error'
            ? (status?.error ?? t('Upload failed'))
            : state === 'uploading'
              ? `${t('Uploading')} ${Math.round(status?.progress ?? 0)}%`
              : formatBytes(file.size);

    const Icon = file?.type === 'application/pdf' || name.toLowerCase().endsWith('.pdf') ? FileText : FileIcon;

    return (
        <li
            draggable={draggable}
            onDragStart={onDragStart}
            onDragEnter={onDragEnter}
            onDragEnd={onDragEnd}
            title={draggable ? t('Drag to reorder') : undefined}
            style={leaving ? undefined : { animationDelay: `${Math.min(index, 6) * 40}ms` }}
            className={`relative mb-2 flex items-center gap-2.5 overflow-hidden rounded-xl p-2 transition duration-300 last:mb-0 ${
                ROW[state]
            } ${draggable ? 'cursor-grab active:cursor-grabbing' : ''} ${
                dragging ? 'scale-[.98] opacity-60' : ''
            } ${leaving ? 'iu-out' : 'iu-in'}`}
        >
            {!disabled && (
                <button
                    type="button"
                    onClick={onRemove}
                    aria-label={t('Remove')}
                    className="iu-pop grid size-[1.625rem] shrink-0 place-items-center rounded-full bg-[#292625] text-white outline-none transition duration-200 hover:rotate-90 hover:ring-2 hover:ring-white/80 focus-visible:ring-2 focus-visible:ring-white/80 active:scale-90"
                >
                    <X className="size-3.5" strokeWidth={3} />
                </button>
            )}

            {thumb ? (
                <img
                    src={thumb}
                    alt=""
                    draggable={false}
                    className={`size-10 shrink-0 rounded-md object-cover transition duration-300 hover:scale-110 ${
                        state === 'error' ? 'opacity-50 grayscale' : ''
                    }`}
                />
            ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-black/20 text-white/80 transition duration-300 hover:scale-110">
                    <Icon className="size-5" />
                </span>
            )}

            <div className="min-w-0 flex-1 leading-tight text-white">
                <p className="truncate text-sm font-semibold">{name}</p>
                {/* key re-triggers the fade whenever the status text changes */}
                <p
                    key={state}
                    className={`iu-fade mt-0.5 truncate text-xs font-semibold ${
                        state === 'idle' ? 'text-white/50' : 'text-white/80'
                    }`}
                >
                    {sub}
                </p>
            </div>

            {onPreview && (
                <button
                    type="button"
                    onClick={onPreview}
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label={t('Preview')}
                    title={t('Preview')}
                    className={action}
                >
                    <Eye className="size-3.5" strokeWidth={2.5} />
                </button>
            )}

            {onDownload && (
                <button
                    type="button"
                    onClick={onDownload}
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label={t('Download')}
                    title={t('Download')}
                    className={action}
                >
                    <Download className="size-3.5" strokeWidth={2.5} />
                </button>
            )}

            {onEdit && !disabled && (
                <button
                    type="button"
                    onClick={onEdit}
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label={t('Edit image')}
                    title={t('Edit image')}
                    className={action}
                >
                    <Pencil className="size-3.5" strokeWidth={2.5} />
                </button>
            )}

            {file && onCancel && onRetry && (
                <UploadProgress status={status} disabled={disabled} onCancel={onCancel} onRetry={onRetry} />
            )}

            {/* progress / result strip */}
            {state !== 'idle' && (
                <div className="absolute inset-x-0 bottom-0 h-1 bg-black/20">
                    <div
                        className={`h-full transition-[width,background-color] duration-300 ease-out ${STRIP[state]} ${
                            state === 'uploading' ? 'iu-stripe' : ''
                        }`}
                        style={{ width: `${state === 'uploading' ? (status?.progress ?? 0) : 100}%` }}
                    />
                </div>
            )}
        </li>
    );
}