import { describe, expect, it } from "vitest";
import { getNotificationHref } from "./notification-utils";

describe("getNotificationHref", () => {
  it("自动化通知跳到对应自动化，带运行记录时附带 runId", () => {
    expect(getNotificationHref({ automationId: "a1", runId: "r1", taskId: null })).toBe(
      "/automations/a1?runId=r1"
    );
    expect(getNotificationHref({ automationId: "a1", runId: null, taskId: null })).toBe(
      "/automations/a1"
    );
  });

  it("收集任务通知跳到任务详情", () => {
    expect(getNotificationHref({ automationId: null, runId: null, taskId: "t1" })).toBe(
      "/collections/t1"
    );
  });

  it("评论类通知没有跳转目标", () => {
    expect(getNotificationHref({ automationId: null, runId: null, taskId: null })).toBeNull();
  });
});
