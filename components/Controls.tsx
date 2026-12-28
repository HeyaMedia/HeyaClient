import {
  computed,
  Image,
  inputModality,
  type JSX,
  signal,
  type StyleProp,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { toneScope } from "./ArtTone";
import { Tooltip } from "nsh/base";
import { useArt } from "../api/artwork";
import {
  center,
  curve,
  type Depth,
  eases,
  fill,
  handheld,
  ink,
  pressed,
  radius,
  raised,
  reduceMotion,
  ring,
  risen,
  rounding,
  row,
  tv,
  type,
} from "../theme";
import { current, rememberFocus, restoreFocus } from "../store";
import type { Art } from "../model";
import { Icon, type SymbolName } from "./Icon";
import { modalScope } from "./Modal";
import { focusTarget } from "../shell/focus";
import { cancelStart, pressing, startingLabel, startsAt } from "../starting";
import { StartRing } from "./StartRing";

interface Target {
  id?: string;
  label: string;
  press: () => void;
  disabled?: boolean;
  selected?: boolean;
}
export function Tap(
  p: Target & {
    children: JSX.Element;
    style?: StyleProp<ViewStyle>;
    hover?: ViewStyle;
    node?: (node: ViewRef) => void;
    /** What the control acts on, for screen readers, such as the title of its row. */
    about?: string;
    /** Icon only: show the label as a tooltip on hover and keyboard focus. */
    tip?: boolean;
    /** It stands above the page: it rises under the pointer and sinks when it is pressed. */
    depth?: Depth;
    /** A newly opened page focuses this control first, such as the selected sidebar item. */
    start?: boolean;
  },
) {
  const page = untracked(current);
  // The TV layout's arrow keys move the focus between controls.
  const target = focusTarget(() => !p.disabled, () => !!p.start);
  const tip = iconTip(() => p.label);
  const tone = toneScope();
  const over = signal(false);
  // What it started, and has not begun yet.
  const button = {};
  const waits = computed(() => startsAt(p.id ?? button));
  const label = () => {
    if (!waits()) return p.about ? p.label + ", " + p.about : p.label;
    return startingLabel();
  };
  // A raised button keeps its color: another one would take its shading away at once.
  const hover = () => {
    if (!p.depth) return p.hover ?? { backgroundColor: ink.hover };
    const { backgroundColor: _, ...rest } = p.hover ?? {};
    return rest;
  };
  return (
    <View
      role="button"
      focusable={!p.disabled}
      disabled={p.disabled}
      testID={p.id}
      accessibilityLabel={label()}
      accessibilityState={{
        selected: p.selected,
        disabled: p.disabled,
        busy: waits() || undefined,
      }}
      ref={(node) => {
        target.ref(node);
        if (p.id) restoreFocus(page, p.id, node);
        p.node?.(node);
      }}
      onPress={() => {
        if (p.id) rememberFocus(p.id);
        tip.press();
        if (untracked(waits)) cancelStart();
        else pressing(p.id ?? button, p.press);
      }}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => {
        over.set(false);
        if (p.tip) tip.leave();
      }}
      onFocus={() => {
        target.onFocus();
        tip.focus();
      }}
      onBlur={() => {
        target.onBlur();
        tip.blur();
      }}
      style={[
        { cursor: "pointer" },
        p.depth && !p.disabled ? raised(p.depth, tone()) : eases(),
        p.style,
        p.disabled && { opacity: 0.31, cursor: "default" },
      ]}
      hoverStyle={[
        hover(),
        p.depth ? risen(p.depth, tone()) : null,
      ]}
      focusVisibleStyle={ring()}
      activeStyle={p.depth ? pressed() : { opacity: 0.72 }}
      tooltip={p.tip ? tip.tooltip() : undefined}
    >
      {p.depth
        ? (
          <Glow
            on={over() && !p.disabled}
            color={p.depth === "primary" ? "#ffffff38" : tone().light}
            shape={cornersOf(p.style)}
          />
        )
        : null}
      {p.children}
      {waits() ? <StartRing shape={p.style} inside={!p.depth && !roundOf(p.style)} /> : null}
    </View>
  );
}

const roundOf = (style: StyleProp<ViewStyle>) => {
  const corner = cornersOf(style).borderRadius;
  return typeof corner === "number" && corner >= radius.round;
};
/** The corners in a style, for a layer that lies over the whole of it. */
export function cornersOf(style: StyleProp<ViewStyle>): ViewStyle {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(cornersOf));
  if (!style || typeof style !== "object") return {};
  return Object.fromEntries(
    Object.entries(style).filter(([key]) => /^border.*(Radius|Curve)$/.test(key)),
  );
}

let returning = false;
/** Gives a control its focus back, as after its menu closed, without announcing it again. */
export function returnFocus(node: ViewRef) {
  returning = true;
  node.focus();
  setTimeout(() => returning = false, 50);
}

/**
 * An icon-only control's name as a tooltip. NSH shows it after 500 ms of
 * hover, and on keyboard focus except on macOS, where tooltips follow only
 * the pointer. `focus` and `blur`, called from the control's focus events,
 * show it at once on keyboard focus on every platform. After a press the name
 * stays away until the pointer has left, or it would cover the opened menu.
 */
export function iconTip(label: () => string) {
  const open = signal(false);
  const pressed = signal(false);
  return {
    tooltip: () => <Tip label={label()} open={open()} disabled={pressed()} />,
    press: () => {
      open.set(false);
      pressed.set(true);
    },
    leave: () => pressed.set(false),
    focus: () => {
      if (!returning && untracked(inputModality) === "keyboard") open.set(true);
    },
    blur: () => open.set(false),
  };
}
/**
 * The focus ring of a button that opens a menu. The menu's box holds the keyboard focus out
 * of the button's sight, so the button draws the ring itself.
 */
export function menuRing() {
  const lit = signal(false);
  return {
    style: () => (lit() ? ring() : undefined),
    focus: () => lit.set(untracked(inputModality) === "keyboard"),
    blur: () => lit.set(false),
  };
}
// Shows beside the control after 500 ms of hover; `open` shows it at once.
export function Tip(p: { label: string; open?: boolean; disabled?: boolean }) {
  const still = () => reduceMotion();
  return (
    <Tooltip
      open={p.open || null}
      disabled={p.disabled}
      offset={6}
      style={{
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        borderCurve: curve(),
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
        transitionProperty: "opacity",
        transitionDuration: still() ? 0 : 120,
      }}
      startingStyle={still() ? undefined : { opacity: 0 }}
      endingStyle={still() ? undefined : { opacity: 0 }}
    >
      <Text style={[type.meta, { fontSize: 12, color: ink.text }]}>{p.label}</Text>
    </Tooltip>
  );
}
export function Button(
  p: Target & {
    icon?: SymbolName;
    primary?: boolean;
    quiet?: boolean;
    small?: boolean;
    /** On a phone it takes the whole row: the one thing that people come to a page for. */
    wide?: boolean;
    /** A short mono note after the label, such as "16 TRACKS". */
    detail?: string;
    /** What the button acts on, for screen readers, when several rows have the same one. */
    about?: string;
  },
) {
  const scope = modalScope();
  const tone = toneScope();
  return (
    <Tap
      id={p.id}
      label={p.label}
      about={p.about}
      press={p.press}
      node={p.primary ? (node) => scope.claim(node, "primary") : undefined}
      selected={p.selected}
      disabled={p.disabled}
      depth={p.primary ? "primary" : p.quiet && !p.selected ? undefined : "raised"}
      style={[
        row,
        center,
        {
          paddingHorizontal: p.small ? 14 : 21,
          gap: 9,
          minHeight: handheld() ? p.wide ? 50 : 44 : p.small ? 39 : 46,
          ...(p.wide && handheld() && { width: "100%" }),
          ...rounding.button,
          backgroundColor: p.primary
            ? tone().accent
            : p.selected
            ? tone().selected
            : p.quiet
            ? ink.clear
            : ink.glass,
        },
      ]}
    >
      {p.icon
        ? (
          <Icon
            name={p.icon}
            size={p.small ? 16 : 19}
            color={p.primary
              ? tone().onPrimary
              : p.selected
              ? tone().accent
              : p.quiet
              ? tone().quiet
              : ink.text}
          />
        )
        : null}
      <Text
        style={[
          type.label,
          {
            fontSize: p.small ? 13 : 15,
            color: p.primary
              ? tone().onPrimary
              : p.selected
              ? tone().accent
              : p.quiet
              ? tone().quiet
              : ink.text,
          },
        ]}
      >
        {p.label}
      </Text>
      {p.detail
        ? (
          <Text
            style={[
              type.mono,
              {
                fontSize: 10.5,
                letterSpacing: 1,
                color: p.primary ? tone().onPrimary : ink.muted,
                opacity: 0.8,
              },
            ]}
          >
            {p.detail}
          </Text>
        )
        : null}
    </Tap>
  );
}
export function Circle(
  p: Target & {
    icon: SymbolName;
    filled?: boolean;
    /** No surface while it is selected: in a long list the icon says enough. */
    plain?: boolean;
    size?: number;
    color?: string;
    node?: (node: ViewRef) => void;
  },
) {
  const tone = toneScope();
  return (
    <Tap
      id={p.id}
      label={p.label}
      press={p.press}
      selected={p.selected}
      disabled={p.disabled}
      node={p.node}
      depth={p.filled || (p.selected && !p.plain) ? "raised" : undefined}
      tip
      style={[
        center,
        {
          width: tv() ? 56 : 44,
          height: tv() ? 56 : 44,
          borderRadius: radius.round,
          backgroundColor: p.selected && !p.plain
            ? tone().selected
            : p.filled
            ? ink.glass
            : ink.clear,
        },
      ]}
    >
      <Icon
        name={p.icon}
        size={p.size ?? 21}
        color={p.color ?? (p.selected ? tone().accent : ink.text)}
      />
    </Tap>
  );
}
/**
 * Light that fades in over something raised. A new color for the thing itself would take its
 * shading. `shape` has its corners.
 */
export function Glow(p: { on: boolean; color?: string; shape?: ViewStyle }) {
  const tone = toneScope();
  return (
    <View
      style={[fill, {
        ...(p.shape ?? rounding.button),
        pointerEvents: "none",
        backgroundColor: p.color ?? tone().lit,
        opacity: p.on ? 1 : 0,
        transitionProperty: "opacity",
        transitionDuration: reduceMotion() ? 0 : p.shape ? 200 : 260,
      }]}
    />
  );
}
export function ArtView(p: {
  src?: Art;
  radius?: number;
  fit?: "cover" | "contain";
  position?: string;
  fallback?: string;
  fallbackIcon?: SymbolName;
  /** What shows until the picture is here, in place of the small `fallback`. */
  empty?: () => JSX.Element;
  transparent?: boolean;
  /** Stands above the page with a shadow. For a picture that no card holds. */
  stands?: boolean;
  /** The big picture of a page, which casts light of its own color. */
  glows?: boolean;
}) {
  const tone = toneScope();
  const missed = signal<Art | undefined>();
  const src = useArt(() => p.src, (path) => missed.set(path));
  const failed = signal<Art | undefined>();
  // On its way: a name or icon here would flash before the picture.
  const waiting = computed(() => !!p.src && !src() && missed() !== p.src);
  return (
    <View
      style={[
        fill,
        center,
        {
          overflow: "hidden",
          borderRadius: p.radius ?? 0,
          borderCurve: curve(),
          backgroundColor: p.transparent ? ink.clear : ink.surface,
          boxShadow: p.glows ? tone().cast : p.stands ? ink.coverShadow : undefined,
        },
      ]}
    >
      {src() && failed() !== src()
        ? (
          <Image
            src={src()}
            style={{
              width: "100%",
              height: "100%",
              objectFit: p.fit ?? "cover",
              objectPosition: p.position ?? "50% 50%",
            }}
            onError={() => failed.set(src())}
          />
        )
        : p.empty
        ? p.empty()
        : waiting()
        ? null
        : p.fallbackIcon
        ? (
          <View style={[fill, center, { backgroundImage: ink.artFallback }]}>
            <Icon name={p.fallbackIcon} size={34} color={ink.accent} />
          </View>
        )
        : (
          <Text style={[type.label, { textAlign: "center", padding: 8, numberOfLines: 3 }]}>
            {p.fallback ?? ""}
          </Text>
        )}
    </View>
  );
}
export function Progress(p: { fraction: number }) {
  const tone = toneScope();
  return (
    <View style={{ backgroundColor: ink.track, height: 4, borderRadius: 2, overflow: "hidden" }}>
      <View
        style={{
          width: `${Math.min(1, Math.max(0, p.fraction)) * 100}%` as const,
          height: 4,
          backgroundColor: tone().accent,
          borderRadius: 2,
        }}
      />
    </View>
  );
}
export function Empty(p: { title: string; text: string; action: string; press: () => void }) {
  return (
    <View style={[center, { gap: 14, paddingVertical: 66 }]}>
      <Text style={[type.section, { textAlign: "center" }]}>{p.title}</Text>
      <Text style={[type.body, { textAlign: "center" }]}>{p.text}</Text>
      <Button label={p.action} press={p.press} />
    </View>
  );
}

/** A button beside the main one. On a phone it is an icon, so that all of them share a row. */
export const Second = (p: Parameters<typeof Button>[0]) => (
  <>{handheld() ? <Circle {...p} icon={p.icon!} size={19} filled /> : <Button {...p} />}</>
);
