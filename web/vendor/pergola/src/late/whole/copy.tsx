import { CopyByHand, type CopyByHandProps } from "../../controls/CopyByHand";

export const loadCopyByHand = async (_: CopyByHandProps["kept"]): Promise<typeof CopyByHand> =>
  CopyByHand;
export const useCopyAhead = (): void => {};
