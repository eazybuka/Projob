import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useBalanceVisibility } from "./use-balance-visibility";

function Balance({ name }: { name: string }) {
    const { hidden, toggle } = useBalanceVisibility();
    return (
        <div>
            <span data-testid={`${name}-amount`}>{hidden ? "₦••••" : "₦25,000"}</span>
            <button onClick={toggle}>toggle {name}</button>
        </div>
    );
}

describe("useBalanceVisibility", () => {
    it("hides the balance everywhere when toggled in one place, and remembers it", async () => {
        const user = userEvent.setup();
        render(
            <>
                <Balance name="header" />
                <Balance name="dashboard" />
            </>
        );

        expect(screen.getByTestId("dashboard-amount")).toHaveTextContent("₦25,000");

        await user.click(screen.getByRole("button", { name: "toggle header" }));
        expect(screen.getByTestId("header-amount")).toHaveTextContent("₦••••");
        expect(screen.getByTestId("dashboard-amount")).toHaveTextContent("₦••••");
        expect(localStorage.getItem("eazybuka:hideBalance")).toBe("1");

        await user.click(screen.getByRole("button", { name: "toggle dashboard" }));
        expect(screen.getByTestId("header-amount")).toHaveTextContent("₦25,000");
        expect(localStorage.getItem("eazybuka:hideBalance")).toBe("0");
    });
});
