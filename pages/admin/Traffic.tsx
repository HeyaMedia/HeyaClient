// Administration › Diagnostics › Traffic: how fast the server answers, which requests are
// slow or fail, who is connected, and the sign-ins it refused.
import { computed, signal, Text, View } from "nsh";
import { capitals, plural, t, tx } from "../../i18n";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import type { Schema } from "../../api/client";
import { Button } from "../../components/Controls";
import { ink, row, type } from "../../theme";
import { Trend } from "./charts";
import { ago, bytes, count, elapsed, stamp } from "./format";
import {
  Card,
  Choices,
  Figure,
  Freshness,
  Notice,
  Pairs,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";

type Report = Schema["TrafficReport"];
type Route = Schema["RouteTraffic"];
type Refused = Schema["Refused"];

const time = (ms?: number | null) => ms == null ? "—" : elapsed(ms);
const failures = (r: Route) => r.server_errors + r.client_errors;
const nameOf = (r: Route) => r.route ? r.method + " " + r.route : t("Unknown addresses");
const slowTone = (ms?: number | null) =>
  ms == null || ms < 750 ? ink.text : ms < 2000 ? ink.fair : ink.poor;

const orders = {
  busiest: (a: Route, b: Route) => b.requests - a.requests,
  slowest: (a: Route, b: Route) => b.slow_ms - a.slow_ms,
  failing: (a: Route, b: Route) => b.server_errors - a.server_errors || failures(b) - failures(a),
};
type Order = keyof typeof orders;
const few = 12;

function Hour(p: { r: () => Report }) {
  const minutes = () => p.r().requests.minutes;
  const points = (read: (m: Schema["MinuteTraffic"]) => number) => () =>
    minutes().map((m) => ({ at: stamp(m.at) ?? 0, value: read(m) }));
  const requests = computed(points((m) => m.requests));
  // A minute without requests has no answer time. It stays a gap.
  const slow = computed(() =>
    minutes().filter((m) => m.slow_ms != null)
      .map((m) => ({ at: stamp(m.at) ?? 0, value: m.slow_ms! }))
  );
  const failed = computed(points((m) => m.server_errors));
  return (
    <Part
      id="traffic-hour"
      title={tx("calls that programs make to the server", "Requests")}
      note={capitals(t("Last hour"))}
    >
      <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
        <Trend
          id="traffic-requests"
          title={tx("calls that programs make to the server", "Requests")}
          icon="activity"
          points={requests()}
          say={count}
          note={t("this minute")}
        />
        <Trend
          id="traffic-slow"
          title={t("Slow answers")}
          icon="gauge"
          points={slow()}
          say={(n) => n ? time(n) : "—"}
          note={t("95 of 100 are faster")}
        />
        <Trend
          id="traffic-errors"
          title={t("Server errors")}
          icon="info"
          points={failed()}
          say={count}
          note={t("this minute")}
        />
      </View>
    </Part>
  );
}

function Totals(p: { r: () => Report }) {
  const item = () => p.r().totals;
  const connected = () => p.r().listeners.reduce((sum, l) => sum + l.streams, 0);
  return (
    <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
      <Card id="traffic-connected" title={t("Connected now")} icon="devices">
        <Figure value={count(connected())} note={plural(connected(), "client", "clients")} />
        {p.r().listeners.length
          ? (
            <Pairs
              rows={p.r().listeners.map((
                l,
              ) => [l.username, plural(l.streams, "{n} client", "{n} clients")])}
            />
          )
          : <Text style={type.meta}>{t("No client receives live changes.")}</Text>}
      </Card>
      <Card id="traffic-answers" title={t("Answer times")} icon="gauge">
        <Figure
          value={time(p.r().requests.median_ms)}
          note={t("typical, last hour")}
        />
        <Pairs
          rows={[
            [
              "95 of 100 within",
              time(p.r().requests.slow_ms),
              (p.r().requests.slow_ms ?? 0) >= 2000 ? "poor" : undefined,
            ],
            [t("Waiting for an answer"), count(Math.max(0, p.r().requests.waiting - 1))],
          ]}
        />
      </Card>
      <Card id="traffic-totals" title={t("Since the start")} icon="server">
        <Figure value={count(item().requests)} note={t("requests")} />
        <Pairs
          rows={[
            [t("Refused or not found"), count(item().client_errors)],
            [
              t("Server errors"),
              count(item().server_errors),
              item().server_errors ? "poor" : undefined,
            ],
            [t("Media sent"), bytes(item().media_bytes_read)],
            [
              t("Transfers"),
              plural(
                item().active_transfers,
                "{transfers} ({n} active)",
                "{transfers} ({n} active)",
                { transfers: count(item().transfers) },
              ),
            ],
          ]}
        />
      </Card>
    </View>
  );
}

function Routes(p: { r: () => Report }) {
  const order = signal<Order>("busiest");
  const all = signal(false);
  const rows = computed(() => {
    const list = order() === "failing"
      ? p.r().requests.routes.filter((r) => failures(r))
      : p.r().requests.routes;
    return [...list].sort(orders[order()]);
  });
  return (
    <Part
      id="traffic-routes"
      title={t("By address")}
      note={capitals(t("Since the start"))}
      extra={
        <Choices
          id="traffic-order"
          items={[
            { id: "busiest", label: t("Busiest") },
            { id: "slowest", label: t("Slowest") },
            { id: "failing", label: t("Failing") },
          ]}
          value={order()}
          choose={(id) => order.set(id as Order)}
        />
      }
    >
      <Table
        id="route"
        rows={all() ? rows() : rows().slice(0, few)}
        keyOf={nameOf}
        columns={[
          {
            label: t("Address"),
            flex: 3,
            cell: (r) => (
              <View style={[row, { gap: 10 }]}>
                <Text style={[type.mono, { fontSize: 10.5, width: 60, numberOfLines: 1 }]}>
                  {r.method || "—"}
                </Text>
                <Text style={[type.time, { fontSize: 12.5, flex: 1, numberOfLines: 1 }]}>
                  {r.route || t("Unknown addresses")}
                </Text>
              </View>
            ),
          },
          {
            label: tx("calls that programs make to the server", "Requests"),
            figure: true,
            text: (r) => count(r.requests),
          },
          { label: t("Typical"), figure: true, text: (r) => time(r.median_ms) },
          {
            label: t("Slow"),
            figure: true,
            cell: (r) => (
              <Text
                style={[type.time, {
                  fontSize: 13,
                  textAlign: "right",
                  color: slowTone(r.slow_ms),
                }]}
              >
                {time(r.slow_ms)}
              </Text>
            ),
          },
          { label: t("Refused"), figure: true, text: (r) => count(r.client_errors) },
          {
            label: t("Errors"),
            figure: true,
            cell: (r) => (
              <Text
                style={[type.time, {
                  fontSize: 13,
                  textAlign: "right",
                  color: r.server_errors ? ink.poor : ink.muted,
                }]}
              >
                {count(r.server_errors)}
              </Text>
            ),
          },
        ]}
        empty={order() === "failing" ? t("No request failed.") : t("No requests yet.")}
      />
      {rows().length > few
        ? (
          <View style={{ alignSelf: "flex-start" }}>
            <Button
              small
              id="traffic-all"
              label={all() ? t("Show fewer") : t("Show all {rows}", { rows: rows().length })}
              press={() => all.set(!all())}
            />
          </View>
        )
        : null}
    </Part>
  );
}

function SignIns(p: { r: () => Report }) {
  const s = () => p.r().sign_ins;
  return (
    <Part id="traffic-sign-ins" title={t("Refused sign-ins")} note={capitals(t("Since the start"))}>
      {s().limited
        ? (
          <Notice
            id="sign-ins-limited"
            tone="fair"
            text={plural(
              s().limited,
              "The server refused {n} attempt without checking the password, because there were too many wrong ones.",
              "The server refused {n} attempts without checking the password, because there were too many wrong ones.",
            )}
          />
        )
        : null}
      <Text style={type.meta}>
        {plural(
          s().accepted,
          "{n} sign-in accepted, {failed} with a wrong name or password. After 10 wrong passwords for one account, or 20 from one address, the next attempt has to wait.",
          "{n} sign-ins accepted, {failed} with a wrong name or password. After 10 wrong passwords for one account, or 20 from one address, the next attempt has to wait.",
          { failed: count(s().failed) },
        )}
      </Text>
      <Table
        id="refused"
        rows={s().recent}
        keyOf={(r: Refused) =>
          r.at + (r.address ?? "")}
        columns={[
          {
            label: t("Account"),
            flex: 1.4,
            text: (r) =>
              r.username ?? t("Unknown name"),
          },
          {
            label: t("Address"),
            flex: 1.4,
            text: (r) =>
              r.address ?? "",
          },
          { label: t("Device"), flex: 1.4, text: (r) => r.client_name ?? "" },
          {
            label: t("Reason"),
            text: (r) =>
              r.limited
                ? t("Too many attempts")
                : r.username
                ? t("Wrong password")
                : t("Wrong name"),
          },
          { label: t("When"), figure: true, text: (r) => ago(stamp(r.at)) },
        ]}
        empty={t("No sign-in was refused.")}
      />
    </Part>
  );
}

export function TrafficPanel() {
  const report = live(admin.traffic, onNews);
  return (
    <Panel wide>
      <Freshness live={report} id="traffic" />
      <Pending live={report} id="traffic" what={t("the traffic report")} />
      <If when={report.data()}>
        {(r) => (
          <View style={{ gap: 30 }}>
            <Hour r={r} />
            <Totals r={r} />
            <Routes r={r} />
            <SignIns r={r} />
          </View>
        )}
      </If>
    </Panel>
  );
}
