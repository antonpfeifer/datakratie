import * as React from "react";
import { X } from "lucide-react";
import { Button } from "~/components/ui/button";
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

/** Lets the user adjust the history chart for inflation or compare it. */
export function ChartModifiers() {
  const modifier = useState((state) => state.modifier);
  const setModifier = useState((state) => state.setModifier);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  const searchQuery = api.items.search.useQuery({ query }, { enabled: open });

  const isInflation = modifier?.type === "inflation";
  const comparedItem = modifier?.type === "relative" ? modifier.item : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant={isInflation ? "default" : "outline"}
        aria-pressed={isInflation}
        onClick={() => setModifier(isInflation ? null : { type: "inflation" })}
      >
        Inflationsbereinigt
      </Button>
      <Button
        variant={comparedItem ? "default" : "outline"}
        className="max-w-full"
        onClick={() => setOpen(true)}
      >
        <span className="truncate">
          {comparedItem
            ? `Im Verhältnis zu: ${comparedItem.label}`
            : "Mit Posten vergleichen"}
        </span>
      </Button>
      {comparedItem ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Vergleich entfernen"
          onClick={() => setModifier(null)}
        >
          <X />
        </Button>
      ) : null}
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

export default function ComponentAsPage() {
  return null;
}
