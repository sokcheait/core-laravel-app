import { DragEvent, useEffect, useRef, useState } from 'react';
import FilePreview, { nameFromUrl } from './Filepreview';
import { EXIT_MS } from './animations';
import { fileKey, isEditable, isPreviewable, type UploadStatus } from './types';

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

interface Props {
    files: File[];
    statuses: Map<string, UploadStatus>;
    disabled?: boolean;
    /** Enable drag-to-reorder */
    reorderable?: boolean;
    onReorder: (files: File[]) => void;
    onRemove: (file: File) => void;
    onCancel: (file: File) => void;
    onRetry: (file: File) => void;
    /** Open the editor for this file (images only) */
    onEdit?: (file: File) => void;
    /** Preview (images and PDFs) */
    onPreview?: (file: File) => void;
    onDownload?: (file: File) => void;

    /** Files already saved on the server, shown before the new ones */
    savedUrls?: string[];
    onRemoveSaved?: (url: string) => void;
    onEditSaved?: (url: string) => void;
    onPreviewSaved?: (url: string) => void;
    onDownloadSaved?: (url: string) => void;

    /** Lets the dropzone know a drag started inside the list (so it isn't treated as a file drop) */
    dragFileRef?: React.MutableRefObject<File | null>;
}

export default function FileList({
    files,
    statuses,
    disabled,
    reorderable,
    onReorder,
    onRemove,
    onCancel,
    onRetry,
    onEdit,
    onPreview,
    onDownload,
    savedUrls = [],
    onRemoveSaved,
    onEditSaved,
    onPreviewSaved,
    onDownloadSaved,
    dragFileRef,
}: Props) {
    const localRef = useRef<File | null>(null);
    const dragFile = dragFileRef ?? localRef;
    const [draggingKey, setDraggingKey] = useState<string | null>(null);
    const [leaving, setLeaving] = useState<Set<string>>(new Set());
    const timers = useRef<number[]>([]);

    useEffect(() => {
        const list = timers.current;
        return () => list.forEach((id) => window.clearTimeout(id));
    }, []);

    const canDrag = !!reorderable && !disabled && files.length > 1;

    /** Play the exit animation first, then run the real removal */
    const runRemoveRef = useRef<Record<string, () => void>>({});
    const requestRemove = (key: string, run: () => void) => {
        if (leaving.has(key)) return;
        runRemoveRef.current[key] = run;
        setLeaving((prev) => new Set(prev).add(key));
        timers.current.push(
            window.setTimeout(() => {
                runRemoveRef.current[key]?.();
                delete runRemoveRef.current[key];
                setLeaving((prev) => {
                    const next = new Set(prev);
                    next.delete(key);
                    return next;
                });
            }, EXIT_MS),
        );
    };

    const onDragStart = (e: DragEvent, file: File) => {
        dragFile.current = file;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', file.name);
        setDraggingKey(fileKey(file));
    };

    const onDragEnter = (e: DragEvent, over: File) => {
        const from = dragFile.current;
        if (!from || fileKey(from) === fileKey(over)) return;
        e.preventDefault();
        const next = [...files];
        const a = next.findIndex((f) => fileKey(f) === fileKey(from));
        const b = next.findIndex((f) => fileKey(f) === fileKey(over));
        if (a < 0 || b < 0) return;
        next.splice(a, 1);
        next.splice(b, 0, from);
        onReorder(next);
    };

    const onDragEnd = () => {
        dragFile.current = null;
        setDraggingKey(null);
    };

    const total = savedUrls.length + files.length;

    return (
        // Height animates open / closed as files come and go
        <div
            className="grid transition-[grid-template-rows] duration-300 ease-out"
            style={{ gridTemplateRows: total ? '1fr' : '0fr' }}
        >
            <div className="min-h-0 overflow-hidden">
                <ul className="pb-2">
                    {/* saved on the server */}
                    {savedUrls.map((url, i) => {
                        const key = `url-${url}`;
                        return (
                            <FilePreview
                                key={key}
                                url={url}
                                index={i}
                                disabled={disabled}
                                leaving={leaving.has(key)}
                                onRemove={() => requestRemove(key, () => onRemoveSaved?.(url))}
                                onPreview={onPreviewSaved ? () => onPreviewSaved(url) : undefined}
                                onDownload={onDownloadSaved ? () => onDownloadSaved(url) : undefined}
                                onEdit={onEditSaved && IMAGE_EXT.test(nameFromUrl(url)) ? () => onEditSaved(url) : undefined}
                            />
                        );
                    })}

                    {/* picked in the browser */}
                    {files.map((file, i) => {
                        const key = fileKey(file);
                        const isLeaving = leaving.has(key);
                        return (
                            <FilePreview
                                key={key}
                                file={file}
                                index={savedUrls.length + i}
                                status={statuses.get(key)}
                                disabled={disabled}
                                leaving={isLeaving}
                                draggable={canDrag && !isLeaving}
                                dragging={draggingKey === key}
                                onRemove={() => requestRemove(key, () => onRemove(file))}
                                onCancel={() => onCancel(file)}
                                onRetry={() => onRetry(file)}
                                onPreview={onPreview && isPreviewable(file) ? () => onPreview(file) : undefined}
                                onDownload={onDownload ? () => onDownload(file) : undefined}
                                onEdit={onEdit && isEditable(file) ? () => onEdit(file) : undefined}
                                onDragStart={(e) => onDragStart(e, file)}
                                onDragEnter={(e) => onDragEnter(e, file)}
                                onDragEnd={onDragEnd}
                            />
                        );
                    })}
                </ul>
            </div>
        </div>
    );
}