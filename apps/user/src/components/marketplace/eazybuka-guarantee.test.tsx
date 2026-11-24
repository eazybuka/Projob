import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EazyBukaGuarantee } from "./eazybuka-guarantee";

describe("EazyBukaGuarantee", () => {
    it("states the promise and explains each part on request", async () => {
        render(<EazyBukaGuarantee />);
        expect(screen.getByText("EazyBuka Guarantee")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "How it works" }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent("Your money is held until delivery");
        expect(dialog).toHaveTextContent("Delivery PIN");
        expect(dialog).toHaveTextContent("Open a dispute");
        expect(dialog).toHaveTextContent("Verified sellers");
    });

    it("has a compact form for cart and checkout", () => {
        render(<EazyBukaGuarantee variant="compact" />);
        expect(screen.getByText(/the seller is paid only after delivery/)).toBeInTheDocument();
    });
});
