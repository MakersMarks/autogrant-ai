import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { NotificationBell } from "@/components/autogrant/NotificationBell";
import type { NeedNotice } from "@/lib/grants/notices";

const notices: NeedNotice[] = [
  {
    id: "notice:application:app-1",
    kind: "application",
    title: "Main Street grant",
    detail: "Close date 2026-12-20",
    date: "2026-12-20",
    days: 6,
  },
  {
    id: "notice:opening:jan",
    kind: "opening",
    title: "January grant",
    detail: "Opens · 2027-01-04 · Example Fund",
    date: "2027-01-04",
    days: 21,
  },
];

describe("NotificationBell", () => {
  it("shows the count and lists what needs the founder", () => {
    render(
      <NotificationBell
        notices={notices}
        onOpenTracker={() => undefined}
        onOpenNotice={() => undefined}
      />,
    );

    expect(screen.getByRole("button", { name: /Notifications: 2 to check/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Notifications: 2 to check/ }));

    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("Main Street grant")).toBeInTheDocument();
    expect(screen.getByText("January grant")).toBeInTheDocument();
  });

  it("opens the grant behind the line the founder clicks", () => {
    const onOpenNotice = vi.fn();
    render(
      <NotificationBell
        notices={notices}
        onOpenTracker={() => undefined}
        onOpenNotice={onOpenNotice}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Notifications: 2 to check/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open Main Street grant" }));

    expect(onOpenNotice).toHaveBeenCalledWith(notices[0]);
    expect(screen.queryByRole("dialog", { name: "Notifications" })).toBeNull();
  });

  it("says nothing needs you when the list is empty, and opens the tracker", () => {
    const onOpenTracker = vi.fn();
    render(
      <NotificationBell
        notices={[]}
        onOpenTracker={onOpenTracker}
        onOpenNotice={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /nothing needs you now/ }));
    expect(screen.getByText(/No application is waiting for you/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open the deadline calendar" }));
    expect(onOpenTracker).toHaveBeenCalledTimes(1);
  });
});
