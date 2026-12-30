import { openVan, searchFor, snapshot, turnTo } from "./cortexPage";

/** Put into the Cortex tab, in the extension's own world. The page never sees it. */
const reader = {
  look: () => snapshot(document, location.pathname, performance.timeOrigin),
  search: (text: string) => searchFor(document, text),
  turn: (page: number) => turnTo(document, page),
  open: (name: string, vin: string) => openVan(document, name, vin),
};

export type Reader = typeof reader;
(globalThis as { swflReader?: Reader }).swflReader = reader;
