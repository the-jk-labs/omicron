import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { beforeEach, expect, test, vi } from "vitest";
import { NewVersionCard } from "@/components/layout/new-version-card";
import { OtaToast } from "@/components/layout/ota-toast";
import { openReleaseUpdate, type Release } from "@/lib/updates/release";

const state = vi.hoisted(() => ({
  release: null as Release | null,
  otaVisible: false,
  dismiss: vi.fn<() => void>(),
}));
vi.mock("@/lib/updates/release", () => ({
  useNewRelease: () => ({ release: state.release, dismiss: state.dismiss }),
  openReleaseUpdate: vi.fn<() => Promise<void>>(async () => undefined),
}));
vi.mock(import("@/lib/updates/ota"), async (original) => ({
  ...(await original()),
  useOtaUpdate: () => ({ visible: state.otaVisible, restarting: false, dismiss: () => {}, restart: () => {} }),
}));

beforeEach(() => {
  state.otaVisible = false;
  state.release = { code: 5, name: "1.0.2", added: 0, notes: "- Images load on slow connections\n- Security updates" };
});

test("names the version and keeps its notes closed until asked", async () => {
  await render(<NewVersionCard />);
  expect(screen.getByText("Omicron 1.0.2")).toBeOnTheScreen();
  expect(screen.queryByText(/Security updates/)).toBeNull();

  const toggle = screen.getByRole("button", { name: "What's new" });
  expect(toggle).toBeCollapsed();
  await fireEvent.press(toggle);
  expect(screen.getByText("• Images load on slow connections\n• Security updates")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "What's new" })).toBeExpanded();
});

test("a version without notes has nothing to open", async () => {
  state.release = { code: 5, name: "1.0.2", added: 0, notes: "" };
  await render(<NewVersionCard />);
  expect(screen.queryByText("What's new")).toBeNull();
  expect(screen.getByText("A new version is out.")).toBeOnTheScreen();
});

test("Update opens F-Droid and Dismiss hides the version", async () => {
  await render(<NewVersionCard />);
  await fireEvent.press(screen.getByRole("button", { name: "Update" }));
  expect(openReleaseUpdate).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole("button", { name: "Dismiss" }));
  expect(state.dismiss).toHaveBeenCalledTimes(1);
});

test("shows nothing when there is no newer version", async () => {
  state.release = null;
  await render(<NewVersionCard />);
  expect(screen.queryByText(/Omicron/)).toBeNull();
});

test("waits while a downloaded update asks for a restart", async () => {
  state.otaVisible = true;
  const view = await render(
    <OtaToast>
      <NewVersionCard />
    </OtaToast>,
  );
  expect(screen.getByText("Update ready")).toBeOnTheScreen();
  expect(screen.queryByText("Omicron 1.0.2")).toBeNull();

  state.otaVisible = false;
  await act(async () => {
    await view.rerender(
      <OtaToast>
        <NewVersionCard />
      </OtaToast>,
    );
  });
  expect(screen.getByText("Omicron 1.0.2")).toBeOnTheScreen();
});
