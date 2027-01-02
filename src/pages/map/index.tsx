import { keepPreviousData } from "@tanstack/react-query";
import Head from "next/head";
import { useRouter } from "next/router";

import { BudgetMap } from "~/components/budget_map/budget_map";
import { useBudgetDate } from "~/hooks/useBudgetDate";
import { useState } from "~/hooks/useState";
import { api } from "~/utils/api";

/** The budget and the special funds, which are separate islands on the map. */
const ROOT_ITEM_IDS = [0, 1];

export default function MapPage() {
  const router = useRouter();
  const { dates, budgetDate: date, isPending: isDatePending } = useBudgetDate();
  const setYear = useState((state) => state.setYear);
  const {
    data: roots,
    isError,
    isPlaceholderData,
  } = api.items.tree.useQuery(
    { roots: ROOT_ITEM_IDS, date: date ?? new Date(0) },
    // The map starts over when its data changes, so do not reload it.
    {
      enabled: Boolean(date),
      staleTime: Infinity,
      placeholderData: keepPreviousData,
    },
  );

  const isReady = router.isReady && date && roots;
  const hasFailed = isError || (!date && !isDatePending);

  return (
    <>
      <Head>
        <title>Budgetkarte · Faktenlage</title>
      </Head>
      <main className="h-dvh w-full bg-[#cfdde4]">
        {isReady ? (
          <BudgetMap
            roots={roots}
            year={date.getUTCFullYear()}
            years={dates.map((option) => option.getUTCFullYear())}
            isUpdating={isPlaceholderData}
            onYearChange={setYear}
            startId={
              typeof router.query.at === "string" ? router.query.at : null
            }
            onFocusChange={rememberPlace}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-600">
            {hasFailed
              ? "Die Karte konnte nicht geladen werden. Bitte später noch einmal versuchen."
              : "Lade Karte..."}
          </div>
        )}
      </main>
    </>
  );
}

/**
 * Keeps the current place in the address, so that links and the back button
 * lead to it. Bypasses the router, whose navigation would move the page.
 */
function rememberPlace(id: string | null) {
  const url = id
    ? `${window.location.pathname}?at=${encodeURIComponent(id)}`
    : window.location.pathname;
  window.history.replaceState(
    { ...window.history.state, url, as: url },
    "",
    url,
  );
}
