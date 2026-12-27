/** Orders reads of one list by when they were sent, so an old answer never replaces a newer one. */
export function createReadOrder() {
  let sent = 0;
  let shown = 0;
  return {
    send: () => ++sent,
    /** Whether this answer may be shown. From then on, no older one may. */
    show: (read: number) => {
      if (read < shown) return false;
      shown = read;
      return true;
    },
    isNewest: (read: number) => read === sent,
  };
}
