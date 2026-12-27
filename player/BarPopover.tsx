// A button in the player bar with a panel above it.
import { type JSX, type Signal, View, windowSize } from "nsh";
import { toneScope } from "../components/ArtTone";
import { Popover } from "nsh/base";
import { menuRing } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { center, eases, ink, pane, popupGlass, radius, rounding } from "../theme";

export function BarPopover(p: {
  id: string;
  label: string;
  icon: SymbolName;
  /** Whether what the panel controls is on. */
  on: boolean;
  open: Signal<boolean>;
  width: number;
  children: JSX.Element;
}) {
  const tone = toneScope();
  const focus = menuRing();
  return (
    <Popover
      accessibilityLabel={p.label}
      hoverStyle={{ backgroundColor: ink.raised }}
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      style={[eases(), { borderRadius: radius.round }]}
      open={p.open()}
      onOpenChange={(event) => p.open.set(event.open)}
      placement="top"
      align="center"
      offset={10}
      margin={12}
      popupMacos={popupGlass()}
      popupStyle={{
        width: Math.min(p.width, windowSize().width - 24),
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        ...pane("panel", true),
      }}
      trigger={
        <View
          testID={p.id}
          style={[center, { width: 40, height: 40, borderRadius: radius.round }, focus.style()]}
        >
          <Icon name={p.icon} size={18} color={p.on || p.open() ? tone().accent : ink.secondary} />
        </View>
      }
    >
      {/* The system's glass is gray. This gives it the dark of the app and the color of the cover. */}
      <View
        style={{
          ...rounding.card,
          overflow: "hidden",
          backgroundColor: ink.page.slice(0, 7) + "8c",
          backgroundImage: `linear-gradient(to bottom, ${tone().flow[0]}30, ${tone().flow[0]}0a)`,
        }}
      >
        {p.children}
      </View>
    </Popover>
  );
}
