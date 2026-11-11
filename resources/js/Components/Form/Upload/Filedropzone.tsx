import { DragEvent, useId, useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import useT from '@/hooks/useT';

interface Props {
    onFiles: (files: File[]) => void;
    accept?: string;
    /** Pretty list of formats, e.g. "PDF, DOCX" */
    formats?: string;
    maxSizeMB?: number;
    /** e.g. "2/5" */
    counter?: string;
    multiple?: boolean;
    disabled?: boolean;
    /** Shake once (e.g. after an error) */
    shake?: boolean;
    /** Ignore drops that come from an internal reorder */
    ignoreDrop?: () => boolean;
    children?: React.ReactNode;
}

export default function FileDropzone({
    onFiles,
    accept,
    formats,
    maxSizeMB,
    counter,
    multiple,
    disabled,
    shake,
    ignoreDrop,
    children,
}: Props) {
    const { t } = useT();
    const id = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);

    const onDrop = (e: DragEvent) => {
        e.preventDefault();
        setDragging(false);
        if (disabled || ignoreDrop?.()) return;
        onFiles(Array.from(e.dataTransfer.files));
    };

    return (
        <div
            onDragOver={(e) => {
                e.preventDefault();
                if (!disabled && !ignoreDrop?.()) setDragging(true);
            }}
            onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={onDrop}
            className={`rounded-3xl bg-[#f1f0ef] px-4 pb-2 pt-2 ring-2 transition duration-300 dark:bg-white/5 ${
                dragging ? 'iu-pulse scale-[1.015] ring-primary-500' : 'ring-transparent'
            } ${shake ? 'iu-shake' : ''} ${disabled ? 'opacity-60' : ''}`}
        >
            <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={disabled}
                className="flex min-h-[5.5rem] w-full cursor-pointer flex-col items-center justify-center rounded-2xl px-4 py-6 text-center text-sm text-[#4f4f4f] outline-none transition-colors hover:text-gray-900 focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed dark:text-gray-300 dark:hover:text-white"
            >
                {/* key swaps the content with a fade when dragging starts / stops */}
                {dragging ? (
                    <span key="drop" className="iu-fade flex flex-col items-center gap-1 font-medium">
                        <UploadCloud className="iu-bounce size-6 text-primary-500" />
                        {t('Drop to upload')}
                    </span>
                ) : (
                    <span key="idle" className="iu-fade flex flex-col items-center">
                        <span>
                            {t('Drag & Drop your files or')}{' '}
                            <span className="underline decoration-[#a7a4a4] decoration-1 underline-offset-2 transition-colors hover:decoration-current">
                                {t('Browse')}
                            </span>
                        </span>
                        <span className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                            {[formats, maxSizeMB ? `${t('up to')} ${maxSizeMB} MB` : '', counter]
                                .filter(Boolean)
                                .join(' · ')}
                        </span>
                    </span>
                )}
            </button>

            {children}

            <input
                ref={inputRef}
                id={id}
                type="file"
                accept={accept}
                multiple={multiple}
                disabled={disabled}
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                    onFiles(Array.from(e.target.files ?? []));
                    e.target.value = '';
                }}
            />
        </div>
    );
}