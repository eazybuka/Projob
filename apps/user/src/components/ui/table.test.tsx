import { describe, expect, it } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "./table";

interface Item {
    id: string;
    name: string;
    status: "paid" | "pending";
}

const columns: ColumnDef<Item>[] = [
    { accessorKey: "name", header: "Name" },
    { accessorKey: "status", header: "Status" },
];

const makeItems = (n: number): Item[] =>
    Array.from({ length: n }, (_, i) => ({
        id: String(i + 1),
        name: `Item ${i + 1}`,
        status: i % 5 === 0 ? "paid" : "pending",
    }));

// jsdom ignores CSS, so the phone cards and the desktop table both render;
// assertions look inside the <table>.
const tableNames = () =>
    within(screen.getByRole("table"))
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[0].textContent);

const statusFilter = [{ id: "status", title: "Status", getValue: (row: Item) => row.status }];

describe("DataTable", () => {
    it("pages through rows and shows the range", async () => {
        const user = userEvent.setup();
        render(<DataTable data={makeItems(25)} columns={columns} getRowId={(r) => r.id} />);

        expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 1–10 of 25");
        expect(tableNames()).toHaveLength(10);

        await user.click(screen.getByRole("button", { name: "Next page" }));
        expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 11–20 of 25");
        expect(tableNames()[0]).toBe("Item 11");

        await user.click(screen.getByRole("button", { name: "Last page" }));
        expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 21–25 of 25");
    });

    it("searching goes back to page 1 and only shows matches", async () => {
        const user = userEvent.setup();
        render(<DataTable data={makeItems(25)} columns={columns} getRowId={(r) => r.id} searchPlaceholder="Search items" />);

        await user.click(screen.getByRole("button", { name: "Next page" }));
        await user.type(screen.getByRole("searchbox", { name: "Search items" }), "Item 21");

        await waitFor(() => expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 1–1 of 1"));
        expect(tableNames()).toEqual(["Item 21"]);
    });

    it("filters by an option and shows how many rows each option has", async () => {
        const user = userEvent.setup();
        render(<DataTable data={makeItems(25)} columns={columns} getRowId={(r) => r.id} filters={statusFilter} />);

        await user.click(screen.getByRole("button", { name: "Filter by Status" }));
        const paid = await screen.findByRole("checkbox", { name: /Paid/ });
        expect(paid.closest("label")).toHaveTextContent("Paid5");

        await user.click(paid);
        await waitFor(() => expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 1–5 of 5"));
        expect(tableNames()).toEqual(["Item 1", "Item 6", "Item 11", "Item 16", "Item 21"]);
    });

    it("tells apart an empty list from a search with no results", async () => {
        const user = userEvent.setup();
        const { rerender } = render(
            <DataTable data={[]} columns={columns} emptyState={{ title: "No orders yet" }} />
        );
        expect(screen.getByText("No orders yet")).toBeInTheDocument();

        rerender(<DataTable data={makeItems(3)} columns={columns} emptyState={{ title: "No orders yet" }} />);
        await user.type(screen.getByRole("searchbox"), "nothing like this");
        expect(await screen.findByText("No results")).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Clear search and filters" }));
        await waitFor(() => expect(tableNames()).toHaveLength(3));
    });

    it("stays on a valid page when live data shrinks", async () => {
        const user = userEvent.setup();
        const { rerender } = render(<DataTable data={makeItems(25)} columns={columns} getRowId={(r) => r.id} />);

        await user.click(screen.getByRole("button", { name: "Last page" }));
        expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 21–25 of 25");

        rerender(<DataTable data={makeItems(12)} columns={columns} getRowId={(r) => r.id} />);
        await waitFor(() => expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 11–12 of 12"));
    });

    it("keeps the current page when live data changes", async () => {
        const user = userEvent.setup();
        const { rerender } = render(<DataTable data={makeItems(25)} columns={columns} getRowId={(r) => r.id} />);

        await user.click(screen.getByRole("button", { name: "Next page" }));
        rerender(<DataTable data={[...makeItems(26)]} columns={columns} getRowId={(r) => r.id} />);
        expect(screen.getByText(/Showing/)).toHaveTextContent("Showing 11–20 of 26");
    });
});
