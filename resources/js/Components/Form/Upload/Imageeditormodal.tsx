import {
    CSSProperties,
    PointerEvent as ReactPointerEvent,
    ReactNode,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
    Check,
    Crop,
    FlipHorizontal2,
    History,
    Loader2,
    Redo2,
    RotateCcw,
    Scan,
    SlidersHorizontal,
    Undo2,
    Wand2,
    X,
} from 'lucide-react';
import useT from '@/hooks/useT';

/**
 * Image editor popup (canvas only, no dependency):
 * crop (drag the frame / corner handles), rotate left, flip horizontal,
 * free rotation, scale, finetune (brightness / contrast / saturation) and filters.
 */

interface Props {
    src: string;
    fileName: string;
    mime: string;
    /** Try to keep the edited file under this size */
    maxBytes: number;
    onCancel: () => void;
    onDone: (file: File) => void;
}

type Tool = 'crop' | 'finetune' | 'filter';
type Dial = 'rotation' | 'scale';
type Mode = 'move' | 'nw' | 'ne' | 'sw' | 'se';

/** Crop rectangle as fractions (0..1) of the rotated image */
interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface Params {
    /** quarter turns (rotate left) */
    q: number;
    flip: boolean;
    /** free rotation in degrees */
    angle: number;
    zoom: number;
    crop: Rect;
    filter: string;
    bri: number;
    con: number;
    sat: number;
}

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };
const INITIAL: Params = { q: 0, flip: false, angle: 0, zoom: 1, crop: FULL, filter: 'none', bri: 100, con: 100, sat: 100 };

const FILTERS: Record<string, { label: string; gray?: number; sepia?: number; sat?: number; bri?: number; con?: number }> = {
    none: { label: 'Original' },
    mono: { label: 'Mono', gray: 1, con: 1.05 },
    sepia: { label: 'Sepia', sepia: 0.9 },
    warm: { label: 'Warm', sepia: 0.3, sat: 1.3 },
    vivid: { label: 'Vivid', sat: 1.6, con: 1.1 },
    fade: { label: 'Fade', con: 0.85, bri: 1.1, sat: 0.8 },
};

interface FX {
    gray: number;
    sepia: number;
    sat: number;
    bri: number;
    con: number;
}

const fxOf = (p: Pick<Params, 'filter' | 'bri' | 'con' | 'sat'>): FX => {
    const f = FILTERS[p.filter] ?? FILTERS.none;
    return {
        gray: f.gray ?? 0,
        sepia: f.sepia ?? 0,
        sat: ((f.sat ?? 1) * p.sat) / 100,
        bri: ((f.bri ?? 1) * p.bri) / 100,
        con: ((f.con ?? 1) * p.con) / 100,
    };
};

const cssFilter = (fx: FX) =>
    `grayscale(${fx.gray}) sepia(${fx.sepia}) saturate(${fx.sat}) brightness(${fx.bri}) contrast(${fx.con})`;

const isNeutral = (fx: FX) => cssFilter(fx) === cssFilter(fxOf(INITIAL));

/** Fallback for browsers without ctx.filter (older Safari) */
function filterPixels(ctx: CanvasRenderingContext2D, w: number, h: number, fx: FX) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        let r = d[i];
        let g = d[i + 1];
        let b = d[i + 2];
        if (fx.gray) {
            const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            r += (l - r) * fx.gray;
            g += (l - g) * fx.gray;
            b += (l - b) * fx.gray;
        }
        if (fx.sepia) {
            const sr = 0.393 * r + 0.769 * g + 0.189 * b;
            const sg = 0.349 * r + 0.686 * g + 0.168 * b;
            const sb = 0.272 * r + 0.534 * g + 0.131 * b;
            r += (sr - r) * fx.sepia;
            g += (sg - g) * fx.sepia;
            b += (sb - b) * fx.sepia;
        }
        if (fx.sat !== 1) {
            const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            r = l + (r - l) * fx.sat;
            g = l + (g - l) * fx.sat;
            b = l + (b - l) * fx.sat;
        }
        r *= fx.bri;
        g *= fx.bri;
        b *= fx.bri;
        d[i] = (r - 128) * fx.con + 128;
        d[i + 1] = (g - 128) * fx.con + 128;
        d[i + 2] = (b - 128) * fx.con + 128;
    }
    ctx.putImageData(img, 0, 0);
}

const baseSize = (img: HTMLImageElement, q: number) =>
    q % 2 ? { w: img.naturalHeight, h: img.naturalWidth } : { w: img.naturalWidth, h: img.naturalHeight };

/** Draw the transformed image; k = output pixels per base pixel */
function drawScene(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    p: Params,
    k: number,
    base: { w: number; h: number },
) {
    ctx.save();
    ctx.scale(k, k);
    ctx.translate(base.w / 2, base.h / 2);
    ctx.rotate((p.angle * Math.PI) / 180);
    ctx.scale(p.zoom, p.zoom);
    ctx.scale(p.flip ? -1 : 1, 1);
    ctx.rotate((p.q * Math.PI) / 2);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
}

async function exportImage(img: HTMLImageElement, p: Params, mime: string, maxBytes: number): Promise<Blob> {
    const base = baseSize(img, p.q);
    const cw = p.crop.w * base.w;
    const ch = p.crop.h * base.h;
    const fx = fxOf(p);

    const render = (scale: number, quality: number) => {
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(cw * scale));
        out.height = Math.max(1, Math.round(ch * scale));
        const ctx = out.getContext('2d');
        if (!ctx) throw new Error('canvas');

        if (mime === 'image/jpeg') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, out.width, out.height);
        }

        const native = typeof (ctx as unknown as { filter?: string }).filter === 'string';
        ctx.save();
        if (native) (ctx as unknown as { filter: string }).filter = cssFilter(fx);
        ctx.translate(-p.crop.x * base.w * scale, -p.crop.y * base.h * scale);
        drawScene(ctx, img, p, scale, base);
        ctx.restore();
        if (!native && !isNeutral(fx)) filterPixels(ctx, out.width, out.height, fx);

        return new Promise<Blob | null>((resolve) => out.toBlob(resolve, mime, quality));
    };

    let scale = Math.min(1, 4096 / Math.max(cw, ch));
    let quality = 0.92;
    let blob: Blob | null = null;

    for (let i = 0; i < 6; i++) {
        blob = await render(scale, quality);
        if (!blob) throw new Error('blob');
        if (blob.size <= maxBytes) break;
        scale *= 0.85;
        quality = Math.max(0.5, quality - 0.08);
    }

    return blob as Blob;
}

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const MIN_CROP = 0.04;

const pill =
    'inline-flex divide-x divide-neutral-200 overflow-hidden rounded-full border border-neutral-200 bg-white dark:divide-white/15 dark:border-white/15 dark:bg-white/5';
const pillBtn =
    'group grid h-11 w-12 place-items-center text-neutral-800 outline-none transition duration-150 hover:bg-neutral-100 focus-visible:bg-neutral-100 active:scale-90 active:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-35 dark:text-neutral-100 dark:hover:bg-white/10 dark:active:bg-white/20';
const range = 'ie-range w-full cursor-pointer';

const css = `
@keyframes ie-fade     { from { opacity: 0; } to { opacity: 1; } }
@keyframes ie-fade-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes ie-down     { from { opacity: 0; transform: translateY(-16px); } to { opacity: 1; transform: none; } }
@keyframes ie-up       { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
@keyframes ie-left     { from { opacity: 0; transform: translateX(-22px); } to { opacity: 1; transform: none; } }
@keyframes ie-rise     { from { opacity: 0; transform: translateY(10px) scale(.92); } to { opacity: 1; transform: none; } }
@keyframes ie-panel    { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes ie-img      { from { opacity: 0; transform: scale(.93); } to { opacity: 1; transform: none; } }
@keyframes ie-pop      { 0% { transform: scale(0); } 60% { transform: scale(1.3); } 100% { transform: scale(1); } }
@keyframes ie-spin     { to { transform: rotate(360deg); } }
@keyframes ie-sheen    { from { background-position: 0% 0; } to { background-position: -250% 0; } }
@keyframes ie-breathe  { 0%, 100% { box-shadow: 0 0 0 0 rgb(245 197 24 / 0); } 50% { box-shadow: 0 0 0 7px rgb(245 197 24 / .28); } }
.ie-fade     { animation: ie-fade .28s ease backwards; }
.ie-fade-out { animation: ie-fade-out .22s ease forwards; pointer-events: none; }
.ie-down     { animation: ie-down .45s cubic-bezier(.2,.8,.2,1) .05s backwards; }
.ie-up       { animation: ie-up .45s cubic-bezier(.2,.8,.2,1) .12s backwards; }
.ie-left     { animation: ie-left .45s cubic-bezier(.2,.8,.2,1) backwards; }
.ie-rise     { animation: ie-rise .4s cubic-bezier(.2,.8,.2,1) backwards; }
.ie-panel    { animation: ie-panel .3s cubic-bezier(.2,.8,.2,1) backwards; }
.ie-img      { animation: ie-img .5s cubic-bezier(.2,.8,.2,1) backwards; }
.ie-pop      { animation: ie-pop .45s cubic-bezier(.2,.8,.2,1) backwards; }
.ie-spin     { animation: ie-spin .8s linear infinite; }
.ie-breathe  { animation: ie-breathe 2.2s ease-in-out infinite; }
.ie-done {
    background-color: #fcd53f;
    background-image: linear-gradient(110deg, transparent 35%, rgb(255 255 255 / .55) 50%, transparent 65%);
    background-size: 250% 100%;
    background-position: 100% 0;
}
.ie-done:hover:not(:disabled) { animation: ie-sheen 1.1s linear infinite; }
.ie-done[data-ok="true"] { background-color: #5fd08f; background-image: none; animation: none; }
.ie-range {
    -webkit-appearance: none;
    appearance: none;
    height: .5rem;
    border-radius: 9999px;
    outline: none;
    background: linear-gradient(to right,
        rgb(115 115 115 / .28) var(--a, 0%), #f5c518 var(--a, 0%),
        #f5c518 var(--b, 0%), rgb(115 115 115 / .28) var(--b, 0%));
}
.ie-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 1.35rem;
    height: 1.35rem;
    border-radius: 9999px;
    background: #fff;
    border: 3px solid #f5c518;
    box-shadow: 0 2px 8px rgb(0 0 0 / .25);
    transition: transform .15s ease, box-shadow .15s ease;
}
.ie-range::-moz-range-thumb {
    width: 1.1rem;
    height: 1.1rem;
    border-radius: 9999px;
    background: #fff;
    border: 3px solid #f5c518;
    box-shadow: 0 2px 8px rgb(0 0 0 / .25);
    transition: transform .15s ease, box-shadow .15s ease;
}
.ie-range:hover::-webkit-slider-thumb  { transform: scale(1.12); }
.ie-range:hover::-moz-range-thumb      { transform: scale(1.12); }
.ie-range:active::-webkit-slider-thumb { transform: scale(1.28); box-shadow: 0 0 0 8px rgb(245 197 24 / .28); }
.ie-range:active::-moz-range-thumb     { transform: scale(1.28); box-shadow: 0 0 0 8px rgb(245 197 24 / .28); }
.ie-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 5px rgb(245 197 24 / .45); }
.ie-range:focus-visible::-moz-range-thumb     { box-shadow: 0 0 0 5px rgb(245 197 24 / .45); }
@media (prefers-reduced-motion: reduce) {
    .ie-fade, .ie-fade-out, .ie-down, .ie-up, .ie-left, .ie-rise, .ie-panel, .ie-img, .ie-pop, .ie-spin, .ie-breathe,
    .ie-done:hover:not(:disabled) {
        animation-duration: .01ms !important;
        animation-iteration-count: 1 !important;
    }
}
`;

export default function ImageEditorModal({ src, fileName, mime, maxBytes, onCancel, onDone }: Props) {
    const { t } = useT();

    const [img, setImg] = useState<HTMLImageElement | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [ok, setOk] = useState(false);
    const [closing, setClosing] = useState(false);
    const [grab, setGrab] = useState(false);
    const [anim, setAnim] = useState<'rotate' | 'flip' | null>(null);

    const [tool, setTool] = useState<Tool>('crop');
    const [dial, setDial] = useState<Dial>('rotation');
    const [p, setP] = useState<Params>(INITIAL);
    const [hist, setHist] = useState<{ list: Params[]; i: number }>({ list: [INITIAL], i: 0 });
    const pRef = useRef(p);
    pRef.current = p;

    const stageRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [stage, setStage] = useState({ w: 0, h: 0 });
    const drag = useRef<{ mode: Mode; sx: number; sy: number; r: Rect } | null>(null);
    const tween = useRef<number | null>(null);
    const cancelRef = useRef<() => void>(() => {});

    /* ---------- load image ---------- */
    useEffect(() => {
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => setImg(im);
        im.onerror = () => setLoadError(true);
        im.src = src;
    }, [src]);

    /* ---------- esc + scroll lock ---------- */
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancelRef.current();
        document.addEventListener('keydown', onKey);
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = prev;
            if (tween.current) cancelAnimationFrame(tween.current);
        };
    }, []);

    /* ---------- stage size ---------- */
    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setStage({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        setStage({ w: el.clientWidth, h: el.clientHeight });
        return () => ro.disconnect();
    }, []);

    const base = img ? baseSize(img, p.q) : { w: 1, h: 1 };
    const pad = 44; // room for the crop handles
    const k = img ? Math.max(0.01, Math.min((stage.w - pad) / base.w, (stage.h - pad) / base.h)) : 1;
    const dispW = Math.round(base.w * k);
    const dispH = Math.round(base.h * k);

    /* ---------- preview ---------- */
    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !img || !stage.w) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.round(dispW * dpr));
        canvas.height = Math.max(1, Math.round(dispH * dpr));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        drawScene(ctx, img, pRef.current, k * dpr, base);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [img, p.q, p.flip, p.angle, p.zoom, k, dispW, dispH, stage.w]);

    /* ---------- history ---------- */
    const commit = useCallback(() => {
        setHist((h) => {
            const cur = pRef.current;
            if (JSON.stringify(h.list[h.i]) === JSON.stringify(cur)) return h;
            const list = [...h.list.slice(0, h.i + 1), cur];
            return { list, i: list.length - 1 };
        });
    }, []);

    /** change without history entry (sliders, dragging) */
    const live = (patch: Partial<Params>) => {
        const next = { ...pRef.current, ...patch };
        pRef.current = next;
        setP(next);
    };

    /** change + history entry (buttons) */
    const apply = (patch: Partial<Params>) => {
        live(patch);
        commit();
    };

    const restore = (i: number) => {
        const next = hist.list[i];
        pRef.current = next;
        setP(next);
        setHist({ ...hist, i });
    };

    /** play the exit animation, then call cb */
    const leave = (cb: () => void) => {
        if (closing) return;
        setClosing(true);
        window.setTimeout(cb, 220);
    };
    cancelRef.current = () => leave(onCancel);

    const canUndo = hist.i > 0;
    const canRedo = hist.i < hist.list.length - 1;

    /* ---------- crop dragging ---------- */
    const dragProps = (mode: Mode) => ({
        onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { mode, sx: e.clientX, sy: e.clientY, r: { ...pRef.current.crop } };
            setGrab(true);
        },
        onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
            const d = drag.current;
            if (!d || !dispW || !dispH) return;
            const dx = (e.clientX - d.sx) / dispW;
            const dy = (e.clientY - d.sy) / dispH;
            let { x, y, w, h } = d.r;

            if (d.mode === 'move') {
                x = clamp(x + dx, 0, 1 - w);
                y = clamp(y + dy, 0, 1 - h);
            } else {
                if (d.mode.includes('w')) {
                    const nx = clamp(x + dx, 0, x + w - MIN_CROP);
                    w += x - nx;
                    x = nx;
                } else {
                    w = clamp(w + dx, MIN_CROP, 1 - x);
                }
                if (d.mode.includes('n')) {
                    const ny = clamp(y + dy, 0, y + h - MIN_CROP);
                    h += y - ny;
                    y = ny;
                } else {
                    h = clamp(h + dy, MIN_CROP, 1 - y);
                }
            }
            live({ crop: { x, y, w, h } });
        },
        onPointerUp: () => {
            setGrab(false);
            if (drag.current) {
                drag.current = null;
                commit();
            }
        },
        onPointerCancel: () => {
            drag.current = null;
            setGrab(false);
        },
    });

    /* ---------- actions ---------- */
    /** animate the whole image first, then apply the real change */
    const play = (kind: 'rotate' | 'flip', patch: Partial<Params>) => {
        if (anim) return;
        setAnim(kind);
        window.setTimeout(() => {
            apply(patch);
            setAnim(null);
        }, 300);
    };
    const rotateLeft = () => play('rotate', { q: (p.q + 3) % 4, crop: FULL });
    const flipH = () => play('flip', { flip: !p.flip, crop: { ...p.crop, x: 1 - p.crop.x - p.crop.w } });

    /** smoothly grow the crop frame back to the full image */
    const resetCrop = () => {
        const from = { ...pRef.current.crop };
        const t0 = performance.now();
        if (tween.current) cancelAnimationFrame(tween.current);
        const step = (now: number) => {
            const u = Math.min(1, (now - t0) / 320);
            const e = 1 - Math.pow(1 - u, 3);
            live({
                crop: {
                    x: from.x * (1 - e),
                    y: from.y * (1 - e),
                    w: from.w + (1 - from.w) * e,
                    h: from.h + (1 - from.h) * e,
                },
            });
            if (u < 1) {
                tween.current = requestAnimationFrame(step);
            } else {
                tween.current = null;
                commit();
            }
        };
        tween.current = requestAnimationFrame(step);
    };

    const done = async () => {
        if (!img || busy) return;
        setBusy(true);
        setFailed(false);
        try {
            const type = ['image/jpeg', 'image/png', 'image/webp'].includes(mime) ? mime : 'image/jpeg';
            const blob = await exportImage(img, pRef.current, type, maxBytes);
            const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
            const name = `${fileName.replace(/\.[^./\\]+$/, '') || 'image'}.${ext}`;
            const file = new File([blob], name, { type: blob.type, lastModified: Date.now() });
            setOk(true);
            window.setTimeout(() => leave(() => onDone(file)), 420);
        } catch {
            setFailed(true);
            setBusy(false);
        }
    };

    const fx = fxOf(p);
    const filterStyle = isNeutral(fx) ? undefined : cssFilter(fx);

    // while rotating, shrink so the turned image still fits the stage
    const turnFit = Math.min(1, (stage.h - pad) / Math.max(dispW, 1), (stage.w - pad) / Math.max(dispH, 1));
    const animTransform =
        anim === 'rotate' ? `rotate(-90deg) scale(${turnFit})` : anim === 'flip' ? 'scaleX(-1)' : 'none';

    const cx = p.crop.x * dispW;
    const cy = p.crop.y * dispH;
    const cw = p.crop.w * dispW;
    const ch = p.crop.h * dispH;

    const toolBtn = (id: Tool, icon: ReactNode, text: string, i: number) => (
        <button
            type="button"
            onClick={() => setTool(id)}
            aria-pressed={tool === id}
            style={{ animationDelay: `${120 + i * 70}ms` }}
            className={`group ie-left flex w-full flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-sm outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-[#f5c518] active:scale-95 md:w-28 ${
                tool === id
                    ? 'border-neutral-300 bg-neutral-300/70 shadow-sm md:translate-x-1.5 dark:border-white/20 dark:bg-white/15'
                    : 'border-neutral-200 bg-white hover:bg-neutral-50 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10'
            }`}
        >
            <span className="transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-6">{icon}</span>
            {text}
        </button>
    );

    const handle = (mode: Mode, pos: string, cursor: string) => (
        <span {...dragProps(mode)} className={`group/h absolute grid size-6 touch-none place-items-center ${pos} ${cursor}`}>
            <span className="size-5 rounded-full bg-black shadow-md ring-2 ring-white/80 transition duration-150 group-hover/h:scale-125 group-active/h:scale-90 dark:bg-white dark:ring-black/60" />
        </span>
    );

    const slider = (
        text: string,
        value: number,
        min: number,
        max: number,
        step: number,
        onChange: (v: number) => void,
        shown: string,
        centerAt?: number,
    ) => {
        const pct = ((value - min) / (max - min)) * 100;
        const mid = centerAt === undefined ? 0 : ((centerAt - min) / (max - min)) * 100;
        const track = { '--a': `${Math.min(pct, mid)}%`, '--b': `${Math.max(pct, mid)}%` } as CSSProperties;
        return (
            <label key={text} className="ie-panel block">
                <span className="mb-1 flex items-center justify-between text-sm font-medium">
                    {text}
                    <span className="tabular-nums text-neutral-500 dark:text-neutral-400">{shown}</span>
                </span>
                <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    onChange={(e) => onChange(Number(e.target.value))}
                    onPointerUp={commit}
                    onKeyUp={commit}
                    onBlur={commit}
                    onDoubleClick={() => {
                        if (centerAt === undefined) return;
                        onChange(centerAt);
                        commit();
                    }}
                    title={centerAt === undefined ? undefined : t('Double-click to reset')}
                    style={track}
                    className={range}
                />
            </label>
        );
    };

    if (typeof document === 'undefined') return null;

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={t('Edit image')}
            className={`fixed inset-0 z-[100] flex flex-col bg-white text-neutral-900 dark:bg-[#1b1c20] dark:text-neutral-100 ${
                closing ? 'ie-fade-out' : 'ie-fade'
            }`}
        >
            <style>{css}</style>

            {/* top bar */}
            <header className="ie-down flex items-center justify-between gap-3 px-4 pt-4 md:px-7">
                <div className={pill}>
                    <button
                        type="button"
                        onClick={() => leave(onCancel)}
                        aria-label={t('Cancel')}
                        title={t('Cancel')}
                        className={pillBtn}
                    >
                        <X className="size-5 transition-transform duration-200 group-hover:rotate-90" strokeWidth={2.5} />
                    </button>
                    <button
                        type="button"
                        onClick={() => apply({ ...INITIAL })}
                        aria-label={t('Reset')}
                        title={t('Reset')}
                        className={pillBtn}
                    >
                        <History className="size-5 transition-transform duration-300 group-hover:-rotate-[40deg]" />
                    </button>
                </div>

                <div className={pill}>
                    <button
                        type="button"
                        onClick={() => restore(hist.i - 1)}
                        disabled={!canUndo}
                        aria-label={t('Undo')}
                        title={t('Undo')}
                        className={pillBtn}
                    >
                        <Undo2 className="size-5 transition-transform duration-200 group-hover:-translate-x-0.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => restore(hist.i + 1)}
                        disabled={!canRedo}
                        aria-label={t('Redo')}
                        title={t('Redo')}
                        className={pillBtn}
                    >
                        <Redo2 className="size-5 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </button>
                </div>

                <button
                    type="button"
                    onClick={done}
                    disabled={!img || busy}
                    data-ok={ok}
                    className={`ie-done inline-flex min-w-[6.5rem] items-center justify-center gap-2 rounded-full px-6 py-2.5 text-base font-semibold text-neutral-900 outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-neutral-900 active:scale-95 disabled:cursor-not-allowed ${
                        busy && !ok ? 'opacity-80' : ''
                    } ${ok ? 'scale-105' : ''}`}
                >
                    {ok ? (
                        <>
                            <Check className="ie-pop size-5" strokeWidth={3.5} />
                            {t('Done')}
                        </>
                    ) : busy ? (
                        <>
                            <Loader2 className="ie-spin size-5" />
                            {t('Saving…')}
                        </>
                    ) : (
                        t('Done')
                    )}
                </button>
            </header>

            {/* crop options */}
            <div className="flex h-14 items-center justify-center gap-8 text-base">
                {tool === 'crop' && (
                    <>
                        <button
                            type="button"
                            onClick={rotateLeft}
                            disabled={!img || !!anim}
                            className="group ie-rise flex items-center gap-2 rounded-lg px-2 py-1.5 outline-none transition duration-150 hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-[#f5c518] active:scale-95 disabled:opacity-40 dark:hover:bg-white/10"
                        >
                            <RotateCcw
                                className={`size-5 transition-transform duration-300 group-hover:-rotate-90 ${
                                    anim === 'rotate' ? '-rotate-90' : ''
                                }`}
                            />
                            {t('Rotate left')}
                        </button>
                        <button
                            type="button"
                            onClick={flipH}
                            disabled={!img || !!anim}
                            style={{ animationDelay: '70ms' }}
                            className="group ie-rise flex items-center gap-2 rounded-lg px-2 py-1.5 outline-none transition duration-150 hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-[#f5c518] active:scale-95 disabled:opacity-40 dark:hover:bg-white/10"
                        >
                            <FlipHorizontal2
                                className={`size-5 transition-transform duration-300 group-hover:scale-x-[-1] ${
                                    anim === 'flip' ? 'scale-x-[-1]' : ''
                                }`}
                            />
                            {t('Flip horizontal')}
                        </button>
                    </>
                )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                {/* tools */}
                <nav className="order-last flex shrink-0 justify-center gap-2 px-4 pb-3 md:order-first md:flex-col md:justify-center md:px-7 md:pb-0">
                    {toolBtn('crop', <Crop className="size-6" />, t('Crop'), 0)}
                    {toolBtn('finetune', <SlidersHorizontal className="size-6" />, t('Finetune'), 1)}
                    {toolBtn('filter', <Wand2 className="size-6" />, t('Filter'), 2)}
                </nav>

                {/* stage */}
                <div ref={stageRef} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
                    {loadError ? (
                        <p className="px-6 text-center text-sm text-[#c44e47]">{t("This image can't be edited")}</p>
                    ) : !img ? (
                        <div className="flex flex-col items-center gap-3 text-neutral-500">
                            <Loader2 className="ie-spin size-8 text-[#f5c518]" />
                            <span className="text-sm">{t('Loading…')}</span>
                        </div>
                    ) : (
                        <div
                            className="ie-img relative"
                            style={{
                                width: dispW,
                                height: dispH,
                                transform: animTransform,
                                transition: anim ? 'transform 300ms cubic-bezier(.2,.8,.2,1)' : 'none',
                            }}
                        >
                            <canvas
                                ref={canvasRef}
                                className="absolute inset-0 size-full"
                                style={{ filter: filterStyle }}
                            />

                            {/* faded area outside the crop frame */}
                            <div className="pointer-events-none absolute inset-0 overflow-hidden">
                                <div
                                    className="absolute shadow-[0_0_0_9999px_rgba(255,255,255,0.74)] dark:shadow-[0_0_0_9999px_rgba(27,28,32,0.74)]"
                                    style={{ left: cx, top: cy, width: cw, height: ch }}
                                />
                            </div>

                            {/* crop frame */}
                            {tool === 'crop' && (
                                <div
                                    {...dragProps('move')}
                                    className={`absolute cursor-move touch-none border-2 transition-colors duration-200 ${
                                        grab ? 'border-[#f5c518]' : 'border-black dark:border-white'
                                    }`}
                                    style={{ left: cx, top: cy, width: cw, height: ch }}
                                >
                                    {/* rule-of-thirds guides while dragging */}
                                    <div
                                        className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                                            grab ? 'opacity-100' : 'opacity-0'
                                        }`}
                                    >
                                        <span className="absolute inset-y-0 left-1/3 w-px bg-[#f5c518]/80" />
                                        <span className="absolute inset-y-0 left-2/3 w-px bg-[#f5c518]/80" />
                                        <span className="absolute inset-x-0 top-1/3 h-px bg-[#f5c518]/80" />
                                        <span className="absolute inset-x-0 top-2/3 h-px bg-[#f5c518]/80" />
                                    </div>

                                    {/* live size while dragging */}
                                    <span
                                        className={`pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/75 px-2.5 py-1 text-xs font-semibold tabular-nums text-white transition duration-200 ${
                                            grab ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
                                        }`}
                                    >
                                        {Math.round(p.crop.w * base.w)} × {Math.round(p.crop.h * base.h)}
                                    </span>

                                    {handle('nw', '-left-3 -top-3', 'cursor-nwse-resize')}
                                    {handle('ne', '-right-3 -top-3', 'cursor-nesw-resize')}
                                    {handle('sw', '-bottom-3 -left-3', 'cursor-nesw-resize')}
                                    {handle('se', '-bottom-3 -right-3', 'cursor-nwse-resize')}

                                    <button
                                        type="button"
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={resetCrop}
                                        aria-label={t('Reset crop')}
                                        title={t('Reset crop')}
                                        className={`group absolute left-1/2 top-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-neutral-900 shadow outline-none transition duration-200 hover:scale-110 focus-visible:ring-2 focus-visible:ring-[#f5c518] active:scale-90 ${
                                            grab ? 'pointer-events-none scale-0 opacity-0' : 'ie-breathe'
                                        }`}
                                    >
                                        <Scan className="size-6 transition-transform duration-300 group-hover:scale-90" />
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* spacer keeps the stage centred next to the tools column */}
                <div className="hidden w-[10.5rem] shrink-0 md:block" aria-hidden="true" />
            </div>

            {/* bottom panel */}
            <footer className="ie-up mx-auto w-full max-w-xl px-6 pb-6 pt-2">
                {failed && (
                    <p role="alert" className="mb-2 text-center text-sm text-[#c44e47]">
                        {t("This image can't be edited")}
                    </p>
                )}

                <div key={tool} className="ie-panel">
                    {tool === 'crop' && (
                        <div className="flex flex-col items-center gap-3">
                            {dial === 'rotation'
                                ? slider(t('Rotation'), p.angle, -45, 45, 0.5, (v) => live({ angle: v }), `${p.angle}°`, 0)
                                : slider(t('Scale'), p.zoom, 1, 3, 0.01, (v) => live({ zoom: v }), `${Math.round(p.zoom * 100)}%`)}
                            <div className="flex gap-2">
                                {(['rotation', 'scale'] as Dial[]).map((d) => (
                                    <button
                                        key={d}
                                        type="button"
                                        onClick={() => setDial(d)}
                                        aria-pressed={dial === d}
                                        className={`rounded-full px-5 py-2 text-base outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-[#f5c518] active:scale-95 ${
                                            dial === d
                                                ? 'bg-neutral-300/80 dark:bg-white/20'
                                                : 'hover:bg-neutral-100 dark:hover:bg-white/10'
                                        }`}
                                    >
                                        {d === 'rotation' ? t('Rotation') : t('Scale')}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {tool === 'finetune' && (
                        <div className="grid gap-4">
                            {slider(t('Brightness'), p.bri, 50, 150, 1, (v) => live({ bri: v }), `${p.bri - 100}`, 100)}
                            {slider(t('Contrast'), p.con, 50, 150, 1, (v) => live({ con: v }), `${p.con - 100}`, 100)}
                            {slider(t('Saturation'), p.sat, 0, 200, 1, (v) => live({ sat: v }), `${p.sat - 100}`, 100)}
                        </div>
                    )}

                    {tool === 'filter' && (
                        <div className="flex gap-3 overflow-x-auto pb-1">
                            {Object.entries(FILTERS).map(([key, f], i) => {
                                const active = p.filter === key;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => apply({ filter: key })}
                                        aria-pressed={active}
                                        style={{ animationDelay: `${i * 45}ms` }}
                                        className={`ie-rise flex shrink-0 flex-col items-center gap-1.5 rounded-xl p-1.5 text-sm outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-[#f5c518] active:scale-95 ${
                                            active
                                                ? 'scale-105 bg-[#fcd53f]/40 ring-2 ring-[#f5c518]'
                                                : 'hover:-translate-y-0.5 hover:bg-neutral-100 dark:hover:bg-white/10'
                                        }`}
                                    >
                                        <img
                                            src={src}
                                            alt=""
                                            draggable={false}
                                            className="h-14 w-20 rounded-lg object-cover"
                                            style={{ filter: cssFilter(fxOf({ filter: key, bri: 100, con: 100, sat: 100 })) }}
                                        />
                                        {t(f.label)}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </footer>
        </div>,
        document.body,
    );
}