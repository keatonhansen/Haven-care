import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Link, Route, Routes } from "react-router-dom";
import { useState } from "react";
import { UnsavedChangesProvider } from "./unsaved-changes.tsx";
import { useDirtyFlag } from "./unsaved-context.ts";

function Editor() {
  const [text, setText] = useState("");
  useDirtyFlag("test", text.length > 0);
  return <input aria-label="field" value={text} onChange={(e) => setText(e.target.value)} />;
}

function setup() {
  render(
    <MemoryRouter initialEntries={["/residents/1"]}>
      <Routes>
        <Route path="/residents/1" element={<UnsavedChangesProvider><Editor /><Link to="/elsewhere">Leave</Link></UnsavedChangesProvider>} />
        <Route path="/elsewhere" element={<p>Somewhere else</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("unsaved changes", () => {
  it("lets links work normally when nothing is unsaved", async () => {
    setup();
    await userEvent.click(screen.getByText("Leave"));
    expect(screen.getByText("Somewhere else")).toBeInTheDocument();
  });

  it("asks before leaving with unsaved edits, and stays on Keep editing", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("field"), "x");
    await userEvent.click(screen.getByText("Leave"));
    expect(screen.getByText("Discard unsaved changes?")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Keep editing"));
    expect(screen.getByLabelText("field")).toHaveValue("x");
  });

  it("leaves after choosing Discard changes", async () => {
    setup();
    await userEvent.type(screen.getByLabelText("field"), "x");
    await userEvent.click(screen.getByText("Leave"));
    await userEvent.click(screen.getByText("Discard changes"));
    expect(await screen.findByText("Somewhere else")).toBeInTheDocument();
  });
});
