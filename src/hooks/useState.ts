import { create } from 'zustand'

export type ChartModifier =
  | { type: "inflation" }
  | { type: "relative"; item: { id: number; label: string } }

export const useState = create<
  ItemController & ModifierController & PartsController
>((set) => ({
  item: null,
  modifier: null,
  setModifier: (modifier) => set({ modifier }),
  setItem: (item) => set({ item }),
  showsParts: true,
  setShowsParts: (showsParts) => set({ showsParts }),
  highlightedPart: null,
  setHighlightedPart: (highlightedPart) => set({ highlightedPart }),
}))

export type TitlesController = TitlesState & {addTitle: (title: Title) => void, removeTitle: (title: Title) => void}

export type Title = {id: number, description: string};

export type TitlesState = {titles: Title[]};


export type ModifierController = {
  modifier: ChartModifier | null
  setModifier: (modifier: ChartModifier | null) => void
}

/** How the parts of the current item are shown. */
export type PartsController = {
  /** Whether the history chart is split into the parts. */
  showsParts: boolean
  setShowsParts: (showsParts: boolean) => void
  /** Key of the part that is pointed at in the circle, the list or the chart. */
  highlightedPart: string | null
  setHighlightedPart: (key: string | null) => void
}

export type ItemController = ItemState & {setItem: (item: Item | null) => void}

export type Item = {id: number, description: string | null, label: string | null};

export type ItemState = {item: Item | null
}
