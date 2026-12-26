import { useLayer } from 'pergola';

/**
 * Open sheets, dialogs, menus, and the phone menu are one stack, which Pergola keeps, so a Pergola
 * confirmation over an older sheet takes Escape and Tab, and the sheet does not.
 */

/** True while anything is open over the page. */
export { isLayerOpen as hasOpenLayer } from 'pergola';

/** Joins the stack while `open`; the returned check is for key handlers. */
export const useTopLayer = (open: boolean): (() => boolean) => useLayer(open).isTop;
