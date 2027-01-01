import { create } from 'zustand'

export type ChartModifier =
  | { type: "inflation" }
  | { type: "relative"; item: { id: number; label: string } }

export const useState = create<ItemController & ModifierController>((set) => ({
  item: null,
  modifier: null,
  setModifier: (modifier) => set({ modifier }),
  setItem: (item) => set({ item }),
}))

export type TitlesController = TitlesState & {addTitle: (title: Title) => void, removeTitle: (title: Title) => void}

export type Title = {id: number, description: string};

export type TitlesState = {titles: Title[]};


export type ModifierController = {
  modifier: ChartModifier | null
  setModifier: (modifier: ChartModifier | null) => void
}

export type ItemController = ItemState & {setItem: (item: Item | null) => void}

export type Item = {id: number, description: string | null, label: string | null};

export type ItemState = {item: Item | null
}
