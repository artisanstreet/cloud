import { map_columns, map_rows, map_step, map_top_latitude } from "./grid.ts";

export interface Cell {
  readonly column: number;
  readonly row: number;
}

const row_bits = (hex: string) =>
  [...hex].flatMap((digit) => [...Number.parseInt(digit, 16).toString(2).padStart(4, "0")]);

export const land_cells: readonly Cell[] = map_rows.flatMap((hex, row) =>
  row_bits(hex)
    .slice(-map_columns)
    .flatMap((bit, column) => (bit === "1" ? [{ column, row }] : [])),
);

export const map_size = { columns: map_columns, rows: map_rows.length } as const;

export const place_cell = (lat: number, lon: number) => ({
  x: (lon + 180) / map_step,
  y: (map_top_latitude - lat) / map_step + 0.5,
});
