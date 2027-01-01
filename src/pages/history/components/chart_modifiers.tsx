import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import { useState } from "~/hooks/useState";
import { api } from "~/utils/api";

/** Chips that choose how the history chart shows its amounts, one at a time. */
export function ChartModifiers() {
  const modifier = useState((state) => state.modifier);
  const setModifier = useState((state) => state.setModifier);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  const searchQuery = api.items.search.useQuery({ query }, { enabled: open });

  const comparedItem = modifier?.type === "relative" ? modifier.item : null;

  return (
    <div
      role="group"
      aria-label="Darstellung der Beträge"
      className="flex flex-wrap gap-2"
    >
      <Chip isActive={modifier === null} onClick={() => setModifier(null)}>
        Ohne Anpassung
      </Chip>
      <Chip
        isActive={modifier?.type === "inflation"}
        onClick={() => setModifier({ type: "inflation" })}
      >
        Inflationsbereinigt
      </Chip>
      <Chip
        isActive={comparedItem !== null}
        opensDialog
        onClick={() => setOpen(true)}
      >
        {comparedItem
          ? `Im Verhältnis zu: ${comparedItem.label}`
          : "Im Verhältnis zu …"}
      </Chip>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <Command shouldFilter={false}>
          <CommandInput
            placeholder="Posten zum Vergleichen suchen..."
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            <CommandEmpty>
              {searchQuery.isLoading
                ? "Lade Vorschläge..."
                : "Keine Vorschläge gefunden."}
            </CommandEmpty>
            <CommandGroup>
              {searchQuery.data?.map((item) => (
                <CommandItem
                  key={item.id}
                  value={String(item.id)}
                  onSelect={() => {
                    setModifier({
                      type: "relative",
                      item: {
                        id: item.id,
                        label: item.label?.trim() ?? `Item ${item.id}`,
                      },
                    });
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate">{item.label}</span>
                    <span className="text-muted-foreground truncate text-xs">
                      {item.description}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </div>
  );
}

function Chip({
  isActive,
  opensDialog = false,
  onClick,
  children,
}: {
  isActive: boolean;
  /** Shows an arrow, because a click asks for more first. */
  opensDialog?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      aria-haspopup={opensDialog ? "dialog" : undefined}
      onClick={onClick}
      className={`focus-visible:ring-ring inline-flex h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
        isActive
          ? "border-primary bg-primary text-primary-foreground"
          : "border-muted-foreground/50 bg-background hover:border-foreground hover:bg-muted"
      }`}
    >
      {isActive ? <Check aria-hidden className="size-4 shrink-0" /> : null}
      <span className="truncate">{children}</span>
      {opensDialog ? (
        <ChevronDown aria-hidden className="size-4 shrink-0" />
      ) : null}
    </button>
  );
}

export default function ComponentAsPage() {
  return null;
}
