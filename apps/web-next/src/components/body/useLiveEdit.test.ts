import { describe, expect, it } from "@effect/vitest";
import { snap } from "./TapeSlider";
import { makeLiveEdit } from "./useLiveEdit";

const deferred = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const flush = () => new Promise<void>((done) => setTimeout(done, 0));

const setup = () => {
  const sent: Array<{ readonly value: number; readonly gesture: string }> = [];
  const pending: Array<() => void> = [];
  let settled = 0;
  const edit = makeLiveEdit(
    {
      inflight: false,
      pending: undefined,
      lastSent: undefined,
      gesture: undefined,
      committed: false,
    },
    {
      send: (value, gesture) => {
        sent.push({ value, gesture });
        const step = deferred();
        pending.push(step.resolve);
        return step.promise;
      },
      settled: () => {
        settled += 1;
      },
    },
  );
  const release = async () => {
    pending.shift()?.();
    await flush();
  };
  return { edit, sent, release, settled: () => settled };
};

describe("live edit", () => {
  it("keeps one request in flight and sends only the latest value next", async () => {
    const { edit, sent, release } = setup();
    edit.change(60);
    edit.change(61);
    edit.change(62);
    expect(sent.map((entry) => entry.value)).toEqual([60]);
    await release();
    expect(sent.map((entry) => entry.value)).toEqual([60, 62]);
  });

  it("uses one coalesce gesture per drag and settles after the commit", async () => {
    const { edit, sent, release, settled } = setup();
    edit.change(60);
    edit.commit(64);
    await release();
    await release();
    expect(sent.map((entry) => entry.value)).toEqual([60, 64]);
    expect(new Set(sent.map((entry) => entry.gesture)).size).toBe(1);
    expect(settled()).toBe(1);
    edit.commit(70);
    await release();
    expect(sent[2]?.gesture).not.toBe(sent[0]?.gesture);
    expect(settled()).toBe(2);
  });

  it("does not resend a committed value that already went out", async () => {
    const { edit, sent, release, settled } = setup();
    edit.change(65);
    await release();
    edit.commit(65);
    await flush();
    expect(sent).toHaveLength(1);
    expect(settled()).toBe(1);
  });
});

describe("slider snapping", () => {
  it("snaps to the step from zero, not from a live minimum", () => {
    expect(snap(95.59, 0.5)).toBe(95.5);
    expect(snap(-0.304, 0.01)).toBe(-0.3);
    expect(snap(12.4, 1)).toBe(12);
  });
});
