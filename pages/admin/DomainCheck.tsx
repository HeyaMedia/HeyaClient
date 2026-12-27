// Administration › Network: whether the whole way from outside to this server works for a domain.
import { signal, Text, untracked, View } from "nsh";
import { said, t } from "../../i18n";
import { type DomainReach, tryDomain } from "../../api/domain";
import { describe, failure } from "../../api/client";
import { Button } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { ink, row, type } from "../../theme";
import { Notice } from "./parts";
import { refusals } from "./ServerAddresses";

type Step = { id: string; text: string; tone: "good" | "poor" | "quiet" };

/** The way of a device outside, one step after the other. It ends where it breaks. */
function steps(name: string, port: number, r: DomainReach, proxied: boolean): Step[] {
  const all: Step[] = [
    r.leads_here
      ? { id: "name", tone: "good", text: t("{name} leads to your home.", { name }) }
      : proxied
      ? { id: "name", tone: "good", text: t("{name} goes through Cloudflare.", { name }) }
      : r.leads_here == null
      ? { id: "name", tone: "quiet", text: t("Heya cannot tell where {name} leads.", { name }) }
      : {
        id: "name",
        tone: "poor",
        text: t("{name} does not lead to your home yet. A change can take an hour.", { name }),
      },
  ];
  if (all[0].tone === "poor") return all;
  all.push(
    r.open
      ? { id: "port", tone: "good", text: t("Port {port} leads to this server.", { port }) }
      : r.open == null
      ? {
        id: "port",
        tone: "quiet",
        text: t("Heya cannot tell whether port {port} is open.", { port }),
      }
      : {
        id: "port",
        tone: "poor",
        text: t("Nothing answered at port {port}. Open it at your router.", { port }),
      },
  );
  if (r.open === false && !r.secure) return all;
  all.push(
    r.secure
      ? {
        id: "secure",
        tone: "good",
        text: t("The certificate is right. Devices outside reach Heya."),
      }
      : r.secure == null
      ? {
        id: "secure",
        tone: "quiet",
        text: t("Heya cannot tell from your home whether https works."),
      }
      : {
        id: "secure",
        tone: "poor",
        text: t("The certificate is not right for {name} yet.", { name }),
      },
  );
  return all;
}

export function DomainCheck(p: { name: () => string; port: () => number; proxied: () => boolean }) {
  const busy = signal(false);
  const wrong = signal("");
  const found = signal<Step[]>([]);
  async function look() {
    if (untracked(busy)) return;
    busy.set(true);
    wrong.set("");
    found.set([]);
    const [name, port, proxied] = untracked(() => [p.name(), p.port(), p.proxied()] as const);
    try {
      found.set(steps(name, port, await tryDomain(port), proxied));
    } catch (e) {
      wrong.set(said(refusals[failure(e).code]) ?? describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 12 }}>
      <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
        <Button
          id="domain-check"
          label={busy() ? t("Checking, up to 10 seconds…") : t("Check from outside")}
          about={p.name()}
          disabled={busy()}
          press={() => void look()}
        />
        <Text style={[type.meta, { flex: 1, minWidth: 220 }]}>
          {t("heya.media tries your domain and the port, and stores neither.")}
        </Text>
      </View>
      <View testID="domain-steps" style={{ gap: 6 }}>
        <Each of={found()} key={(step) => step.id}>
          {(step) => (
            <View testID={"domain-step-" + step().id} style={[row, { gap: 10 }]}>
              <Icon
                name={step().tone === "good" ? "check" : step().tone === "poor" ? "close" : "info"}
                size={16}
                color={step().tone === "good"
                  ? ink.good
                  : step().tone === "poor"
                  ? ink.poor
                  : ink.muted}
              />
              <Text style={[type.body, { flex: 1 }]}>{step().text}</Text>
            </View>
          )}
        </Each>
      </View>
      {wrong() ? <Notice id="domain-check-wrong" tone="poor" text={wrong()} /> : null}
    </View>
  );
}
