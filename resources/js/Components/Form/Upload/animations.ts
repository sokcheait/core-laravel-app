/** Exit animation length (ms): keep in sync with .iu-out below */
export const EXIT_MS = 240;

export const css = `
@keyframes iu-in     { from { opacity: 0; transform: translateY(10px) scale(.94); } to { opacity: 1; transform: none; } }
@keyframes iu-out    { from { opacity: 1; transform: none; max-height: 6rem; margin-bottom: .5rem; }
                       to   { opacity: 0; transform: translateX(24px) scale(.92); max-height: 0; margin-bottom: 0; } }
@keyframes iu-out-full { from { opacity: 1; transform: none; } to { opacity: 0; transform: scale(.9); } }
@keyframes iu-fade   { from { opacity: 0; } to { opacity: 1; } }
@keyframes iu-down   { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
@keyframes iu-shake  { 10%, 90% { transform: translateX(-1px); } 20%, 80% { transform: translateX(2px); }
                       30%, 50%, 70% { transform: translateX(-4px); } 40%, 60% { transform: translateX(4px); } }
@keyframes iu-bounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
@keyframes iu-pulse  { 0% { box-shadow: 0 0 0 0 rgb(99 102 241 / .35); } 100% { box-shadow: 0 0 0 12px rgb(99 102 241 / 0); } }
@keyframes iu-pop    { 0% { transform: scale(0); } 60% { transform: scale(1.25); } 100% { transform: scale(1); } }
@keyframes iu-stripe { from { background-position: 0 0; } to { background-position: 1rem 0; } }
.iu-in     { animation: iu-in .38s cubic-bezier(.2,.8,.2,1) backwards; }
.iu-out    { animation: iu-out ${EXIT_MS}ms ease-in forwards; overflow: hidden; }
.iu-out-full { animation: iu-out-full ${EXIT_MS}ms ease-in forwards; }
.iu-fade   { animation: iu-fade .3s ease backwards; }
.iu-down   { animation: iu-down .25s ease backwards; }
.iu-shake  { animation: iu-shake .45s cubic-bezier(.36,.07,.19,.97); }
.iu-bounce { animation: iu-bounce .7s ease-in-out infinite; }
.iu-pulse  { animation: iu-pulse 1.1s ease-out infinite; }
.iu-pop    { animation: iu-pop .45s cubic-bezier(.2,.8,.2,1) backwards; }
.iu-stripe {
    background-image: repeating-linear-gradient(45deg, rgb(255 255 255 / .28) 0 .5rem, transparent .5rem 1rem);
    background-size: 1rem 1rem;
    animation: iu-stripe .6s linear infinite;
}
@media (prefers-reduced-motion: reduce) {
    .iu-in, .iu-out, .iu-out-full, .iu-fade, .iu-down, .iu-shake, .iu-bounce, .iu-pulse, .iu-pop, .iu-stripe {
        animation-duration: .01ms !important;
        animation-iteration-count: 1 !important;
    }
}
`;