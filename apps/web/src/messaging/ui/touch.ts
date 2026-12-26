/** Writing brings up a keyboard over the messages, so there only a tap puts the cursor in the box. */
export const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches === true
