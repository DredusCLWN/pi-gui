import type { WorkspaceTable } from "./workspace-table";

export type ChartType = "bar" | "line";

export interface ChartSeries {
  readonly name: string;
  readonly values: readonly number[];
  readonly color?: string;
}

export interface ChartSpec {
  readonly type: ChartType;
  readonly title?: string;
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
  readonly unit?: string;
}

function finiteNumbers(value: unknown, label: string): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty number array.`);
  }
  return value.map((entry, index) => {
    const number = typeof entry === "number" ? entry : Number(entry);
    if (!Number.isFinite(number)) throw new Error(`${label}[${index}] must be a finite number.`);
    return number;
  });
}

export function normalizeChartSpec(value: unknown): ChartSpec {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Chart config must be a JSON object.");
  }
  const record = value as Record<string, unknown>;
  const type = record.type === undefined ? "bar" : record.type;
  if (type !== "bar" && type !== "line") throw new Error('Chart type must be "bar" or "line".');
  const rawSeries = Array.isArray(record.series)
    ? record.series.map((entry, index) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
          throw new Error(`series[${index}] must be an object.`);
        }
        const item = entry as Record<string, unknown>;
        return {
          name:
            typeof item.name === "string" && item.name.trim()
              ? item.name.trim()
              : `Series ${index + 1}`,
          values: finiteNumbers(item.values, `series[${index}].values`),
          ...(typeof item.color === "string" && item.color.trim()
            ? { color: item.color.trim() }
            : {}),
        };
      })
    : [
        {
          name:
            typeof record.name === "string" && record.name.trim() ? record.name.trim() : "Value",
          values: finiteNumbers(record.values, "values"),
        },
      ];
  if (rawSeries.length === 0) throw new Error("Chart needs at least one series.");
  const maxLength = Math.max(...rawSeries.map((series) => series.values.length));
  const labels = Array.isArray(record.labels)
    ? record.labels.map((entry) => String(entry))
    : Array.from({ length: maxLength }, (_, index) => String(index + 1));
  if (labels.length === 0) throw new Error("Chart labels cannot be empty.");
  if (labels.length > 200) throw new Error("Chart supports at most 200 labels.");
  if (rawSeries.some((series) => series.values.length > labels.length)) {
    throw new Error("Every series must have at most as many values as labels.");
  }
  const series = rawSeries.map((entry) => ({
    ...entry,
    values: Array.from({ length: labels.length }, (_, index) => entry.values[index] ?? 0),
  }));
  return {
    type,
    labels,
    series,
    ...(typeof record.title === "string" && record.title.trim()
      ? { title: record.title.trim() }
      : {}),
    ...(typeof record.unit === "string" && record.unit.trim() ? { unit: record.unit } : {}),
  };
}

export function parseChartSpec(raw: string): ChartSpec {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Invalid chart JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return normalizeChartSpec(parsed);
}

/** Turns a referenced CSV/TSV/JSON table into a bar chart: first column labels, numeric columns series. */
export function chartSpecFromTable(table: WorkspaceTable, title?: string): ChartSpec {
  if (table.columns.length < 2 || table.rows.length === 0) {
    throw new Error("Chart file needs a label column and at least one numeric column.");
  }
  const [labelColumn, ...candidateColumns] = table.columns;
  const numericColumns = candidateColumns.filter((column) =>
    table.rows.every((row) => {
      const value = (row[column] ?? "").trim().replace(/,/g, "");
      return value === "" || Number.isFinite(Number(value));
    }),
  );
  if (numericColumns.length === 0) {
    throw new Error("Chart file needs at least one numeric column.");
  }
  const rows = table.rows.slice(0, 120);
  return {
    type: "bar",
    ...(title ? { title } : {}),
    labels: rows.map((row, index) => row[labelColumn!] || String(index + 1)),
    series: numericColumns.map((column) => ({
      name: column,
      values: rows.map((row) => {
        const value = (row[column] ?? "").trim().replace(/,/g, "");
        return value === "" ? 0 : Number(value);
      }),
    })),
  };
}
