/** Gantry's own mark, on a ground of its own so that it is seen in both themes. No request leaves the app to draw it. */
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><title>Gantry</title><rect width="512" height="512" rx="96" fill="#2a2c30"/><g transform="translate(64 64) scale(.75)"><g fill="none" stroke="#e6e7ea" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"><path d="M96 440V88H208V440"/><path d="M96 440L208 352L96 264L208 176L96 88"/><path d="M208 200H286"/><path d="M56 440H456"/></g><path fill="#e6e7ea" d="M356 72C316 106 298 152 298 206V326L262 372V404H450V372L414 326V206C414 152 396 106 356 72Z"/></g></svg>`

export const GANTRY_ICON = `data:image/svg+xml,${encodeURIComponent(SVG)}`
