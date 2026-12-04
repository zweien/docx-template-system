"use client";

import { Input } from "@/components/ui/input";
import { HelpTooltip } from "@/components/shared/help-tooltip";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  AddCommentAction,
  AutomationActionNode,
  AutomationDefinition,
  AutomationTrigger,
  CallWebhookAction,
  CreateRecordAction,
  SendEmailAction,
  UpdateFieldAction,
  UpdateRelatedRecordsAction,
} from "@/types/automation";

type ConfigPanelProps = {
  value: AutomationDefinition;
  selectedNodeId: string | null;
  onChange: (nextValue: AutomationDefinition) => void;
};

function createDefaultCondition() {
  return {
    kind: "group" as const,
    operator: "AND" as const,
    conditions: [
      {
        kind: "leaf" as const,
        field: "record.status",
        op: "eq" as const,
        value: "",
      },
    ],
  };
}

function updateAction(
  value: AutomationDefinition,
  actionId: string,
  updater: (action: AutomationActionNode) => AutomationActionNode
): AutomationDefinition {
  return {
    ...value,
    thenActions: value.thenActions.map((action) =>
      action.id === actionId ? updater(action) : action
    ),
    elseActions: value.elseActions.map((action) =>
      action.id === actionId ? updater(action) : action
    ),
  };
}

function createDefaultAction(actionId: string, type: AutomationActionNode["type"]): AutomationActionNode {
  switch (type) {
    case "update_field":
      return { id: actionId, type, fieldKey: "status", value: "" };
    case "create_record":
      return { id: actionId, type, tableId: "", values: {} };
    case "update_related_records":
      return {
        id: actionId,
        type,
        relationFieldKey: "relation",
        targetScope: "all",
        values: {},
      };
    case "call_webhook":
      return { id: actionId, type, url: "", method: "POST" };
    case "add_comment":
      return { id: actionId, type, target: "current_record", content: "" };
    case "send_email":
      return {
        id: actionId,
        type,
        to: "{{ actor.email }}",
        subject: "自动化通知：{{ recordId }}",
        body: "记录 {{ recordId }} 已触发自动化。",
      };
  }
}

export function AutomationConfigPanel({
  value,
  selectedNodeId,
  onChange,
}: ConfigPanelProps) {
  if (!selectedNodeId) {
    return (
      <Card className="bg-card/90">
        <CardContent className="px-5 py-12 text-center text-sm text-muted-foreground">
          选择左侧节点后，在这里配置触发器、条件和动作参数。
        </CardContent>
      </Card>
    );
  }

  if (selectedNodeId === "trigger-1") {
    const trigger = value.trigger;

    function updateTrigger(nextTrigger: AutomationTrigger) {
      onChange({ ...value, trigger: nextTrigger });
    }

    return (
      <Card className="bg-card/90">
        <CardHeader>
          <CardTitle className="text-base font-[520]">触发器配置</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="config-trigger-type" className="text-sm font-[520] text-foreground">触发类型 <HelpTooltip text="选择什么事件触发自动化：记录创建/更新/删除、字段变更、定时或手动" /></label>
            <select
              id="config-trigger-type"
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
              value={trigger.type}
              onChange={(event) => {
                const nextType = event.target.value as AutomationTrigger["type"];
                if (nextType === "record_updated") {
                  updateTrigger({ type: nextType, fieldKeys: [] });
                  return;
                }
                if (nextType === "field_changed") {
                  updateTrigger({ type: nextType, fieldKey: "status" });
                  return;
                }
                if (nextType === "schedule") {
                  updateTrigger({
                    type: nextType,
                    schedule: { mode: "daily", time: "09:00" },
                  });
                  return;
                }
                updateTrigger({ type: nextType });
              }}
            >
              <option value="record_created">记录创建时</option>
              <option value="record_updated">记录更新时</option>
              <option value="record_deleted">记录删除时</option>
              <option value="field_changed">字段变更时</option>
              <option value="schedule">定时触发</option>
              <option value="manual">手动触发</option>
            </select>
          </div>

          {trigger.type === "field_changed" && (
            <div className="space-y-2">
              <label htmlFor="config-trigger-field" className="text-sm font-[520] text-foreground">监听字段 <HelpTooltip text="选择要监听变更的字段，仅该字段值变化时触发" /></label>
              <Input
                id="config-trigger-field"
                value={trigger.fieldKey}
                onChange={(event) =>
                  updateTrigger({ ...trigger, fieldKey: event.target.value })
                }
              />
            </div>
          )}

          {trigger.type === "schedule" && (
            <div className="grid gap-3">
              <div className="space-y-2">
                <label htmlFor="config-schedule-mode" className="text-sm font-[520] text-foreground">执行频率 <HelpTooltip text="定时触发的执行间隔：每小时、每天、每周、每月" /></label>
                <select
                  id="config-schedule-mode"
                  className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
                  value={trigger.schedule.mode}
                  onChange={(event) =>
                    updateTrigger({
                      ...trigger,
                      schedule: {
                        ...trigger.schedule,
                        mode: event.target.value as "daily" | "weekly" | "monthly",
                      },
                    })
                  }
                >
                  <option value="daily">每天</option>
                  <option value="weekly">每周</option>
                  <option value="monthly">每月</option>
                </select>
              </div>
              <div className="space-y-2">
                <label htmlFor="config-schedule-time" className="text-sm font-[520] text-foreground">时间 <HelpTooltip text="定时触发的具体执行时间" /></label>
                <Input
                  id="config-schedule-time"
                  value={trigger.schedule.time}
                  onChange={(event) =>
                    updateTrigger({
                      ...trigger,
                      schedule: { ...trigger.schedule, time: event.target.value },
                    })
                  }
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    );
  }

  if (value.canvas.nodes.some((node) => node.id === selectedNodeId && node.type === "condition")) {
    const condition =
      value.condition?.kind === "group" ? value.condition : createDefaultCondition();
    const leaf = condition.conditions[0];
    const firstLeaf =
      leaf && leaf.kind === "leaf"
        ? leaf
        : {
            kind: "leaf" as const,
            field: "record.status",
            op: "eq" as const,
            value: "",
          };

    return (
      <Card className="bg-card/90">
        <CardHeader>
          <CardTitle className="text-base font-[520]">条件配置</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="config-condition-operator" className="text-sm font-[520] text-foreground">逻辑关系 <HelpTooltip text="多个条件之间的逻辑关系：AND（全部满足）或 OR（任一满足）" /></label>
            <select
              id="config-condition-operator"
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
              value={condition.operator}
              onChange={(event) =>
                onChange({
                  ...value,
                  condition: {
                    ...condition,
                    operator: event.target.value as "AND" | "OR",
                    conditions: [firstLeaf],
                  },
                })
              }
            >
              <option value="AND">AND</option>
              <option value="OR">OR</option>
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="config-condition-field" className="text-sm font-[520] text-foreground">字段路径 <HelpTooltip text="要检查的字段标识，如 `status`、`amount`" /></label>
            <Input
              id="config-condition-field"
              value={firstLeaf.field}
              onChange={(event) =>
                onChange({
                  ...value,
                  condition: {
                    ...condition,
                    conditions: [{ ...firstLeaf, field: event.target.value }],
                  },
                })
              }
            />
          </div>
          <div className="space-y-2">
            <label htmlFor="config-condition-op" className="text-sm font-[520] text-foreground">操作符 <HelpTooltip text="字段值与比较值之间的关系：等于、不等于、包含、大于、小于等" /></label>
            <select
              id="config-condition-op"
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
              value={firstLeaf.op}
              onChange={(event) =>
                onChange({
                  ...value,
                  condition: {
                    ...condition,
                    conditions: [
                      {
                        ...firstLeaf,
                        op: event.target.value as "eq" | "ne" | "contains" | "gt" | "lt",
                      },
                    ],
                  },
                })
              }
            >
              <option value="eq">等于</option>
              <option value="ne">不等于</option>
              <option value="contains">包含</option>
              <option value="gt">大于</option>
              <option value="lt">小于</option>
            </select>
          </div>
          <div className="space-y-2">
            <label htmlFor="config-condition-value" className="text-sm font-[520] text-foreground">比较值 <HelpTooltip text="与字段值进行比较的目标值" /></label>
            <Input
              id="config-condition-value"
              value={String(firstLeaf.value ?? "")}
              onChange={(event) =>
                onChange({
                  ...value,
                  condition: {
                    ...condition,
                    conditions: [{ ...firstLeaf, value: event.target.value }],
                  },
                })
              }
            />
          </div>
        </CardContent>
      </Card>
    );
  }

  const action =
    value.thenActions.find((item) => item.id === selectedNodeId) ??
    value.elseActions.find((item) => item.id === selectedNodeId) ??
    null;
  if (!action) {
    return null;
  }

  return (
    <Card className="bg-card/90">
      <CardHeader>
        <CardTitle className="text-base font-[520]">动作配置</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="config-action-type" className="text-sm font-[520] text-foreground">动作类型 <HelpTooltip text="触发后执行的操作类型" /></label>
          <select
            id="config-action-type"
            className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
            value={action.type}
            onChange={(event) => {
              const nextType = event.target.value as AutomationActionNode["type"];
              onChange(
                updateAction(value, action.id, () => createDefaultAction(action.id, nextType))
              );
            }}
          >
            <option value="add_comment">添加评论</option>
            <option value="update_field">更新字段</option>
            <option value="create_record">创建记录</option>
            <option value="update_related_records">更新关联记录</option>
            <option value="call_webhook">调用 Webhook</option>
            <option value="send_email">发送邮件</option>
          </select>
        </div>

        {action.type === "update_field" && (
          <>
            <div className="space-y-2">
              <label htmlFor="config-action-field-key" className="text-sm font-[520] text-foreground">字段 Key <HelpTooltip text="要更新的字段标识，对应数据表中的字段" /></label>
              <Input
                id="config-action-field-key"
                value={(action as UpdateFieldAction).fieldKey}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as UpdateFieldAction),
                      fieldKey: event.target.value,
                    }))
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-field-value" className="text-sm font-[520] text-foreground">写入值 <HelpTooltip text="更新为的新值，支持模板变量如 {{字段名}}" /></label>
              <Input
                id="config-action-field-value"
                value={String((action as UpdateFieldAction).value ?? "")}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as UpdateFieldAction),
                      value: event.target.value,
                    }))
                  )
                }
              />
            </div>
          </>
        )}

        {action.type === "create_record" && (
          <>
            <div className="space-y-2">
              <label htmlFor="config-action-table-id" className="text-sm font-[520] text-foreground">目标数据表 ID <HelpTooltip text="在哪个数据表中创建新记录" /></label>
              <Input
                id="config-action-table-id"
                value={(action as CreateRecordAction).tableId}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as CreateRecordAction),
                      tableId: event.target.value,
                    }))
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-record-values" className="text-sm font-[520] text-foreground">字段值 JSON <HelpTooltip text='新记录的字段值，JSON 格式。如 {"name": "测试", "status": "待处理"}' /></label>
              <Textarea
                id="config-action-record-values"
                value={JSON.stringify((action as CreateRecordAction).values, null, 2)}
                onChange={(event) => {
                  try {
                    const nextValues = JSON.parse(event.target.value) as Record<string, unknown>;
                    onChange(
                      updateAction(value, action.id, (current) => ({
                        ...(current as CreateRecordAction),
                        values: nextValues,
                      }))
                    );
                  } catch {
                    // 保持最后一个合法值，避免 UI 状态与 DSL 失配
                  }
                }}
              />
            </div>
          </>
        )}

        {action.type === "update_related_records" && (
          <>
            <div className="space-y-2">
              <label htmlFor="config-action-relation-key" className="text-sm font-[520] text-foreground">关系字段 Key <HelpTooltip text="用于定位关联记录的关系字段标识" /></label>
              <Input
                id="config-action-relation-key"
                value={(action as UpdateRelatedRecordsAction).relationFieldKey}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as UpdateRelatedRecordsAction),
                      relationFieldKey: event.target.value,
                    }))
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-relation-scope" className="text-sm font-[520] text-foreground">作用范围 <HelpTooltip text="first：仅更新第一条关联记录；all：更新所有关联记录" /></label>
              <select
                id="config-action-relation-scope"
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
                value={(action as UpdateRelatedRecordsAction).targetScope}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as UpdateRelatedRecordsAction),
                      targetScope: event.target.value as "first" | "all",
                    }))
                  )
                }
              >
                <option value="first">first</option>
                <option value="all">all</option>
              </select>
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-relation-values" className="text-sm font-[520] text-foreground">更新值 JSON <HelpTooltip text="关联记录更新的字段值，JSON 格式" /></label>
              <Textarea
                id="config-action-relation-values"
                value={JSON.stringify((action as UpdateRelatedRecordsAction).values, null, 2)}
                onChange={(event) => {
                  try {
                    const nextValues = JSON.parse(event.target.value) as Record<string, unknown>;
                    onChange(
                      updateAction(value, action.id, (current) => ({
                        ...(current as UpdateRelatedRecordsAction),
                        values: nextValues,
                      }))
                    );
                  } catch {
                    // 保持最后一个合法值，避免 UI 状态与 DSL 失配
                  }
                }}
              />
            </div>
          </>
        )}

        {action.type === "call_webhook" && (
          <>
            <div className="space-y-2">
              <label htmlFor="config-action-webhook-url" className="text-sm font-[520] text-foreground">Webhook URL <HelpTooltip text="接收请求的外部服务地址" /></label>
              <Input
                id="config-action-webhook-url"
                value={(action as CallWebhookAction).url}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as CallWebhookAction),
                      url: event.target.value,
                    }))
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-webhook-method" className="text-sm font-[520] text-foreground">请求方法 <HelpTooltip text="HTTP 请求方法：GET、POST、PUT、DELETE" /></label>
              <select
                id="config-action-webhook-method"
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm text-foreground"
                value={(action as CallWebhookAction).method}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as CallWebhookAction),
                      method: event.target.value as "POST" | "PUT",
                    }))
                  )
                }
              >
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
              </select>
            </div>
          </>
        )}

        {action.type === "add_comment" && (
          <div className="space-y-2">
            <label htmlFor="config-action-comment" className="text-sm font-[520] text-foreground">评论内容 <HelpTooltip text="添加到记录上的评论文本，支持模板变量" /></label>
            <Textarea
              id="config-action-comment"
              value={(action as AddCommentAction).content}
              onChange={(event) =>
                onChange(
                  updateAction(value, action.id, (current) => ({
                    ...(current as AddCommentAction),
                    content: event.target.value,
                  }))
                )
              }
            />
          </div>
        )}

        {action.type === "send_email" && (
          <>
            <div className="space-y-2">
              <label htmlFor="config-action-email-to" className="text-sm font-[520] text-foreground">收件人 <HelpTooltip text="邮件接收者，支持模板变量如 {{email}}" /></label>
              <Input
                id="config-action-email-to"
                value={(action as SendEmailAction).to}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as SendEmailAction),
                      to: event.target.value,
                    }))
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-email-subject" className="text-sm font-[520] text-foreground">邮件主题 <HelpTooltip text="邮件标题，支持模板变量" /></label>
              <Input
                id="config-action-email-subject"
                value={(action as SendEmailAction).subject}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as SendEmailAction),
                      subject: event.target.value,
                    }))
                  )
                }
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="config-action-email-body" className="text-sm font-[520] text-foreground">邮件内容 <HelpTooltip text="邮件正文，支持模板变量和换行" /></label>
              <Textarea
                id="config-action-email-body"
                value={(action as SendEmailAction).body}
                onChange={(event) =>
                  onChange(
                    updateAction(value, action.id, (current) => ({
                      ...(current as SendEmailAction),
                      body: event.target.value,
                    }))
                  )
                }
              />
              <p className="text-xs text-muted-foreground">
                支持模板变量，例如{" "}
                <code>{"{{ record.title }}"}</code>
                、<code>{"{{ actor.email }}"}</code>、<code>{"{{ previousRecord.status }}"}</code>
              </p>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
