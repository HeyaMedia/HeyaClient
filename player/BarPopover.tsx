// A button in the player bar with a panel above it.
import { type JSX, type Signal, signal, untracked, View } from "nsh";
import { toneScope } from "../components/ArtTone";
import { Popover } from "nsh/base";
import { iconTip, menuRing, Tap } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { panelSurface } from "../components/Panel";
import { PhoneSheet } from "../components/PhoneSheet";
import { center, eases, handheld, ink, popupGlass, radius, raised } from "../theme";
import { LiquidButton } from "./LiquidButton";

export function BarPopover(p: {
  id: string;
  label: string;
  icon: SymbolName;
  /** Whether what the panel controls is on. */
  on: boolean;
  /** Its icon always wears the color of the tone, and the button flows like Play while on. */
  flows?: boolean;
  open: Signal<boolean>;
  width: number;
  children: JSX.Element;
}) {
  const tone = toneScope();
  const focus = menuRing();
  const tip = iconTip(() => p.label);
  const over = signal(false);
  const flowing = () => !!p.flows && p.on;
  if (untracked(handheld)) {
    return (
      <>
        <Tap
          id={p.id}
          label={p.label}
          press={() => p.open.set(true)}
          style={[center, { width: 48, height: 48, borderRadius: radius.round }]}
        >
          <Icon name={p.icon} size={20} color={p.on || p.flows ? tone().accent : ink.text} />
        </Tap>
        {p.open()
          ? (
            <PhoneSheet label={p.label} close={() => p.open.set(false)} scroll>
              {p.children}
            </PhoneSheet>
          )
          : null}
      </>
    );
  }
  return (
    <Popover
      accessibilityLabel={p.label}
      tooltip={p.open() ? undefined : tip.tooltip()}
      hoverStyle={{ backgroundColor: ink.hover }}
      onFocusIn={() => {
        focus.focus();
        tip.focus();
      }}
      onFocusOut={() => {
        focus.blur();
        tip.blur();
      }}
      style={[eases(), { borderRadius: radius.round }]}
      open={p.open()}
      onOpenChange={(event) => p.open.set(event.open)}
      placement="top"
      align="center"
      offset={10}
      margin={12}
      popupMacos={popupGlass()}
      popupStyle={panelSurface(p.width)}
      trigger={
        <View
          testID={p.id}
          onMouseEnter={() => over.set(true)}
          onMouseLeave={() => over.set(false)}
          style={[center, { width: 40, height: 40, borderRadius: radius.round }, focus.style()]}
        >
          {flowing()
            ? (
              <View
                testID={p.id + "-flow"}
                style={[raised("primary", tone()), {
                  position: "absolute",
                  left: 3,
                  top: 3,
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  backgroundColor: tone().accent,
                  pointerEvents: "none",
                }]}
              >
                <LiquidButton moves={over()} />
              </View>
            )
            : null}
          <Icon
            name={p.icon}
            size={18}
            color={flowing()
              ? tone().onPrimary
              : p.on || p.open() || p.flows
              ? tone().accent
              : ink.secondary}
          />
        </View>
      }
    >
      {p.children}
    </Popover>
  );
}
