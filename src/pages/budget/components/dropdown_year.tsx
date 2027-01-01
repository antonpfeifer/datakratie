import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

/** Chooses the year whose amounts are shown. */
export function YearSelect({
  years,
  year,
  onSelect,
}: {
  years: number[];
  year: number;
  onSelect: (year: number) => void;
}) {
  return (
    <Select
      value={String(year)}
      onValueChange={(value) => onSelect(Number(value))}
    >
      <SelectTrigger
        aria-label="Jahr"
        className="bg-card border-foreground/30 hover:bg-muted cursor-pointer rounded-full pr-2.5 pl-3.5 text-sm tabular-nums"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        position="popper"
        align="end"
        className="min-w-28 rounded-lg"
      >
        {years.map((option) => (
          <SelectItem
            key={option}
            value={String(option)}
            className="cursor-pointer pl-3.5 text-sm tabular-nums"
          >
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function ComponentAsPage() {
  return null;
}
