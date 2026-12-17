import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { TextField } from "../src/text-field.tsx";

afterEach(() => {
  cleanup();
});

const run_axe = async (container: HTMLElement) => {
  const results = await axe.run(container, {
    rules: {
      // Components are tested in isolation without full page landmarks/title.
      region: { enabled: false },
      "color-contrast": { enabled: false },
    },
  });
  return results.violations;
};

describe("TextField accessibility", () => {
  it("renders a labelled input with no axe violations", async () => {
    const { container } = render(<TextField label="Email" name="email" type="email" />);

    const input = screen.getByLabelText("Email");
    expect(input.getAttribute("aria-invalid")).not.toBe("true");
    expect(input.getAttribute("aria-describedby")).toBeNull();
    expect(await run_axe(container)).toEqual([]);
  });

  it("associates error text via aria-describedby and sets aria-invalid when error is non-empty", async () => {
    const { container } = render(
      <TextField
        label="Email"
        name="email"
        type="email"
        error="Enter a valid email address."
      />,
    );

    const input = screen.getByLabelText("Email");
    const error_node = screen.getByText("Enter a valid email address.");

    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(error_node.id).toBeTruthy();

    const described_by = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    expect(described_by).toContain(error_node.id);
    expect(await run_axe(container)).toEqual([]);
  });

  it("binds both description and error IDs to aria-describedby", async () => {
    const { container } = render(
      <TextField
        label="Recovery code"
        description="Use one of your saved codes."
        error="That recovery code didn't work."
      />,
    );

    const input = screen.getByLabelText("Recovery code");
    const description_node = screen.getByText("Use one of your saved codes.");
    const error_node = screen.getByText("That recovery code didn't work.");

    expect(input.getAttribute("aria-invalid")).toBe("true");

    const described_by = (input.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean);
    expect(described_by).toContain(description_node.id);
    expect(described_by).toContain(error_node.id);
    expect(await run_axe(container)).toEqual([]);
  });

  it("clears aria-invalid and removes error association when error is cleared", () => {
    const { rerender } = render(
      <TextField label="Email" error="Enter a valid email address." />,
    );

    const input = screen.getByLabelText("Email");
    const error_id = screen.getByText("Enter a valid email address.").id;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect((input.getAttribute("aria-describedby") ?? "").split(/\s+/)).toContain(error_id);

    rerender(<TextField label="Email" />);

    expect(input.getAttribute("aria-invalid")).not.toBe("true");
    expect(screen.queryByText("Enter a valid email address.")).toBeNull();
    expect((input.getAttribute("aria-describedby") ?? "").split(/\s+/)).not.toContain(error_id);
  });
});
