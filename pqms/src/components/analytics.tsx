"use client";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronDown } from "lucide-react";
import type { Lot, State } from "@/lib/model";
const navy = "var(--chart-primary)",
  green = "var(--chart-secondary)",
  orange = "var(--chart-warning)";
export function TrendChart({ lots }: { lots: Lot[] }) {
  const end = lots.length
    ? Math.max(...lots.map((l) => Date.parse(l.received)))
    : Date.now();
  const date = new Date(end);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 5 + i, 1),
    );
    const key = d.toISOString().slice(0, 7);
    const group = lots.filter((l) => l.received.startsWith(key));
    return {
      month: d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }),
      Approved: group.filter((l) => l.disposition === "Approved").length,
      Rejected: group.filter((l) => l.disposition === "Rejected").length,
    };
  });
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={months}
        margin={{ top: 10, right: 10, left: -28, bottom: 0 }}
      >
        <defs>
          <linearGradient id="approvedFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={navy} stopOpacity={0.15} />
            <stop offset="100%" stopColor={navy} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid
          stroke="var(--chart-grid)"
          vertical={false}
          strokeDasharray="4 5"
        />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--chart-tick)", fontSize: 13 }}
          dy={8}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--chart-tick)", fontSize: 12 }}
        />
        <Tooltip
          contentStyle={{
            border: "1px solid #e5eaf0",
            borderRadius: 8,
            fontSize: 13,
          }}
        />
        <Area
          type="monotone"
          dataKey="Approved"
          stroke={navy}
          strokeWidth={2.5}
          fill="url(#approvedFill)"
          activeDot={{ r: 5 }}
        />
        <Area
          type="monotone"
          dataKey="Rejected"
          stroke={orange}
          strokeWidth={2}
          fill="transparent"
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
export function MixChart({ lots }: { lots: Lot[] }) {
  const data = [
    {
      name: "Raw materials",
      value: lots.filter((l) => l.category === "RM").length,
    },
    {
      name: "Packaging materials",
      value: lots.filter((l) => l.category === "PM").length,
    },
  ];
  return (
    <div className="mix-layout">
      <div className="donut">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              innerRadius="72%"
              outerRadius="94%"
              startAngle={90}
              endAngle={-270}
              paddingAngle={4}
              cornerRadius={4}
              stroke="none"
            >
              {data.map((_, i) => (
                <Cell key={i} fill={[navy, green][i]} />
              ))}
            </Pie>
            <Tooltip />
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center">
          <strong>{lots.length}</strong>
          <span>total lots</span>
        </div>
      </div>
      <div className="mix-legend">
        {data.map((x, i) => (
          <div key={x.name}>
            <span
              className="legend-dot"
              style={{ background: [navy, green][i] }}
            />
            <span>
              {x.name}
              <strong>
                {x.value}
                <small>
                  {lots.length ? Math.round((x.value / lots.length) * 100) : 0}%
                </small>
              </strong>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
export function ReportCharts({ lots, state }: { lots: Lot[]; state: State }) {
  const suppliers = [...new Set(lots.map((l) => l.supplier))].map((s) => {
    const items = lots.filter((l) => l.supplier === s);
    return {
      name: s.replace("Demo ", "").slice(0, 20),
      "Rejection %": Number(
        (
          (items.filter((l) => l.status === "Rejected").length / items.length) *
          100
        ).toFixed(1),
      ),
    };
  });
  const tat = (c: string) => {
    const items = lots.filter((l) => l.category === c && l.approvedAt);
    return {
      name: c,
      "Average hours": items.length
        ? Math.round(
            items.reduce(
              (n, l) =>
                n +
                (Date.parse(l.approvedAt!) - Date.parse(l.createdAt)) / 3600000,
              0,
            ) / items.length,
          )
        : 0,
    };
  };
  const plants = ["Plant A", "Plant C"].map((name) => ({
    name,
    Approved: lots.filter((l) => l.plant === name && l.status === "Approved")
      .length,
    Pending: lots.filter(
      (l) =>
        l.plant === name &&
        !["Approved", "Rejected", "Quarantined"].includes(l.status),
    ).length,
  }));
  const ids = new Set(lots.map((l) => l.id));
  const defects = ["Critical", "Major", "Minor"].map((name) => ({
    name,
    Count: state.ncrs.filter(
      (n) => n.classification === name && ids.has(n.lotId),
    ).length,
  }));
  const workload = [
    ...new Set(lots.map((l) => l.assigned || "Unassigned")),
  ].map((name) => ({
    name:
      name === "demo-1"
        ? "QA Inspector"
        : name === "demo-2"
          ? "Lab Analyst"
          : name,
    Inspections: lots.filter(
      (l) =>
        (l.assigned || "Unassigned") === name &&
        !["Approved", "Rejected"].includes(l.status),
    ).length,
  }));
  const chart = (
    title: string,
    data: Record<string, unknown>[],
    keys: string[],
    description: string,
  ) => (
    <section className="panel" key={title}>
      <div className="panel-heading">
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ left: -20, right: 10, bottom: 12 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="name"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: "var(--chart-tick)" }}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: "var(--chart-tick)" }}
            />
            <Tooltip cursor={{ fill: "var(--chart-cursor)" }} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {keys.map((key, i) => (
              <Bar
                key={key}
                dataKey={key}
                fill={[navy, green, orange][i]}
                radius={[4, 4, 0, 0]}
                maxBarSize={50}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
  return (
    <div className="report-chart-grid">
      {chart(
        "Supplier rejection rates",
        suppliers,
        ["Rejection %"],
        "Rejected lots / all received lots in the selected range",
      )}
      {chart(
        "Inspection turnaround time",
        ["RM", "PM"].map(tat),
        ["Average hours"],
        "Receipt registration to QA approval; approved lots only",
      )}
      {chart(
        "Plant performance",
        plants,
        ["Approved", "Pending"],
        "Inspection lots by plant",
      )}
      {chart(
        "Defect classifications",
        defects,
        ["Count"],
        "NCR classifications for the selected inspection lots",
      )}
      {chart(
        "QA workload",
        workload,
        ["Inspections"],
        "Open inspections by assigned account",
      )}
    </div>
  );
}
