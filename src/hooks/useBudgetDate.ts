import { useState } from "~/hooks/useState";
import { api } from "~/utils/api";

/**
 * The year whose amounts are shown, and all years to choose from.
 *
 * Starts with the newest year with data, not today's: the budget for the
 * current year may not have been imported yet.
 */
export function useBudgetDate() {
  const datesQuery = api.years.all.useQuery();
  const selectedYear = useState((state) => state.year);
  const dates = datesQuery.data ?? [];

  return {
    dates,
    /** Undefined while loading. */
    budgetDate:
      dates.find((date) => date.getUTCFullYear() === selectedYear) ?? dates[0],
    isPending: datesQuery.isPending,
  };
}
