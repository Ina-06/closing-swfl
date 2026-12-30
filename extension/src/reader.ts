import {
  openVan,
  photoData,
  photosOf,
  searchFor,
  showInspections,
  snapshot,
  turnTo,
  type PhotoView,
  type WantedPhotos,
} from "./cortexPage";

/** Put into the Cortex tab, in the extension's own world. The page never sees it. */
const reader = {
  look: () => snapshot(document, location.pathname, performance.timeOrigin),
  search: (text: string) => searchFor(document, text),
  turn: (page: number) => turnTo(document, page),
  inspections: () => showInspections(document),
  photos: (wanted: WantedPhotos) => photosOf(document, wanted),
  photo: (wanted: WantedPhotos, view: PhotoView) => photoData(document, wanted, view).catch(() => null),
  open: (name: string, vin: string) => openVan(document, name, vin),
};

export type Reader = typeof reader;
(globalThis as { swflReader?: Reader }).swflReader = reader;
