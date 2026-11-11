import { Check, RotateCw, X } from 'lucide-react';
import useT from '@/hooks/useT';
import type { UploadStatus } from './types';

/** Circular progress ring (FilePond style) */
export function Ring({ value, className = '' }: { value: number; className?: string }) {
    const r = 11;
    const c = 2 * Math.PI * r;
    return (
        <svg viewBox="0 0 26 26" className={`size-full -rotate-90 ${className}`} aria-hidden="true">
            <circle cx="13" cy="13" r={r} fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="2.5" />
            <circle
                cx="13"
                cy="13"
                r={r}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={c}
                strokeDashoffset={c * (1 - Math.min(Math.max(value, 0), 100) / 100)}
                className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
        </svg>
    );
}

interface Props {
    status?: UploadStatus;
    disabled?: boolean;
    onCancel: () => void;
    onRetry: () => void;
}

/** Right-hand status button: ring (click = cancel) / check / retry */
export default function UploadProgress({ status, disabled, onCancel, onRetry }: Props) {
    const { t } = useT();
    if (!status || status.state === 'idle') return null;

    const base = 'relative grid size-[1.625rem] shrink-0 place-items-center rounded-full bg-black/25 text-white';
    const interactive =
        'outline-none transition hover:bg-black/40 focus-visible:ring-2 focus-visible:ring-white/80 active:scale-90 disabled:cursor-not-allowed';

    if (status.state === 'uploading') {
        return (
            <button
                type="button"
                onClick={onCancel}
                disabled={disabled}
                aria-label={`${t('Cancel upload')} (${Math.round(status.progress)}%)`}
                title={t('Cancel upload')}
                className={`${base} ${interactive} group`}
            >
                <span className="absolute inset-0">
                    <Ring value={status.progress} />
                </span>
                <X className="size-2.5 opacity-0 transition-opacity group-hover:opacity-100" strokeWidth={4} />
            </button>
        );
    }

    if (status.state === 'success') {
        return (
            <span className={`${base} iu-pop`} role="img" aria-label={t('Upload complete')}>
                <Check className="size-3.5" strokeWidth={3.5} />
            </span>
        );
    }

    return (
        <button
            type="button"
            onClick={onRetry}
            disabled={disabled}
            aria-label={t('Retry')}
            title={t('Retry')}
            className={`${base} ${interactive} iu-pop`}
        >
            <RotateCw className="size-3.5" strokeWidth={3} />
        </button>
    );
}