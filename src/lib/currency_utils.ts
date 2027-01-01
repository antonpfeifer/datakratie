

class CurrencyUtils {
    formatPercent(value: number): string {
        return `${new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(value)} %`;
    }

    formatBudgetValue(value: number): string {
            const realValue = value*1000; // Assuming the value is in thousands, adjust as needed
            const magnitude = Math.abs(realValue);
            if (magnitude >= 1_000_000_000) {
                const inBillions = realValue / 1_000_000_000;
                const formatted = new Intl.NumberFormat("de-DE", {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                }).format(inBillions);
                return `${formatted} Mrd. €`;
            } else if (magnitude >= 1_000_000) {
                const inMillions = realValue / 1_000_000;
                const formatted = new Intl.NumberFormat("de-DE", {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                }).format(inMillions);
                return `${formatted} Mio. €`;
            }
            return `${new Intl.NumberFormat("de-DE").format(realValue)} €`;
    }
}

export default new CurrencyUtils();