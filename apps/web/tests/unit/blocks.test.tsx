import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Pager, PredictionCard } from "@/components/blocks";
import { url, type Prediction } from "@/lib/api";

afterEach(cleanup);
describe("research interface contracts", () => {
  it("encodes filters and preserves numeric cutoffs", () => {
    expect(url("/students", { search: "EN- A", week: 4, module: "", page: 1 })).toBe("/api/v1/students?search=EN-+A&week=4&page=1");
  });
  it("reports the calibrated estimate and its provenance", () => {
    const data: Prediction = { probability: .66, category: "High", threshold: .5, model: "GRU", version: "338ab", week: 4, input: "User-entered scenario", recommendations: ["Discuss workload."] };
    render(<PredictionCard result={data} />);
    expect(screen.getAllByText("66.0%")).toHaveLength(2);
    expect(screen.getByText("User-entered scenario")).toBeTruthy();
    expect(screen.getByText("338ab")).toBeTruthy();
  });
  it("paginates and disables unavailable pages", () => {
    const page = vi.fn();
    render(<Pager page={1} size={20} total={31} onPage={page} />);
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(page).toHaveBeenCalledWith(2);
  });
});
