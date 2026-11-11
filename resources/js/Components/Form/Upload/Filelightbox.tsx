import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import useT from '@/hooks/useT';
import { formatBytes } from './types';

interface Props {
    file: File;
    onClose: () => void;
    onDownload?: () => void;
}

/** Full-size image viewer (Esc or click outside to close) */
export default function FileLightbox({ file, onClose, onDownload }: Props) {
    const { t } = useT();
    const [src, setSrc] = useState<string | null>(null);

    useEffect(() => {
        const url = URL.createObjectURL(file);
        setSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        document.addEventListener('keydown', onKey);
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = prev;
        };
    }, [onClose]);

    if (typeof document === 'undefined') return null;

    const btn =
        'grid size-10 place-items-center rounded-full bg-white/10 text-white outline-none backdrop-blur transition duration-200 hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/80 active:scale-90';

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={file.name}
            onClick={onClose}
            className="iu-fade fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-black/80 p-4 backdrop-blur-sm"
        >
            <div className="absolute inset-x-0 top-0 flex items-center gap-3 px-4 pt-4 text-white" onClick={(e) => e.stopPropagation()}>
                <div className="min-w-0 flex-1 leading-tight">
                    <p className="truncate text-sm font-semibold">{file.name}</p>
                    <p className="mt-0.5 text-xs font-semibold text-white/60">{formatBytes(file.size)}</p>
                </div>
                {onDownload && (
                    <button type="button" onClick={onDownload} aria-label={t('Download')} title={t('Download')} className={btn}>
                        <Download className="size-5" />
                    </button>
                )}
                <button type="button" onClick={onClose} aria-label={t('Close')} title={t('Close')} className={`${btn} hover:rotate-90`}>
                    <X className="size-5" strokeWidth={2.5} />
                </button>
            </div>

            {src && (
                <img
                    src={src}
                    alt={file.name}
                    onClick={(e) => e.stopPropagation()}
                    className="iu-in max-h-[82vh] max-w-full rounded-xl object-contain shadow-2xl"
                />
            )}
        </div>,
        document.body,
    );
}