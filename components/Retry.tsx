import { useComeback } from "../api/comeback";
import { Button } from "./Controls";
import type { SymbolName } from "./Icon";

/**
 * Reads again what failed to load. After an outage it presses itself as soon as the
 * server answers, so use a plain Button for what plays or changes something.
 */
export function Retry(
  p: {
    id?: string;
    label: string;
    icon?: SymbolName;
    small?: boolean;
    quiet?: boolean;
    disabled?: boolean;
    about?: string;
    press: () => void;
  },
) {
  useComeback(() => {
    if (!p.disabled) p.press();
  });
  return (
    <Button
      id={p.id}
      label={p.label}
      icon={p.icon}
      small={p.small}
      quiet={p.quiet}
      disabled={p.disabled}
      about={p.about}
      press={p.press}
    />
  );
}
