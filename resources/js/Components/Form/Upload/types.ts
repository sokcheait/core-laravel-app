export type UploadState = 'idle' | 'uploading' | 'success' | 'error';

export interface UploadStatus {
    state: UploadState;
    /** 0 - 100 */
    progress: number;
    error?: string;
    /** Overrides the default success text */
    label?: string;
}

/** Resolve = success, throw = fail. Report progress with onProgress(0..100). */
export type UploadFn = (file: File, onProgress: (percent: number) => void, signal: AbortSignal) => Promise<unknown>;

export interface FileUploadProps {
    /** Classes for the root element, e.g. "col-span-2" */
    className?: string;
    label?: string;
    hint?: string;
    error?: string;
    required?: boolean;
    disabled?: boolean;
    /** Same syntax as <input accept>: ".pdf,.docx,application/pdf,image/*" */
    accept?: string;
    /** Maximum size per file in MB */
    maxSizeMB?: number;
    /** Only used when `multiple` is true */
    maxFiles?: number;
    multiple?: boolean;
    /** Show the crop / rotate / filter editor (pencil button) for PNG, JPG and WebP files. Default: true */
    editable?: boolean;
    /** Show the preview (eye) button for images and PDFs. Default: true */
    previewable?: boolean;
    /** Show the download button. Default: true */
    downloadable?: boolean;
    value: File[];
    /** Files already saved on the server (edit pages). Single mode: use currentUrl */
    currentUrl?: string | null;
    currentUrls?: string[];
    /** Called when the user removes (or replaces / edits) a saved file */
    onRemoveCurrent?: (url: string) => void;
    /** Also called with the new order after a drag-to-reorder */
    onChange: (files: File[]) => void;
    /** Upload each file as soon as it is added */
    upload?: UploadFn;
    onStatusChange?: (file: File, status: UploadStatus) => void;
}

/* ---------- helpers ---------- */

/** Files are tracked by name+size+date, not object identity (form libraries often re-create File objects) */
export const fileKey = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

export const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

/** Supports extensions (.pdf), exact mime types (application/pdf) and wildcards (image/*) */
export const matchesAccept = (file: File, accept?: string) => {
    if (!accept) return true;
    const name = file.name.toLowerCase();
    return accept
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .some((rule) =>
            rule.startsWith('.')
                ? name.endsWith(rule)
                : rule.endsWith('/*')
                  ? file.type.startsWith(rule.slice(0, -1))
                  : file.type === rule,
        );
};

/** "application/pdf,.docx" -> "PDF, DOCX" */
export const formatAccept = (accept?: string) =>
    accept
        ? accept
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
              .map((s) => (s.startsWith('.') ? s.slice(1) : s.split('/')[1]?.replace('*', 'all')))
              .filter(Boolean)
              .map((s) => s.toUpperCase().replace('JPEG', 'JPG'))
              .join(', ')
        : '';

/** Files the image editor can handle */
export const isEditable = (f: File) => ['image/png', 'image/jpeg', 'image/webp'].includes(f.type);

/** Files that can be previewed: images in a lightbox, PDFs in a new tab */
export const isPreviewable = (f: File) => f.type.startsWith('image/') || f.type === 'application/pdf';

/** Save a File to disk through a temporary link */
export const downloadFile = (file: File) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';
export type AvatarShape = 'circle' | 'rounded' | 'square';

export interface AvatarUploadProps {
    className?: string;
    label?: string;
    hint?: string;
    error?: string;
    required?: boolean;
    disabled?: boolean;
    /** Same syntax as <input accept>. Default: PNG, JPG, WebP */
    accept?: string;
    /** Maximum size in MB. Default: 2 */
    maxSizeMB?: number;
    /** sm = 80px, md = 112px, lg = 144px, xl = 192px. Default: lg */
    size?: AvatarSize;
    /** circle, rounded square or square. Default: circle */
    shape?: AvatarShape;
    /** Where to place it inside its container. Default: center */
    align?: 'start' | 'center';
    /** Text shown when there is no image (e.g. initials "JD"). Default: a user icon */
    fallback?: string;
    /** Show the crop / rotate / filter editor (pencil). Default: true */
    editable?: boolean;
    /** Show the preview (eye) button. Default: true */
    previewable?: boolean;
    /** Show the file name and size under the avatar. Default: false */
    showInfo?: boolean;
    value: File | null;
    onChange: (file: File | null) => void;
    /** Image already saved on the server */
    currentUrl?: string | null;
    onRemoveCurrent?: () => void;
    /** Upload as soon as a file is chosen. Leave out to upload on form submit */
    upload?: UploadFn;
    onStatusChange?: (file: File, status: UploadStatus) => void;
}