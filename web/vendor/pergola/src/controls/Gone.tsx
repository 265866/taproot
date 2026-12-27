import type { CSSProperties, ReactElement } from "react";
import { useLabels } from "../provider/context";
import { Button } from "./Button";

/** Set by the script, so no stylesheet carries them for the few who ever see this. */
const LOOKS: CSSProperties = {
  position: "fixed",
  insetInline: 16,
  bottom: "calc(var(--pg-bottom-inset) + 16px + env(safe-area-inset-bottom))",
  zIndex: "var(--pg-z-toast)",
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
  width: "fit-content",
  marginInline: "auto",
  padding: "10px 12px",
  border: "1px solid var(--pg-danger-border)",
  borderRadius: "var(--pg-radius)",
  background: "var(--pg-surface)",
  color: "var(--pg-text)",
};

/**
 * Says that a part could not be fetched, which happens on a page that was open while the app was updated, and what
 * helps. It needs nothing that is not there yet, because no other file may be there any more.
 */
export function Gone({ onClose }: { onClose: () => void }): ReactElement {
  const labels = useLabels();
  return (
    <span className="pg-gone" role="alert" style={LOOKS}>
      {labels.loadFailed}
      <Button size="sm" variant="primary" onClick={() => location.reload()}>
        {labels.reload}
      </Button>
      <Button size="sm" onClick={onClose}>
        {labels.dismiss}
      </Button>
    </span>
  );
}
