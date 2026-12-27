import rawBoards from "./boards.json";

export type BoardArch = "ESP32" | "ESP32-S3" | "AVR" | "RP2040" | "STM32" | "TEENSY";

export interface BoardCatalogEntry {
  id: string;
  name: string;
  fqbn: string;
  mcu: string;
  clock_mhz: number;
  flash_kb: number;
  ram_kb: number;
  default_baud: number;
  arch: BoardArch;
  voltage: string;
  badge: string;
  tagline: string;
  workbench_label: string;
  lib_label?: string;
  lib_flash_kb?: number;
  lib_ram_kb?: number;
  pio_platform?: string;
  pio_board?: string;
}

export const BOARD_CATALOG: BoardCatalogEntry[] = rawBoards as BoardCatalogEntry[];

export const BOARD_BY_ID: Record<string, BoardCatalogEntry> = Object.fromEntries(
  BOARD_CATALOG.map((board) => [board.id, board]),
);

export const BOARD_BY_FQBN: Record<string, BoardCatalogEntry> = Object.fromEntries(
  BOARD_CATALOG.map((board) => [board.fqbn, board]),
);
