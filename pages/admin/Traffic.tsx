// Administration › Network: how fast the server answers, which requests are
// slow or fail, who is connected, and the sign-ins it refused.
import { computed, signal, Text, View } from "nsh";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import type { Schema } from "../../api/client";
import { Button } from "../../components/Controls";
import { ink, row, type } from "../../theme";
import { Trend } from "./charts";
import { Discovery } from "./Discovery";
import { CompatibleApps } from "./CompatibleApps";
import { ago, bytes, count, plural, stamp } from "./format";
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

const time = (ms?: number | null) =>
  ms == null
    ? "—"
    : ms < 10
    ? Math.round(ms * 10) / 10 + " ms"
    : ms < 1000
    ? Math.round(ms) + " ms"
    : (ms / 1000).toFixed(ms < 10_000 ? 1 : 0) + " s";
const failures = (r: Route) => r.server_errors + r.client_errors;
const nameOf = (r: Route) => r.route ? r.method + " " + r.route : "Unknown addresses";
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
    <Part id="traffic-hour" title="Requests" note="LAST HOUR">
      <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
        <Trend
          id="traffic-requests"
          title="Requests"
          icon="activity"
          points={requests()}
          say={count}
          note="this minute"
        />
        <Trend
          id="traffic-slow"
          title="Slow answers"
          icon="gauge"
          points={slow()}
          say={(n) => n ? time(n) : "—"}
          note="95 of 100 are faster"
        />
        <Trend
          id="traffic-errors"
          title="Server errors"
          icon="info"
          points={failed()}
          say={count}
          note="this minute"
        />
      </View>
    </Part>
  );
}

function Totals(p: { r: () => Report }) {
  const t = () => p.r().totals;
  const connected = () => p.r().listeners.reduce((sum, l) => sum + l.streams, 0);
  return (
    <View style={[row, { flexWrap: "wrap", gap: 14, alignItems: "stretch" }]}>
      <Card id="traffic-connected" title="Connected now" icon="devices">
        <Figure value={count(connected())} note={connected() === 1 ? "client" : "clients"} />
        {p.r().listeners.length
          ? (
            <Pairs
              rows={p.r().listeners.map((l) => [l.username, plural(l.streams, "client")])}
            />
          )
          : <Text style={type.meta}>No client receives live changes.</Text>}
      </Card>
      <Card id="traffic-answers" title="Answer times" icon="gauge">
        <Figure
          value={time(p.r().requests.median_ms)}
          note="typical, last hour"
        />
        <Pairs
          rows={[
            [
              "95 of 100 within",
              time(p.r().requests.slow_ms),
              (p.r().requests.slow_ms ?? 0) >= 2000 ? "poor" : undefined,
            ],
            ["Waiting for an answer", count(Math.max(0, p.r().requests.waiting - 1))],
          ]}
        />
      </Card>
      <Card id="traffic-totals" title="Since the start" icon="server">
        <Figure value={count(t().requests)} note="requests" />
        <Pairs
          rows={[
            ["Refused or not found", count(t().client_errors)],
            ["Server errors", count(t().server_errors), t().server_errors ? "poor" : undefined],
            ["Media sent", bytes(t().media_bytes_read)],
            ["Transfers", count(t().transfers) + " (" + count(t().active_transfers) + " active)"],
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
      title="By address"
      note="SINCE THE START"
      extra={
        <Choices
          id="traffic-order"
          items={[
            { id: "busiest", label: "Busiest" },
            { id: "slowest", label: "Slowest" },
            { id: "failing", label: "Failing" },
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
            label: "Address",
            flex: 3,
            cell: (r) => (
              <View style={[row, { gap: 10 }]}>
                <Text style={[type.mono, { fontSize: 10.5, width: 60, numberOfLines: 1 }]}>
                  {r.method || "—"}
                </Text>
                <Text style={[type.time, { fontSize: 12.5, flex: 1, numberOfLines: 1 }]}>
                  {r.route || "Unknown addresses"}
                </Text>
              </View>
            ),
          },
          { label: "Requests", figure: true, text: (r) => count(r.requests) },
          { label: "Typical", figure: true, text: (r) => time(r.median_ms) },
          {
            label: "Slow",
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
          { label: "Refused", figure: true, text: (r) => count(r.client_errors) },
          {
            label: "Errors",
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
        empty={order() === "failing" ? "No request failed." : "No requests yet."}
      />
      {rows().length > few
        ? (
          <View style={{ alignSelf: "flex-start" }}>
            <Button
              small
              id="traffic-all"
              label={all() ? "Show fewer" : "Show all " + rows().length}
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
    <Part id="traffic-sign-ins" title="Refused sign-ins" note="SINCE THE START">
      {s().limited
        ? (
          <Notice
            id="sign-ins-limited"
            tone="fair"
            text={"The server refused " + plural(s().limited, "attempt") +
              " without checking the password, because there were too many wrong ones."}
          />
        )
        : null}
      <Text style={type.meta}>
        {plural(s().accepted, "sign-in") + " accepted, " + count(s().failed) +
          " with a wrong name or password. After 10 wrong passwords for one account, or 20 from " +
          "one address, the next attempt has to wait."}
      </Text>
      <Table
        id="refused"
        rows={s().recent}
        keyOf={(r: Refused) => r.at + (r.address ?? "")}
        columns={[
          { label: "Account", flex: 1.4, text: (r) => r.username ?? "Unknown name" },
          { label: "Address", flex: 1.4, text: (r) => r.address ?? "" },
          { label: "Device", flex: 1.4, text: (r) => r.client_name ?? "" },
          {
            label: "Reason",
            text: (r) =>
              r.limited ? "Too many attempts" : r.username ? "Wrong password" : "Wrong name",
          },
          { label: "When", figure: true, text: (r) => ago(stamp(r.at)) },
        ]}
        empty="No sign-in was refused."
      />
    </Part>
  );
}

export function TrafficPanel() {
  const report = live(admin.traffic, () => 5000);
  return (
    <Panel wide>
      <Freshness live={report} id="traffic" />
      <Pending live={report} id="traffic" what="the traffic report" />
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
      <Discovery />
      <CompatibleApps />
    </Panel>
  );
}
