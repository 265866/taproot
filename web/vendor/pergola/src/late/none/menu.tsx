/** For an app whose pages have no menu in their header. It says so at once when one comes to need it. */
export function LaterMenu(): never {
  throw new Error(
    'pergola: this page has actions that need a menu, and the build leaves that out with "pergola-no-menu"',
  );
}
export const useMenuAhead = (): void => {};
